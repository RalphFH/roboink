import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import initMuJoCo from '@mujoco/mujoco'
import { balanceProject } from '../src/balance.js'
import { loadModel } from '../src/rollout.js'

const mj = await initMuJoCo()
const asset = path => readFileSync(new URL('../public/'+path, import.meta.url), 'utf8')
const weights = JSON.parse(asset(balanceProject.weights))

function fixture(t, policy = weights) {
  const model = loadModel(mj,asset(balanceProject.xml))
  const data = new mj.MjData(model)
  t.after(() => { data.delete(); model.delete() })
  const live = balanceProject.live({ mj, model, data, weights:policy })
  function run(ticks) {
    for (let i = 0; i < ticks; ++i) live.step()
  }
  function recovered() {
    assert.equal(live.phase, 'Balancing')
    assert.ok(Math.abs(data.qpos[0]) < .01, 'cart must return within 1 cm')
    assert.ok(Math.abs(data.qpos[1]) < .01, 'pole must settle within 0.01 radians')
    assert.ok(Math.hypot(...data.qvel) < .04, 'pendulum must be nearly stationary')
  }
  return { live, data, run, recovered }
}

test('learned feedback stabilizes a grid of 32 initial states within 2.5 s', t => {
  const { live, data, run, recovered } = fixture(t)
  for (const x of [-.12,.12]) for (const a of [-.24,-.1,.1,.24]) {
    for (const v of [-.18,.18]) for (const w of [-.45,.45]) {
      live.reset()
      data.qpos.set([x,a])
      data.qvel.set([v,w])
      run(1250)
      recovered()
    }
  }
})

test('alternating impulses displace the cart, then it returns to the center', t => {
  const { live, data, run, recovered } = fixture(t)
  run(1250)
  for (const direction of [-1,1]) {
    live.perturb()
    run(125)
    assert.ok(direction * data.qpos[0] > .2)
    assert.ok(Math.abs(data.qpos[1]) > .15)
    assert.deepEqual(Array.from(data.qfrc_applied), [0,0])
    run(1125)
    recovered()
  }
})

test('pulling the tip applies a physical disturbance, and release allows recovery', t => {
  const { live, data, run, recovered } = fixture(t)
  run(1250)
  for (const sign of [-1,1]) {
    const [x,,z] = live.dragOrigin()
    live.grab(x + sign*.34, z-.02)
    run(300)
    assert.equal(live.phase,'drag')
    assert.ok(sign*data.qpos[0] > .22)
    assert.ok(Math.abs(data.qfrc_applied[0]) > .01)
    live.release()
    run(1250)
    recovered()
  }
})

test('switching off the MLP removes motor force and switching on restores recovery', t => {
  const { live, data, run, recovered } = fixture(t)
  live.setNetwork(false)
  run(500)
  assert.equal(data.ctrl[0],0)
  assert.equal(live.phase,'failed')
  live.setNetwork(true)
  run(1250)
  recovered()
})

test('without the learned actuator output the starting tilt is unstable', t => {
  const zero = structuredClone(weights)
  zero.layers.at(-1).weight[0].fill(0)
  const { live, run } = fixture(t,zero)
  run(500)
  assert.equal(live.phase, 'failed')
  live.reset()
  assert.equal(live.phase, 'Recovering')
})
