const clip = (x, limit) => Math.max(-limit, Math.min(limit, x))
const strideTime = .46, stance = .61
const height = .36, span = .448, start = -.99
const axis = .36, post = .108, boom = .34, rod = .445
const side = info => info.name.startsWith('left') ? -1 : 1

function leg(phase, speed, lift, out, i) {
  // Stance tracks a stationary contact. Match both position and velocity
  // at takeoff and touchdown to avoid kicking the deck.
  let x = speed * strideTime * (.5 * stance - phase)
  let z = height
  if (phase > stance) {
    const s = (phase - stance) / (1 - stance)
    x += speed * strideTime * s*s*(3 - 2*s)
    z -= .065 * lift * Math.sin(Math.PI * s) ** 2
  }
  const angle = Math.acos(clip(Math.hypot(x, z) / span, 1))
  out[2*i] = Math.atan2(x,z) - angle
  out[2*i+1] = 2*angle
}

export function feedback({ qpos:q, qvel:v }) {
  const arm = q[3] + q[12], rate = v[3] + v[12]
  const pole = arm + q[13], omega = rate + v[13]
  // Linearized cart-pole law in world coordinates. Convert pivot
  // acceleration to motor torque through the arm's effective inertia.
  const accel = .34*(56*arm + 41.8*rate) + 152*pole + 29.9*omega
  return .033 * accel / .34 + .06*v[12] - 1.494*Math.sin(arm) + .40*Math.sin(pole)
}

function createBridge({mj, model, data, armPolicy}) {
  const q = data.qpos, v = data.qvel
  let tick, velocity, lift, direction, pull, pulse, impulse, failed
  function reset() {
    mj.mj_resetData(model, data)
    tick = velocity = lift = pulse = 0
    direction = 1
    pull = null
    failed = false
    // Start parallel to the loaded deck, with the pole vertical in the world.
    const a = -.166, z = .043 + .034 + height
    q[0] = q[3] = a
    q[1] = Math.cos(a)*start + Math.sin(a)*z
    q[2] = axis - Math.sin(a)*start + Math.cos(a)*z
    q[12] = -a
    for (let i = 0; i < 4; i++) leg(0, 0, 0, data.ctrl, i)
    q.set(data.ctrl.subarray(0,8),4)
    mj.mj_forward(model, data)
  }
  function dragOrigin(info) {
    if (info.body === 'pole') {
      const arm = q[3] + q[12], pole = arm + q[13]
      return [
        q[1] + post*Math.sin(q[3]) + boom*Math.sin(arm) + rod*Math.sin(pole), 0,
        q[2] + post*Math.cos(q[3]) + boom*Math.cos(arm) + rod*Math.cos(pole),
      ]
    }
    const r = side(info)*1.499
    return [r*Math.cos(q[0]), 0, axis - r*Math.sin(q[0])]
  }

  function perturbations() {
    const force = data.qfrc_applied
    force[0] = force[1] = force[3] = force[12] = force[13] = 0
    if (pull?.info.body === 'pole') {
      // A horizontal spring at the tip, projected through its Jacobian.
      const zPole = rod * Math.cos(q[3]+q[12]+q[13])
      const zArm = zPole + boom * Math.cos(q[3]+q[12])
      const zTrunk = zArm + post * Math.cos(q[3])
      const vx = v[1] + zTrunk*v[3] + zArm*v[12] + zPole*v[13]
      const fx = clip(.72*(pull.x - dragOrigin(pull.info)[0]) - .05*vx, .113)
      force[1] = fx
      force[3] = zTrunk*fx
      force[12] = zArm*fx
      force[13] = zPole*fx
    } else if (pull) {
      const angle = clip(side(pull.info)*(axis-pull.z)/1.499, .24)
      force[0] = clip(890*(angle-q[0]) - 72*v[0], 150)
    } else if (pulse > 0) {
      force[0] = impulse
      --pulse
    }
  }

  function step() {
    // Reverse near the end in deck coordinates. Only the eight leg
    // servos propel the body, via the pad contacts.
    const pos = Math.cos(q[0])*q[1] - Math.sin(q[0])*(q[2]-axis)
    if (direction*pos > .92) direction *= -1
    velocity += .002 * clip((direction*.32 - velocity)*6, .68)
    lift = Math.min(1, lift + .004)
    const phase = .05 + tick*.002 / strideTime
    for (let i = 0; i < 4; i++) {
      leg((phase + ((i === 1 || i === 2) ? .5 : 0)) % 1, velocity, lift, data.ctrl, i)
    }
    perturbations()
    const torque = failed ? 0 : armPolicy ? armPolicy({data,tick,velocity}) : feedback(data)
    if (!Number.isFinite(torque)) throw new RangeError('Invalid shoulder torque')
    data.ctrl[8] = clip(torque, 14)
    mj.mj_step(model, data)
    tick++
    if (Math.abs(q[3]+q[12]+q[13]) > 1.0 || q[2] < .3) failed = true
  }
  reset()
  return {
    step, reset, dragOrigin,
    grab(x,z,info) {
      if (!Number.isFinite(x) || !Number.isFinite(z)) throw new RangeError('Invalid bridge drag')
      pull = { x, z, info }
      pulse = 0
    },
    release() { pull = null },
    perturb() {
      impulse = q[0] > 0 ? -93 : 93
      pulse = 68
    },
    get disturbed() { return !!pull || pulse>0 },
    get phase() {
      if (failed) return 'failed'
      if (pull != null) return 'drag'
      if (pulse > 0 || Math.abs(q[3]+q[12]+q[13]) > .06) return 'Recovering'
      return velocity < 0 ? 'Returning' : 'Crossing'
    },
  }
}

