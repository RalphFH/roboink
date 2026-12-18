import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import load from '@mujoco/mujoco'
import { createPush } from '../src/push.js'
import { contactPolicy, observation, reference } from '../src/push_ppo.js'
import { compileMLP } from '../src/policy.js'

const mj = await load()
const text = name => readFileSync(new URL('../public/' + name,import.meta.url),'utf8')
const weights = JSON.parse(text('push-ppo.json'))

function fixture(t, policy=weights) {
  const model = mj.MjModel.from_xml_string(text('push.xml'))
  const data = new mj.MjData(model)
  t.after(()=>{data.delete();model.delete()})
  const sim = createPush({mj,model,data,weights:policy,usePPO:true})
  function solve() {
    for (let i=0; i<4000 && sim.phase!=='success'; i++) sim.step()
    assert.equal(sim.phase,'success')
    assert.ok(Math.hypot(sim.puck[0]-sim.goal[0],sim.puck[1]-sim.goal[1])<.018)
    assert.ok(data.qpos.every(Number.isFinite))
  }
  return {sim,data,solve}
}

test('PPO can push, reverse, recover from a drag and switch to IK for the same target',t=>{
  const {sim,data,solve}=fixture(t)
  assert.equal(sim.network,true)
  solve()
  for (const goal of [[-.2,-.03],[.22,.035],[-.29,-.2],[.18,-.19]]) {
    sim.setGoal(...goal)
    solve()
  }
  sim.reset()
  for(let i=0;i<900;i++) sim.step()
  assert.equal(sim.phase,'push')
  const before=sim.puck[0]
  sim.grab(-.34,.04)
  for(let i=0;i<350;i++) sim.step()
  assert.equal(sim.phase,'drag')
  assert.ok(sim.puck[0]<before)
  sim.release()
  assert.ok(data.qfrc_applied.every(x=>x===0))
  solve()
  sim.setGoal(-.01,-.08)
  for(const enabled of [false,true]) {
    sim.setNetwork(enabled)
    assert.equal(sim.network,enabled)
    assert.deepEqual(sim.goal,[-.01,-.08])
    assert.equal(data.time,0)
    solve()
  }
})

test('no scripted push takes over when PPO commands zero increments',t=>{
  const zero=structuredClone(weights)
  zero.layers.at(-1).weight.forEach(row=>row.fill(0))
  zero.layers.at(-1).bias.fill(0)
  const {sim}=fixture(t,zero)
  for(let i=0;i<4000;i++) sim.step()
  assert.equal(sim.phase,'push')
  assert.ok(Math.abs(sim.puck[0]+.29)<.001)
})

test('PPO actor rejects incompatible weights or timestep',()=>{
  assert.throws(()=>contactPolicy({...weights,stride:5},.002))
  assert.throws(()=>contactPolicy(weights,.001))
  assert.throws(()=>contactPolicy(JSON.parse(text('catch.json')),.002))
})

test('PPO ramps joint increments for exactly 20 physics steps before the next observation',()=>{
  const actor = contactPolicy(weights,.002)
  const data={ctrl:new Float64Array([-2.4, .87, -1.8, .93]),
              qpos:new Float64Array([0,0,0,0,-.11,-.02]),qvel:new Float64Array(8)}
  actor.start(data.ctrl)
  const goal=[.1,.01], pan=data.ctrl[0]
  const obs=observation(pan,.9,[-.11,-.02],[0,0],goal)
  const a=compileMLP(weights)(obs)
  const expected=.021*Math.tanh(a[0])
  for(let i=1;i<=20;i++) {
    actor.step(data,goal)
    assert.ok(Math.abs(data.ctrl[0]-pan-expected*i/20)<1e-10)
    data.qpos[4]+=.012
  }
  const changed=compileMLP(weights)(observation(data.ctrl[0],-data.ctrl[2]/2,[.13,-.02],[0,0],goal))
  const last=data.ctrl[0]
  const xyz=actor.step(data,goal)
  assert.ok(Math.abs(data.ctrl[0]-last-.021*Math.tanh(changed[0])/20)<1e-10)
  assert.deepEqual(xyz,reference(data.ctrl[0],-data.ctrl[2]/2))
})

test('browser inputs match the Python training frame, order, units and signs',()=>{
  const obs=observation(-2.62,.86,[-.19,-.009],[.205,-.067],[.18,-.19])
  // tools/rl/push_env.py features() for the same non-axis-aligned state.
  const python=[.8285731,-.5598809,-1.252663,-1.2044299,.5341148,-.48118982,1,.3260029]
  assert.equal(obs.length,python.length)
  obs.forEach((v,i)=>assert.ok(Math.abs(v-python[i])<1e-6))
})
