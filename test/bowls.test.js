import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import initMuJoCo from '@mujoco/mujoco'
import { bowlsProject } from '../src/bowls.js'

const mj = await initMuJoCo()
const xml = readFileSync(new URL('../public/bowls.xml', import.meta.url), 'utf8')
const blue = { body:'bowl-blue' }, coral = { body:'bowl-coral' }, gold = { body:'bowl-gold' }

function fixture(t) {
  const model = mj.MjModel.from_xml_string(xml)
  const data = new mj.MjData(model)
  t.after(() => {
    data.delete()
    model.delete()
  })
  const sim = bowlsProject.live({mj,model,data})
  function advance(steps) {
    for (let i = 0; i < steps; i++) sim.step()
  }
  function finish() {
    for (let i = 0; i < 6000 && sim.phase !== 'success'; i++) sim.step()
    assert.equal(sim.phase, 'success')
    assert.deepEqual(Array.from(data.eq_active), [0,0,1,1])
    for (const i of [1,2]) {
      const j = 4 + 3*i
      assert.ok(Math.hypot(data.qpos[j] - data.qpos[4], data.qpos[j+1] - data.qpos[5]) < .003)
      assert.ok(Math.abs(data.qpos[j+2] - .044*i) < .003)
    }
  }
  return {sim, data, advance, finish}
}

test('the vacuum lifts each bowl in turn, transfers to nesting seats, then releases', t => {
  const {sim, data, finish} = fixture(t)
  const start = Array.from(data.qpos)
  const carried = []
  for (let i = 0; i < 5000 && sim.phase !== 'success'; i++) {
    sim.step()
    if (sim.phase !== 'Transfer') continue
    const index = data.eq_active[0] ? 1 : 2
    assert.equal(data.eq_active[index-1], 1)
    assert.ok(data.qpos[6 + 3*index] > .20)
    if (carried.at(-1) !== index) carried.push(index)
  }
  assert.deepEqual(carried, [1,2])
  finish()
  sim.reset()
  assert.deepEqual(Array.from(data.qpos), start)
  assert.deepEqual(Array.from(data.eq_active), [0,0,0,0])
})

test('dragging the receiving bowl changes the landing point during transfer', t => {
  const {sim, data, advance, finish} = fixture(t)
  advance(900)
  assert.equal(sim.phase, 'Transfer')
  const origin = sim.dragOrigin(blue)
  sim.grab(-.25, -.18, blue)
  assert.deepEqual(sim.dragOrigin(blue), origin)
  advance(400)
  assert.equal(sim.phase, 'drag')
  sim.release()
  assert.ok(data.qfrc_applied.every(v => v === 0))
  finish()
  assert.ok(Math.abs(data.qpos[4] + .25) < .02)
})

test('the arm can be redirected during suction and recovers after moving a nested stack', t => {
  const {sim, data, advance, finish} = fixture(t)
  advance(750)
  sim.grab(.15, -.15, coral)
  advance(600)
  assert.equal(data.eq_active[0], 1)
  assert.ok(Math.abs(sim.dragOrigin(coral)[0] - .15) < .01)
  sim.release()
  finish()
  sim.grab(-.28, .06, gold)
  advance(650)
  sim.release()
  finish()
  assert.ok(Math.abs(data.qpos[4] + .28) < .025)
  assert.throws(() => sim.grab(NaN, 0, blue), /coordinates/)
})