export const bridgeProject = {
  id: 'bridge', title: 'Bridge walk', short: 'Bridge',
  xml: 'bridge.xml', live: createBridge,
  method: 'Gait IK · Pole feedback',
  description: 'A quadruped balances a hinged pole as its weight tips the bridge.',
  detail: 'Four pairs of leg servos track a diagonal trot. The body can move forward, rise and pitch. A shoulder motor keeps the unpowered pole upright.',
  camera: {
    eye: [1.55,-4.2,2.12], focus: [0,0,.805], width: 3.58, height: 2.46,
  },
  metric({qpos:q}) {
    const angle = Math.abs(q[3]+q[12]+q[13]) * 180/Math.PI
    return 'Pole tilt ' + angle.toFixed(1) + '°'
  },
  action: 'Rock bridge', labels: {failed:'Pole fell'},
  lineWidth: 1.85,
  interaction: {
    plane: 'xz',
    draggable: info => info.body === 'rocker' || info.body === 'pole',
    hint: 'Lift the deck or pull the tip', goalHint: 'Release to recover',
  },
  style({ name, body }) {
    const region = name
    if (name === 'tip' || name === 'collar' || name === 'axis') {
      return { region, stroke:.85, ink:'#ff794e', solid:'#ff7045' }
    }
    if (name === 'visor' || name.startsWith('bolt') || name.endsWith('End')) {
      return { region, stroke:.54, round:.009, ink:'#74f4d0', solid:'#55edc6' }
    }
    if (body === 'rocker') {
      if (name.includes('Tick')) {
        return { region:'deck', stroke:.63, ink:'#455462', solid:'#8192a0' }
      }
      if (name.endsWith('Rail') || name.endsWith('Edge')) {
        return { region:'rail', stroke:.18, ink:'#527e85', solid:'#638c96' }
      }
      return { region:'deck', stroke:.63, ink:'#111920', solid:'#293440' }
    }
    if (body === 'world') {
      return { region, stroke:.54, round:.02, ink:'#17232e', solid:'#43505f' }
    }
    if (name.startsWith('foot')) {
      return { region, stroke:.92, ink:'#77ecce', solid:'#58e8c7' }
    }
    const steel = /^(pin|bearing|lower|pivotCap|cuff|rod|spine)/.test(name)
    return {
      region, round:.023, stroke:steel ? .76 : 1,
      ink:steel ? '#3a4651' : '#10151c', solid:steel ? '#bbcbd8' : '#435161',
    }
  },
}
