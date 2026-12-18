// This contract is shared with tools/rl/push_env.py. Two independent joint
// increments steer the arm, keeping the stylus upright via joint coupling.
import { compileMLP } from './policy.js'

const tilt = -.030, length = 1.12*Math.cos(tilt), stride = 20
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))

export function contactHeight(x, y) {
  return .052 + Math.hypot(x - .36, y - .32)*Math.tan(tilt)
}

export function reference(pan, half) {
  const radius = length*Math.cos(half)
  return [.36 + radius*Math.cos(pan), .32 + radius*Math.sin(pan), .052 + radius*Math.tan(tilt)]
}

export function observation(pan, half, puck, velocity, goal) {
  const [x, y] = reference(pan, half)
  const c = Math.cos(pan), s = Math.sin(pan)
  const dx = goal[0]-puck[0], dy = goal[1]-puck[1]
  const d = Math.max(1e-8, Math.hypot(dx, dy))
  const features = []
  function project(a,b,scale) {
    features.push((b*c-a*s)/scale, (a*c+b*s)/scale)
  }
  project(dx,dy,d)
  project(puck[0]-x-.074*dx/d, puck[1]-y-.074*dy/d, .04)
  project(velocity[0], velocity[1], .3)
  return [...features, Math.min(1,d/.12), (length*Math.cos(half)-.6)/.4]
}

export function contactPolicy(weights, dt) {
  if (weights.task !== 'roboink/puck-contact-v1' || weights.stride !== stride ||
      weights.layers?.[0]?.weight?.[0]?.length !== 8 || weights.layers.at(-1).bias?.length !== 2 ||
      Math.abs(dt-.002) > 1e-8) throw Error('Expected RoboInk push PPO weights and a 2 ms timestep')
  const predict = compileMLP(weights)
  let pan, half, tick, dPan, dHalf
  return {
    start(ctrl) {
      pan = ctrl[0]
      half = -ctrl[2]/2
      tick = 0
    },
    step(data, goal) {
      if (tick === 0) {
        const obs = observation(pan, half, data.qpos.subarray(4,6), data.qvel.subarray(4,6), goal)
        const [a,b] = predict(obs)
        dPan = (clamp(pan + .021*Math.tanh(a), -3.10, -.20)-pan)/stride
        dHalf = (clamp(half - .015*Math.tanh(b), .30, 1.43)-half)/stride
      }
      pan += dPan
      half += dHalf
      tick = (tick+1)%stride
      data.ctrl.set([pan, half+tilt, -2*half, half-tilt])
      return reference(pan, half)
    },
  }
}
