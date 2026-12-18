// Scripted approach, with either IK or PPO during the push. Units are metres and seconds.
// Joint order is pan, shoulder, elbow, wrist, then puck x, y, z, spin.
import { contactPolicy, contactHeight } from './push_ppo.js';

const start = [-0.29, -0.055];
const hover = 0.185;
const touch = 0.028;
const contact = 0.057 + 0.017; // puck radius + spherical tip radius
const clearance = contact + 0.038;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

function bounded(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Expected finite table coordinates');
  return [clamp(x, -0.40, 0.30), clamp(y, -0.235, 0.05)];
}

// Equal-length two-link solution in the vertical plane selected by the base.
// The wrist cancels the forearm pitch, keeping the stylus vertical.
function ik([x, y, z]) {
  const dx = x - 0.36, dy = y - 0.32;
  const r = Math.hypot(dx, dy), h = z + 0.188 - 0.24;
  const half = Math.acos(clamp(Math.hypot(r, h) / 1.12, 0, 1));
  const shoulder = Math.atan2(h, r) + half;
  return [Math.atan2(dy, dx), shoulder, -2 * half, 2 * half - shoulder];
}

export function createPush({ mj, model, data, weights, usePPO = false }) {
  if (model.nq !== 8 || model.nu !== 4) throw new Error('createPush expects the example model push.xml');
  const options = model.opt;
  const dt = options.timestep;
  options.delete();
  const actor = weights ? contactPolicy(weights, dt) : null;
  if (usePPO && !actor) throw Error('Missing PPO actor');
  let network = usePPO;
  let goal, drag, phase, stage, target;

  function reset() {
    mj.mj_resetData(model, data);
    goal = [0.18, -0.19];
    drag = null;
    phase = 'approach';
    stage = 'align';
    target = [...start, 0.23];
    const joints = ik(target);
    data.qpos.set([...joints, ...start]);
    data.ctrl.set(joints);
    mj.mj_forward(model, data);
  }

  function replan() {
    phase = drag ? 'drag' : 'approach';
    stage = 'lift';
  }

  // Bound the Cartesian reference velocity between IK solutions.
  function move(to, speed) {
    const delta = to.map((v, i) => v - target[i]);
    const scale = Math.min(1, speed * dt / Math.hypot(...delta));
    target = target.map((v, i) => v + scale * delta[i]);
    return scale === 1;
  }

  function step() {
    // MuJoCo resolves the forces on the puck. Only reset writes to qpos.
    const q = data.qpos, v = data.qvel, force = data.qfrc_applied;
    const x = q[4], y = q[5];
    const distance = Math.hypot(goal[0] - x, goal[1] - y);
    const ux = (goal[0] - x) / (distance || 1), uy = (goal[1] - y) / (distance || 1);
    const behind = (offset, z) => [x - ux * offset, y - uy * offset, z];
    const raise = () => move([target[0], target[1], hover], 0.42);

    let controlWritten = false;
    if (drag) {
      raise();
      // A bounded spring-damper follows the pointer in the table plane.
      for (let i = 4; i < 6; i++) {
        const spring = clamp(140 * (drag[i - 4] - q[i]), -14, 14);
        force[i] = clamp(spring - 10 * v[i], -4, 4);
      }
    } else if (distance < 0.013 || (phase === 'success' && distance < 0.018)) {
      if (network) stage = 'lift';
      if (raise() && Math.hypot(v[4], v[5]) < 0.02) phase = 'success';
    } else if (stage === 'lift' || phase === 'success') {
      phase = 'approach';
      if (raise()) stage = 'align';
    } else if (stage === 'align') {
      if (move(behind(clearance, hover), 0.50)) stage = 'lower';
    } else if (stage === 'lower') {
      const approach = behind(clearance, touch);
      if (network) approach[2] = contactHeight(approach[0], approach[1]);
      if (move(approach, 0.31)) {
        if (network) actor.start(ik(target));
        phase = 'push';
        stage = 'push';
      }
    } else {
      // Track a point just inside the puck, continually recomputing the push
      // direction. A large lateral error means the tip needs repositioning.
      const error = Math.hypot(target[0] - x + contact * ux, target[1] - y + contact * uy);
      if (error > (network ? .058 : .055)) replan();
      else if (network) {
        target = actor.step(data, goal);
        controlWritten = true;
      } else move(behind(contact - 0.009, touch), Math.min(0.185, 3 * distance));
    }
    if (!controlWritten) data.ctrl.set(ik(target));
    mj.mj_step(model, data);
  }

  reset();
  return {
    reset, step,
    get network() { return network; },
    setNetwork(value) {
      if (value && !actor) throw Error('Missing PPO actor');
      const currentGoal = goal;
      network = value;
      reset();
      goal = currentGoal;
    },
    get puck() { return [data.qpos[4], data.qpos[5], touch + data.qpos[6]]; },
    get goal() { return [...goal]; },
    get phase() { return phase; },
    setGoal(x, y) { goal = bounded(x, y); replan(); },
    grab(x, y) { drag = bounded(x, y); replan(); },
    release() {
      if (!drag) return;
      drag = null;
      data.qfrc_applied.fill(0, 4, 6);
      replan();
    }
  };
}
