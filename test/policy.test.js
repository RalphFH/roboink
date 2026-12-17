import assert from 'node:assert/strict';
import test from 'node:test';
import initMuJoCo from '@mujoco/mujoco';
import { compileMLP, createPolicyController } from '../src/policy.js';

const mj = await initMuJoCo();
const linear = { weight: [[2]], bias: [1], activation: 'linear' };

function fixture(t) {
  const model = mj.MjModel.from_xml_string(`<mujoco>
    <option timestep="0.01"/>
    <worldbody><body>
      <joint name="x" type="slide" axis="1 0 0"/>
      <geom type="sphere" size=".05" mass="1"/>
    </body></worldbody>
    <actuator><motor joint="x"/></actuator>
  </mujoco>`);
  const data = new mj.MjData(model);
  t.after(() => {
    data.delete();
    model.delete();
  });
  return { mj, model, data };
}

test('MLP uses row-major weights, optional normalization and explicit activations', () => {
  const spec = {
    mean: [1, 2], std: [2, 3],
    layers: [
      { weight: [[1, 2], [-2, 0]], bias: [0, 1], activation: 'elu' },
      { weight: [[1, 2]], bias: [-1], activation: 'relu' },
      { weight: [[0.5]], bias: [0], activation: 'tanh' },
      linear,
    ],
  };
  const predict = compileMLP(spec);
  const input = new Float32Array([3, 5]);
  const output = predict(input);
  assert.equal(output[0], 2 * Math.tanh(1 + Math.expm1(-1)) + 1);
  output[0] = 90;
  spec.mean[0] = 8;
  spec.layers[0].weight[0][0] = 100;
  assert.equal(predict(input)[0], 2 * Math.tanh(1 + Math.expm1(-1)) + 1);
  assert.equal(predict([3, -4])[0], 1);
  assert.deepEqual(Array.from(input), [3, 5]);
});

test('malformed weights, shapes and nonfinite numbers are rejected', () => {
  for (const spec of [
    {}, { layers: [] }, { layers: [{ ...linear, bias: [] }] },
    { layers: [linear, { ...linear, weight: [[2, 3]] }] },
    { layers: [{ ...linear, activation: 'toString' }] },
    { layers: [{ ...linear, weight: [[NaN]] }] },
    { layers: [linear], mean: [0, 1] }, { layers: [linear], std: [0] },
  ]) assert.throws(() => compileMLP(spec));
  const predict = compileMLP({ layers: [linear] });
  for (const obs of [[1, 2], [NaN], [Number.MAX_VALUE]]) assert.throws(() => predict(obs));
});

test('policy acts on current poses, holds predictions and starts fresh on reset', t => {
  const ctx = fixture(t);
  const seen = [], applied = [];
  const controller = createPolicyController(ctx, {
    decimation: 3,
    initialize: ({ data }) => { data.qpos[0] = 0.5; },
    observe: ({ data }) => {
      assert.equal(data.geom_xpos[0], data.qpos[0]);
      seen.push(data.time);
      return data.geom_xpos.subarray(0, 1);
    },
    predict: compileMLP({ layers: [linear] }),
    actuate: ({ data }, action) => {
      data.ctrl.set(action);
      applied.push(action[0]);
      action[0] = 99; // The controller must keep its own copy between ticks.
    },
  });
  for (let t = 0; t < 4; ++t) controller.step();
  assert.deepEqual(seen, [0, 0.03]);
  assert.deepEqual(applied.slice(0, 3), [2, 2, 2]);
  assert.ok(applied[3] > 2);
  assert.equal(ctx.data.time, 0.04);
  controller.reset();
  controller.step();
  assert.equal(ctx.data.time, 0.01);
  assert.equal(seen.at(-1), 0);
  assert.equal(applied.at(-1), 2);
});

test('bad inference or actuation cannot advance the simulation', t => {
  const ctx = fixture(t);
  const hooks = { observe: () => [0], predict: () => [0], actuate: () => {} };
  assert.throws(() => createPolicyController(ctx, { ...hooks, decimation: 1.5 }), /decimation/);
  for (const override of [
    { predict: () => [Infinity] }, { predict: async () => [1] },
    { observe: () => [NaN] }, { actuate: ({ data }) => data.ctrl.fill(NaN) },
  ]) {
    const policy = createPolicyController(ctx, { ...hooks, ...override });
    assert.throws(() => policy.step());
    assert.equal(ctx.data.time, 0);
  }
});
