import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import initMuJoCo from '@mujoco/mujoco'
import { bridgeProject, feedback } from '../src/bridge.js'
import { createArmPolicy, createCrossing } from '../src/bridge_ppo.js'
import { compileMLP } from '../src/policy.js'
import { loadModel } from '../src/rollout.js'

const mj = await initMuJoCo()
const text = name => readFileSync(new URL('../public/'+name, import.meta.url), 'utf8')
const weights = JSON.parse(text('bridge-ppo.json'))

function fixture(t, policy = weights) {
  const model = loadModel(mj, text(bridgeProject.xml))
  const data = new mj.MjData(model)
  t.after(() => { data.delete(); model.delete() })
  const live = createCrossing({ mj, model, data, weights:policy })
  return { live, data }
}

test('PPO uses world angles and rates and holds each torque for five physics steps', () => {
  const data = { qpos:new Float64Array(14), qvel:new Float64Array(14) }
  const actor = createArmPolicy(weights)
  const predict = compileMLP(weights)
  data.qpos[3] = -.15
  data.qpos.set([.25,-.13],12)
  data.qvel[3] = .2
  data.qvel.set([.1,-.08],12)
  const first = actor({data,tick:0})
  assert.ok(Math.abs(first - 10*Math.tanh(predict([.1,-.03,.3,.22])[0])) < 1e-10)
  data.qpos[13] += .08
  for (let tick = 1; tick < 5; tick++) assert.equal(actor({data,tick}),first)
  const next = actor({data,tick:5})
  assert.ok(Math.abs(next - 10*Math.tanh(predict([.1,.05,.3,.22])[0])) < 1e-10)
  assert.notEqual(next,first)
})

test('the learned shoulder completes a round trip under repeated bridge kicks', t => {
  const { live, data } = fixture(t)
  assert.equal(live.network, true)
  const q = data.qpos
  let outbound = false, returned = false, peak = 0
  for (let tick = 0; tick < 7000; tick++) {
    if (tick % 2000 === 1999) live.perturb()
    live.step()
    peak = Math.max(peak, Math.abs(q[3]+q[12]+q[13]))
    if (q[1] > .98) outbound = true
    if (outbound && q[1] < -.98) returned = true
    assert.ok(Math.abs(data.ctrl[8]) <= 10)
  }
  assert.ok(peak < .30, 'peak pole angle '+peak)
  assert.ok(returned)
  assert.notEqual(live.phase, 'failed')
})

test('switching to analytic feedback resets the trial and switching back reproduces PPO', t => {
  const { live, data } = fixture(t)
  const initial = data.qpos.slice()
  const torques = []
  for (let i = 0; i < 250; i++) {
    live.step()
    torques.push(data.ctrl[8])
  }
  live.setNetwork(false)
  assert.equal(live.network, false)
  assert.equal(data.time, 0)
  assert.deepEqual(data.qpos, initial)
  let differs = false
  for (const learned of torques) {
    const expected = feedback(data)
    live.step()
    assert.equal(data.ctrl[8], expected)
    if (Math.abs(learned-expected) > .01) differs = true
  }
  assert.ok(differs)
  live.setNetwork(true)
  assert.equal(live.network, true)
  assert.equal(data.time, 0)
  for (const learned of torques) {
    live.step()
    assert.equal(data.ctrl[8], learned)
  }
})

test('zeroing the PPO output layer leaves no shoulder torque and drops the pole', t => {
  const zero = structuredClone(weights)
  zero.layers.at(-1).weight[0].fill(0)
  zero.layers.at(-1).bias.fill(0)
  const { live, data } = fixture(t, zero)
  for (let i = 0; i < 500; i++) {
    live.step()
    assert.equal(data.ctrl[8], 0)
  }
  assert.equal(live.phase, 'failed')
})

test('the arm policy rejects incompatible action units, control rate or task', () => {
  for (const field of [{torque:14}, {stride:1}, {task:'other'}]) {
    assert.throws(() => createArmPolicy({...weights, ...field}))
  }
})
