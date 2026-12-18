// Optional read-only probe of real forward passes. It never calls the policy.
const probes=new WeakMap()
export function observeMLP(spec,callback) {
  if (callback) probes.set(spec,callback)
  else probes.delete(spec)
}

// Small, synchronous adapter for exported dense policies. No training runtime.
const activations = {
  linear: x => x,
  silu: x => x / (1 + Math.exp(-x)),
  elu: x => x < 0 ? Math.expm1(x) : x,
  relu: x => Math.max(0, x),
  tanh: Math.tanh,
};

function vector(values, size, label) {
  if (!(Array.isArray(values) || ArrayBuffer.isView(values)) ||
      !values.length || values.length !== size) {
    throw new TypeError(`${label} must be a nonempty vector of length ${size ?? 'matching the network'}`);
  }
  for (const x of values) {
    if (!Number.isFinite(x)) throw new RangeError(`${label} must contain only finite numbers`);
  }
  return Float64Array.from(values);
}

/**
 * Dense weights use [output][input] order. Supply the exact training-time
 * denominator as std (including epsilon if used). No implicit action clipping.
 */
// Larger actors pack each row-major matrix as little-endian float32.
function matrix(layer) {
  if (!layer?.packed) return layer?.weight
  const {rows,cols,packed}=layer
  const bytes=Uint8Array.from(atob(packed),ch=>ch.charCodeAt(0))
  if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(cols) ||
      rows<1 || cols<1 || rows*cols*4!==bytes.length) throw Error('Invalid packed matrix')
  const view=new DataView(bytes.buffer)
  return Array.from({length:rows},(_,i)=>Float32Array.from({length:cols},(_,j)=>view.getFloat32(4*(i*cols+j),true)))
}

export function compileMLP(spec) {
  if (!Array.isArray(spec?.layers) || !spec.layers.length) throw new TypeError('Expected MLP layers');
  const inputs = spec.layers[0]?.cols ?? spec.layers[0]?.weight?.[0]?.length;
  let width = inputs;
  const layers = Array.from(spec.layers, (layer, i) => {
    const { bias, activation } = layer ?? {};
    const weight = matrix(layer)
    if (!Array.isArray(weight) || !weight.length) throw new TypeError(`Invalid weight in layer ${i}`);
    if (typeof activation !== 'string' || !Object.hasOwn(activations, activation)) {
      throw new TypeError(`Invalid activation in layer ${i}`);
    }
    const rows = Array.from(weight, row => vector(row, width, `layer ${i} weight row`));
    width = rows.length;
    return { rows, offsets: vector(bias, width, `layer ${i} bias`), activate: activations[activation] };
  });
  const mean = spec.mean === undefined ? new Float64Array(inputs) : vector(spec.mean, inputs, 'mean');
  const std = spec.std === undefined ? new Float64Array(inputs).fill(1) : vector(spec.std, inputs, 'std');
  if (std.some(x => x <= 0)) throw new RangeError('std must be positive');

  return function predict(observation) {
    let x = vector(observation, inputs, 'observation');
    for (let j = 0; j < inputs; ++j) x[j] = (x[j] - mean[j]) / std[j];
    const normalized=x;
    for (const { rows, offsets, activate } of layers) {
      const y = offsets.slice();
      for (let i = 0; i < y.length; ++i) {
        const row = rows[i];
        for (let j = 0; j < x.length; ++j) y[i] += row[j] * x[j];
        if (!Number.isFinite(y[i])) throw new RangeError('Nonfinite MLP preactivation');
        y[i] = activate(y[i]);
      }
      x = y;
    }
    probes.get(spec)?.(normalized.slice(),x.slice());
    return x;
  };
}

/** Run inference every decimation ticks, applying the held action each tick. */
export function createPolicyController(ctx, { decimation = 1, observe, predict, actuate, initialize = () => {} }) {
  if (!Number.isSafeInteger(decimation) || decimation < 1) throw new RangeError('decimation must be a positive integer');
  for (const hook of [observe, predict, actuate, initialize]) {
    if (typeof hook !== 'function') throw new TypeError('Expected synchronous policy hooks');
  }
  const { mj, model, data } = ctx;
  let tick, action;

  function reset() {
    tick = 0;
    action = null;
    mj.mj_resetData(model, data);
    if (initialize(ctx)?.then) throw new TypeError('initialize must be synchronous');
    mj.mj_forward(model, data);
  }

  function step() {
    if (tick % decimation === 0) {
      // After mj_step, derived poses can still describe the pre-integration state.
      if (tick) mj.mj_forward(model, data);
      const obs = observe(ctx);
      const next = predict(vector(obs, obs?.length, 'observation'));
      action = vector(next, action?.length ?? next?.length, 'action');
    }
    if (actuate(ctx, action.slice())?.then) throw new TypeError('actuate must be synchronous');
    if (!data.ctrl.every(Number.isFinite)) throw new RangeError('Nonfinite actuator control');
    mj.mj_step(model, data);
    ++tick;
  }

  reset();
  return { reset, step };
}
