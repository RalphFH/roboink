import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import initMuJoCo from '@mujoco/mujoco'
import { juggleProject } from '../src/juggle.js'
import { loadModel } from '../src/rollout.js'

const mj = await initMuJoCo()
const xml = readFileSync(new URL('../public/'+juggleProject.xml, import.meta.url), 'utf8')

function fixture(t) {
  const model = loadModel(mj, xml)
  const data = new mj.MjData(model)
  t.after(() => { data.delete(); model.delete() })
  const live = juggleProject.live({ mj, model, data })
  return { live, model, data }
}

test('the same six arm controls reproduce all three trajectories in bare MuJoCo', t => {
  const { live, data, model } = fixture(t)
  assert.equal(model.nu, 6)
  assert.equal(model.neq, 0)
  for (let i = 6; i < 9; ++i) assert.equal(model.jnt_type[i], mj.mjtJoint.mjJNT_FREE.value)
  const shadow = new mj.MjData(model)
  t.after(() => shadow.delete())
  shadow.qpos.set(data.qpos)
  shadow.qvel.set(data.qvel)
  shadow.ctrl.set(data.ctrl)
  mj.mj_forward(model, shadow)
  for (let tick = 0; tick < 8400; ++tick) {
    live.step()
    shadow.ctrl.set(data.ctrl)
    mj.mj_step(model, shadow)
    if (tick%100 === 99) {
      assert.deepEqual(data.qpos, shadow.qpos)
      assert.deepEqual(data.qvel, shadow.qvel)
    }
  }
  assert.equal(live.phase, '12 passes')
})

test('real paddle contacts return each free ball across 60 alternating passes with nudges', t => {
  const { live, model, data } = fixture(t)
  const paddles = ['left', 'right'].map(side =>
    mj.mj_name2id(model, mj.mjtObj.mjOBJ_GEOM.value, side+'_paddle'))
  let pulses = 0
  for (let k = 0; k < 60; ++k) {
    const i = 6 + 7*(k%3), j = 6 + 6*(k%3), side = k%2 ? 1 : -1
    let met = false
    for (let tick = 0; tick < 700; ++tick) {
      if ((700*k + tick)%1034 === 0) {
        live.perturb()
        ++pulses
      }
      live.step()
      const paddle = 3*paddles[k%2]
      if (data.qfrc_constraint[j+2] > 0 && data.qvel[j+2] < -1) {
        assert.ok(side*data.qpos[i] > .3)
        assert.ok(Math.hypot(data.qpos[i]-data.geom_xpos[paddle],
          data.qpos[i+2]-data.geom_xpos[paddle+2]) < .15)
        met = true
      }
      for (const z of [8,15,22]) assert.ok(data.qpos[z] > .3 && data.qpos[z] < 1.8)
    }
    assert.ok(met, 'missed contact on stroke '+k)
    assert.ok(data.qvel[j+2] > 3 && side*data.qvel[j] < 0)
  }
  assert.equal(pulses, 41)
  assert.equal(live.phase, '60 passes')
  assert.ok(data.qfrc_applied.every(v => v === 0))
})

test('a nudge is a finite impulse and a missed catch is reported', t => {
  const { live, data } = fixture(t)
  const vx = data.qvel[12]
  live.perturb()
  for (let i = 0; i < 40; ++i) live.step()
  assert.ok(Math.abs(data.qvel[12] - vx - .156) < 1e-8)
  assert.ok(data.qfrc_applied.every(v => v === 0))
  data.qvel[7] = 4 // Deflect the first ball out of the working plane.
  for (let i = 0; i < 800; ++i) live.step()
  assert.equal(live.phase, 'failed')
  live.reset()
  assert.equal(live.phase, '0 passes')
  for (let i = 0; i < 700; ++i) live.step()
  assert.equal(live.phase, '1 pass')
})
