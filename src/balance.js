import { compileMLP, createPolicyController } from './policy.js'

const length = .59, pivot = .202
const clamp = (x, limit) => Math.max(-limit, Math.min(limit, x))

function createBalance(ctx) {
  const { data, weights } = ctx
  let pull, pulse, direction, failed, network = true
  const predict = compileMLP(weights)
  const controller = createPolicyController(ctx, {
    decimation: 5, // 500 Hz physics, 100 Hz network
    initialize() {
      data.qpos.set([-.16, .17])
      pull = null
      pulse = 0
      direction = 1
      failed = false
    },
    observe: () => [...data.qpos, ...data.qvel],
    predict: observation => network ? predict(observation) : [0],
    actuate(_, action) {
      data.ctrl[0] = failed ? 0 : 55*clamp(action[0],1)
    },
  })

  function dragOrigin() {
    const [x, a] = data.qpos
    return [x + length*Math.sin(a), 0, pivot + length*Math.cos(a)]
  }

  function step() {
    const [,a] = data.qpos, [vx,omega] = data.qvel
    const dx = length*Math.sin(a), dz = length*Math.cos(a)
    let fx = 0, fz = 0
    if (pull) {
      // A bounded spring attaches the pointer to the mass in the X-Z plane.
      const [x,,z] = dragOrigin()
      fx = clamp(9*(pull[0]-x)-1.6*(vx+omega*dz),2.4)
      fz = clamp(6*(pull[1]-z)+1.2*omega*dx,.65)
    } else if (pulse > 0) {
      fx = direction*1.85
      --pulse
    }
    // J_tip^T F, independent of the network's single cart actuator.
    data.qfrc_applied.set([fx, dz*fx - dx*fz])
    controller.step()
    if (Math.abs(data.qpos[1]) > 1.08) failed = true
  }
  return {
    reset: controller.reset, step, dragOrigin,
    get network() { return network },
    setNetwork(value) { network = value; controller.reset() },
    grab(x,z) {
      if (!Number.isFinite(x) || !Number.isFinite(z)) throw new RangeError('Invalid tip coordinates')
      pull = [clamp(x, .48), z]
      pulse = 0
    },
    release() { pull = null },
    perturb() {
      direction *= -1
      pulse = 30
    },
    get disturbed() { return !!pull || pulse>0 },
    get phase() {
      if (failed) return 'failed'
      if (pull) return 'drag'
      return Math.abs(data.qpos[1]) < .02 && Math.abs(data.qpos[0]) < .035 ? 'Balancing' : 'Recovering'
    },
  }
}

export const balanceProject = {
  id: 'balance',
  title: 'Pole balance',
  method: 'MLP · Imitation learning',
  description: 'A tiny neural controller catches a falling pole by driving the cart underneath it.',
  xml: 'balance.xml',
  weights: 'balance.json',
  live: createBalance,
  camera: {
    eye: [.68, -2.23, 1.0], focus: [0, 0, .365],
    width: 2.02, height: 1.43,
  },
  lineWidth: 2.1,
  interaction: {
    draggable: info => info?.body === 'pole',
    plane: 'xz',
    hint: 'Pull the tip', goalHint: 'Release to recover',
  },
  style({ name, body, index }) {
    const region = name || 'part'+index
    if (name === 'bed') return { mat:true, round:.018, stroke:.54, ink:'#11161c', solid:'#27313b' }
    if (name === 'tip') return { region, ink:'#ff7352', solid:'#ff7352' }
    if (name === 'pin' || name === 'center') return { region, stroke:.4, ink:'#7af8da', solid:'#7af8da' }
    if (name.startsWith('rail') || name.startsWith('stop')) {
      return { region, round:.013, stroke:.62, ink:'#161c23', solid:'#586371' }
    }
    const steel = name === 'stem' || name === 'axle' || name.startsWith('hub') || name === 'top'
    return {
      region, round: body === 'cart' ? .019 : .008,
      ink:steel ? '#303b47' : '#101319', solid:steel ? '#c9d4de' : '#485667',
      stroke:name.startsWith('hub') ? .68 : 1,
    }
  },
}
