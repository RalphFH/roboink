import assert from 'node:assert/strict';
import test from 'node:test';
import initMuJoCo from '@mujoco/mujoco';
import { createReplay, loadModel } from '../src/rollout.js';

const mj = await initMuJoCo();
const xml = '<mujoco><worldbody><body><freejoint/><geom type="sphere" size=".03"/></body></worldbody></mujoco>';
const start = [0, 0, 0, 1, 0, 0, 0];

function fixture(t) {
  const model = loadModel(mj, xml);
  const data = new mj.MjData(model);
  t.after(() => {
    data.delete();
    model.delete();
  });
  return { mj, model, data };
}

test('loads MJCF includes and mesh bytes from virtual subdirectories', t => {
  const enc = new TextEncoder();
  const model = loadModel(mj, `<mujoco>
    <asset><mesh name="tet" file="meshes/test.obj"/></asset>
    <worldbody><include file="parts/body.xml"/></worldbody>
  </mujoco>`, {
    'parts/body.xml': enc.encode('<mujocoinclude><body><freejoint/><geom type="mesh" mesh="tet"/></body></mujocoinclude>'),
    'meshes/test.obj': enc.encode('v 0 0 0\nv 0 0 1\nv 0 1 0\nv 1 0 0\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n'),
  });
  t.after(() => model.delete());
  assert.equal(model.nmesh, 1);
  assert.equal(model.nq, 7);
  assert.throws(() => loadModel(mj, xml, { '../test.obj': new Uint8Array() }), /relative asset/);
  assert.throws(() => loadModel(mj, xml, { 'test.obj': 'text' }), /Uint8Array/);
});

test('seek interpolates poses in joint space and updates world geometry', t => {
  const env = fixture(t);
  const end = [1, 2, 3, 0, 0, 0, 1];
  const replay = createReplay(env, { fps: 2, qpos: [start, end] });
  assert.equal(replay.duration, 0.5);
  replay.seek(0.25);
  assert.deepEqual(Array.from(env.data.geom_xpos), [0.5, 1, 1.5]);
  assert.ok(Math.abs(env.data.qpos[3] - Math.SQRT1_2) < 1e-10);
  assert.ok(Math.abs(env.data.qpos[6] - Math.SQRT1_2) < 1e-10);
  assert.equal(env.data.time, replay.time);
  replay.advance(0.5);
  assert.equal(replay.time, 0.25);
  replay.advance(1, false);
  assert.equal(replay.time, 0.5);
  assert.deepEqual(Array.from(env.data.qpos), end);
  replay.seek(-1);
  assert.equal(replay.time, 0);
  replay.advance(-0.125);
  assert.equal(replay.time, 0.375);
  replay.reset();
  assert.deepEqual(Array.from(env.data.qpos), start);
});

test('equivalent rotations with opposite signs are stable, including a one-frame replay', t => {
  const env = fixture(t);
  const opposite = [0, 0, 0, -1, 0, 0, 0];
  const replay = createReplay(env, { fps: 1, qpos: [start, opposite] });
  replay.seek(0.5);
  assert.equal(Math.abs(env.data.qpos[3]), 1);
  assert.ok(Math.hypot(...env.data.qvel) < 1e-12);
  const single = createReplay(env, { fps: 10, qpos: [opposite] });
  single.advance(12);
  assert.equal(single.time, 0);
  assert.deepEqual(Array.from(env.data.qpos), opposite);
});

test('malformed recordings fail before mutating the live state', t => {
  const env = fixture(t);
  env.data.qpos[0] = 5;
  for (const fps of [0, -1, NaN, Infinity, '30']) {
    assert.throws(() => createReplay(env, { fps, qpos: [start] }), /fps/);
  }
  for (const qpos of [[], [[1]], [[...start.slice(0, 6), Infinity]], [Array(7).fill(0)]]) {
    assert.throws(() => createReplay(env, { fps: 10, qpos }), /qpos/);
  }
  assert.equal(env.data.qpos[0], 5);
});
