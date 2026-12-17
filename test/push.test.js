import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import initMuJoCo from '@mujoco/mujoco';
import { createPush } from '../src/push.js';

const mj = await initMuJoCo();
const xml = readFileSync(new URL('../public/push.xml', import.meta.url), 'utf8');

function fixture(t) {
  const model = mj.MjModel.from_xml_string(xml);
  const data = new mj.MjData(model);
  t.after(() => {
    data.delete();
    model.delete();
  });
  const sim = createPush({ mj, model, data });
  function advance(seconds) {
    const end = data.time + seconds;
    while (data.time + 1e-8 < end) sim.step();
  }
  function solve() {
    const phases = new Set();
    for (let i = 0; i < 4000 && sim.phase !== 'success'; i++) {
      phases.add(sim.phase);
      sim.step();
    }
    assert.equal(sim.phase, 'success');
    assert.ok(Math.hypot(sim.puck[0] - sim.goal[0], sim.puck[1] - sim.goal[1]) < 0.018);
    assert.ok(data.qpos.every(Number.isFinite));
    return phases;
  }
  return { sim, data, advance, solve };
}

test('the stylus pushes through contact, retracts, and reset restores the same scene', t => {
  const { sim, data, solve, advance } = fixture(t);
  const initial = Array.from(data.geom_xpos);
  const tip = data.geom('tip');
  t.after(() => tip.delete());
  assert.deepEqual(sim.puck, [-0.29, -0.055, 0.028]);
  advance(0.5);
  assert.ok(Math.abs(sim.puck[0] + 0.29) < 1e-4);
  advance(1);
  assert.equal(sim.phase, 'push');
  assert.ok(sim.puck[0] > -0.25);
  assert.ok(data.qfrc_applied.every(f => f === 0));
  assert.ok(Math.abs(Math.hypot(...sim.puck.map((v, i) => v - tip.xpos[i])) - 0.074) < 0.002);
  solve();
  assert.ok(tip.xpos[2] > 0.15);
  sim.reset();
  assert.equal(data.time, 0);
  assert.deepEqual(Array.from(data.geom_xpos), initial);
});

test('success can be followed by reversed or boundary targets', t => {
  const { sim, solve } = fixture(t);
  solve();
  for (const goal of [[-0.2, -0.03], [0.18, -0.19], [-0.4, 0.05], [0.30, -0.235]]) {
    sim.setGoal(...goal);
    assert.deepEqual([...solve()], ['approach', 'push']);
  }
  sim.setGoal(1, -1);
  assert.deepEqual(sim.goal, [0.30, -0.235]);
  assert.throws(() => sim.setGoal(NaN, 0), /finite/);
});

test('interrupting a push applies a bounded force, releases, and recovers', t => {
  const { sim, data, advance, solve } = fixture(t);
  advance(2);
  const before = sim.puck;
  sim.grab(-0.34, 0.04);
  assert.equal(sim.phase, 'drag');
  assert.deepEqual(sim.puck, before);
  sim.step();
  assert.ok(data.qfrc_applied[4] < 0 && data.qfrc_applied[4] >= -4);
  advance(0.7);
  assert.ok(Math.hypot(sim.puck[0] + 0.34, sim.puck[1] - 0.04) < 0.01);
  sim.release();
  assert.ok(data.qfrc_applied.every(f => f === 0));
  assert.deepEqual([...solve()], ['approach', 'push']);
  sim.grab(0, 0);
  advance(0.1);
  sim.reset();
  assert.equal(sim.phase, 'approach');
  assert.ok(data.qfrc_applied.every(f => f === 0));
});
