// Restore the original mesh paths in the in-memory filesystem. Some static
// hosts already decode gzip, so only inflate streams with a gzip header.
export async function loadSceneModel(mj,xml,assets) {
  const files=await Promise.all(Object.entries(assets).map(async ([name,bytes])=>{
    if (!name.endsWith('.gz')) return [name,bytes]
    if (bytes[0]===31 && bytes[1]===139) {
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
      bytes=new Uint8Array(await new Response(stream).arrayBuffer())
    }
    return [name.slice(0,-3),bytes]
  }))
  return loadModel(mj,xml,Object.fromEntries(files))
}

/**
 * Compile MJCF with an optional in-memory asset bundle. Keys are paths relative
 * to the top-level XML, e.g. { "meshes/link.stl": new Uint8Array(buffer) }.
 * Caller owns the resulting model and must call model.delete() on teardown.
 */
export function loadModel(mj, xmlString, assets = {}) {
  const entries = Object.entries(assets);
  if (!entries.length) return mj.MjModel.from_xml_string(xmlString);

  const vfs = new mj.MjVFS();
  try {
    for (const [path, bytes] of entries) {
      if (!path || /[\\:\0]/.test(path) || path.startsWith('/') || path.split('/').includes('..')) {
        throw new Error(`Use a relative asset path with forward slashes: ${path}`);
      }
      if (!(bytes instanceof Uint8Array)) throw new TypeError(`Expected Uint8Array for ${path}`);
      vfs.addBuffer(path, bytes);
    }
    return mj.MjModel.from_xml_string(xmlString, vfs);
  } finally {
    vfs.delete();
  }
}

function validate(mj, model, fps, frames) {
  if (!Number.isFinite(fps) || fps <= 0 || !Number.isFinite(1 / fps)) {
    throw new RangeError('fps must be a finite positive number');
  }
  if (!Array.isArray(frames) || !frames.length) {
    throw new TypeError('qpos must be a nonempty array of frames');
  }
  const quaternions = [];
  for (let j = 0; j < model.njnt; ++j) {
    const type = model.jnt_type[j];
    if (type === mj.mjtJoint.mjJNT_FREE.value) quaternions.push(model.jnt_qposadr[j] + 3);
    if (type === mj.mjtJoint.mjJNT_BALL.value) quaternions.push(model.jnt_qposadr[j]);
  }
  const nq = model.nq;
  for (let i = 0; i < frames.length; ++i) {
    const row = frames[i];
    if (!Array.isArray(row) || row.length !== nq) {
      throw new RangeError(`qpos[${i}] must contain model.nq = ${nq} values`);
    }
    for (let j = 0; j < nq; ++j) {
      if (!Number.isFinite(row[j])) throw new TypeError(`qpos[${i}][${j}] must be finite`);
    }
    for (const j of quaternions) {
      const norm = Math.hypot(row[j], row[j + 1], row[j + 2], row[j + 3]);
      if (Math.abs(norm - 1) > 1e-3) throw new RangeError(`Expected a unit quaternion at qpos[${i}][${j}]`);
    }
  }
}

/**
 * Play an immutable { fps, qpos: number[][] } recording in model joint order.
 * Times are in seconds. Seeking clamps, advancing loops by default. The replay
 * owns the contents of data, so use a separate MjData for a concurrent controller.
 * Only poses are recorded. Derived velocities are interpolation estimates.
 */
export function createReplay({ mj, model, data }, recording) {
  const { fps, qpos: frames } = recording ?? {};
  validate(mj, model, fps, frames);
  const last = frames.length - 1;
  const duration = last / fps;
  let time = 0;

  function seek(seconds) {
    if (!Number.isFinite(seconds)) throw new TypeError('Time must be finite');
    time = Math.min(duration, Math.max(0, seconds));
    const frame = time === duration ? last : time * fps;
    const index = Math.min(Math.floor(frame), last);
    data.time = time;
    data.qpos.set(frames[index]);
    if (index < last) {
      // Use the model's tangent space for free and ball joints. Linear blending
      // of qpos alone would fail for equivalent rotations encoded as q and -q.
      mj.mj_differentiatePos(model, data.qvel, 1 / fps, frames[index], frames[index + 1]);
      mj.mj_integratePos(model, data.qpos, data.qvel, (frame - index) / fps);
    } else {
      data.qvel.fill(0);
    }
    mj.mj_normalizeQuat(model, data.qpos);
    mj.mj_forward(model, data);
    return time;
  }

  function advance(dtSeconds, loop = true) {
    const next = time + dtSeconds;
    if (!Number.isFinite(dtSeconds) || !Number.isFinite(next)) throw new TypeError('Time step must be finite');
    if (!loop || !duration) return seek(next);
    const wrapped = next % duration;
    return seek(wrapped < 0 ? wrapped + duration : wrapped);
  }

  function reset() {
    mj.mj_resetData(model, data);
    return seek(0);
  }

  reset();
  return { duration, get time() { return time; }, seek, advance, reset };
}
