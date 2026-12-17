import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import load from '@mujoco/mujoco'
import { catchProject } from '../src/catch.js'
import { compileMLP } from '../src/policy.js'

const mj = await load()
const text = name => readFileSync(new URL('../public/'+name,import.meta.url),'utf8')
const weights = JSON.parse(text(catchProject.weights))
function fixture(t, policy = weights) {
  const model = mj.MjModel.from_xml_string(text(catchProject.xml))
  const data = new mj.MjData(model)
  const cup = mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,'cup')
  const game = catchProject.live({mj,model,data,weights:policy})
  t.after(()=>{data.delete();model.delete()})
  function solve() {
    for(let i=0;i<1200 && game.phase!=='success';i++) game.step()
    assert.equal(game.phase,'success')
    for(let i=0;i<250;i++) game.step()
    const [x,y,z] = data.qpos.slice(2,5)
    assert.ok(z>.226 && z<.245)
    assert.ok(Math.hypot(x-data.xpos[3*cup],y-data.xpos[3*cup+1])<.09)
  }
  return {game,solve,data}
}

test('shared catch MLP predicts arrival along both horizontal axes',()=>{
  const estimate=compileMLP(weights)
  for(const [x,z,vx,vz] of [[-.59,.29,1.36,3.04],[0,.53,-.27,-1.6],[.26,.74,0,0]]) {
    const t=(vz+Math.sqrt(vz*vz+19.62*(z-.258)))/9.81
    assert.ok(Math.abs(estimate([x,z,vx,vz])[0] - x - t*vx)<.02)
  }
})

test('catcher lands all five throws and retains each ball after contact',t=>{
  const {game,solve}=fixture(t)
  for(let i=0;i<5;i++){ solve(); game.next() }
})

test('turning off the network holds the arm fixed and restarts the same throw',t=>{
  const {game,solve,data}=fixture(t)
  game.next()
  for(let i=0;i<230;i++) game.step()
  const initialVelocity=Array.from(data.qvel.slice(2,5))
  game.setNetwork(false)
  const hold=Array.from(data.ctrl)
  for(let i=0;i<230;i++) game.step()
  assert.deepEqual(Array.from(data.qvel.slice(2,5)),initialVelocity)
  for(let i=0;i<970;i++) game.step()
  assert.deepEqual(Array.from(data.ctrl),hold)
  assert.equal(game.phase,'failed')
  game.setNetwork(true)
  solve()
})

test('a zeroed network misses the first throw even with IK enabled',t=>{
  const zero=structuredClone(weights)
  zero.layers.at(-1).weight[0].fill(0)
  zero.layers.at(-1).bias[0]=0
  const {game}=fixture(t,zero)
  for(let i=0;i<1200;i++) game.step()
  assert.equal(game.phase,'failed')
})
test('user can pull the airborne ball and drop it in a new location',t=>{
  const {game,solve}=fixture(t)
  for(const x of [-.28,0,.29]) {
    game.reset()
    for(let i=0;i<390;i++) game.step()
    game.grab(x,.79)
    game.step()
    assert.equal(game.phase,'drag')
    game.release()
    solve()
  }
})
