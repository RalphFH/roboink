import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import initMuJoCo from '@mujoco/mujoco'
import { bridgeProject, feedback } from '../src/bridge.js'
import { loadModel } from '../src/rollout.js'

const mj = await initMuJoCo()
const xml = readFileSync(new URL('../public/'+bridgeProject.xml, import.meta.url), 'utf8')

function fixture(t, armPolicy, source = xml) {
  const model = loadModel(mj, source)
  const data = new mj.MjData(model)
  t.after(() => { data.delete(); model.delete() })
  const live = bridgeProject.live({ mj, model, data, armPolicy })
  const run = n => { for (let i = 0; i < n; i++) live.step() }
  const q = data.qpos
  const pole = () => q[3]+q[12]+q[13]
  return { live, data, q, pole, run }
}

test('physical foot contacts carry the body both ways and tip the deck under its weight', t => {
  const { live, data, q, pole } = fixture(t)
  let right = false, back = false, peak = 0, contacts = 0
  assert.ok(q[1] < -1 && q[0] < -.15)
  for (let i = 0; i < 7000; i++) {
    if (i % 2000 === 1999) live.perturb()
    live.step()
    peak = Math.max(peak, Math.abs(pole()))
    contacts += data.ncon
    assert.ok(data.ncon >= 1)
    // No motor on the deck, floating trunk or end hinge.
    for (const j of [0,1,2,3,13]) assert.equal(data.qfrc_actuator[j], 0)
    if (q[1] > .98 && q[0] > .14) right = true
    if (right && q[1] < -.98 && q[0] < -.14) back = true
  }
  assert.ok(right && back)
  assert.ok(contacts/7000 > 2)
  assert.ok(peak < .20, 'peak absolute pole angle '+peak)
})

test('without deck collision the base falls freely, with no driven translation', t => {
  const source = xml.replace('contype="2" conaffinity="1"', 'contype="0" conaffinity="0"')
  const { run, q, data } = fixture(t, undefined, source)
  const [,x,z] = q
  run(80)
  assert.equal(data.ncon, 0)
  assert.ok(q[2] < z-.11)
  assert.ok(Math.abs(q[1]-x) < .01)
})

test('lifting either end applies deck torque and releases without locking the bridge', t => {
  const { live, data, q, pole, run } = fixture(t)
  for (const sign of [-1,1]) {
    live.reset()
    run(1100)
    const info = { name:sign > 0 ? 'rightEnd' : 'leftEnd', body:'rocker' }
    const [x,,z] = live.dragOrigin(info)
    const before = q[0]
    live.grab(x,z-.32,info)
    live.step()
    assert.equal(live.phase, 'drag')
    assert.ok(sign*data.qfrc_applied[0] > 50)
    run(180)
    assert.ok(sign*(q[0]-before) > .05)
    live.release()
    run(1250)
    assert.ok(data.qfrc_applied.every(f => f === 0))
    assert.ok(Math.abs(pole()) < .05)
  }
})

test('a horizontal pull disturbs the pole, then the arm catches it', t => {
  const { live, data, q, pole, run } = fixture(t)
  run(1100)
  const info = { name:'tip', body:'pole' }
  const [x,,z] = live.dragOrigin(info)
  live.grab(x+.45,z,info)
  run(220)
  assert.ok(data.qfrc_applied[13] > .035)
  assert.ok(Math.abs(pole()) > .075)
  assert.ok(q[3]+q[12] > .25)
  live.release()
  run(1250)
  assert.ok(Math.abs(pole()) < .05)
  assert.ok(data.qfrc_applied.every(f => f === 0))
})

test('disabling the shoulder alone drops the pole, and reset restarts the controller clock', t => {
  let enabled = false, ticks = 0
  const { live, data, run } = fixture(t, ({data,tick}) => {
    assert.equal(tick, ticks++)
    return enabled ? feedback(data) : 0
  })
  run(500)
  assert.equal(data.ctrl[8], 0)
  assert.equal(live.phase, 'failed')
  enabled = true
  ticks = 0
  live.reset()
  run(1500)
  assert.equal(ticks, 1500)
  assert.equal(live.phase, 'Crossing')
})
