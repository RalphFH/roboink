// A ball returns every three beats. Each hand alternates a contact stroke
// with an empty recovery while the other hand takes the next beat.
const beat = .35, dwell = .21, first = .12, flight = 3*beat - dwell
const transit = beat - dwell/2, omega = Math.PI/dwell
const spread = .34, reach = .6, height = .68, g = 9.81
const clearance = .062 + .012 // Ball radius + half the paddle thickness.
const colors = { amber:'#ffcf3d', aqua:'#60facc', coral:'#ff7752' }

// Both wrists pitch around -Y. Keep each elbow on its outer branch.
function inverse(side, x, z, tilt) {
  const a = .65, b = .63
  const dx = x - side*1.16, dz = z - .27
  const cos = (dx*dx + dz*dz - a*a - b*b) / (2*a*b)
  const elbow = side*Math.acos(Math.min(1, Math.max(-1, cos)))
  let heading = Math.atan2(dz, dx)
  if (side > 0 && heading < 0) heading += 2*Math.PI
  const shoulder = heading - Math.atan2(b*Math.sin(elbow), a + b*Math.cos(elbow))
  return [shoulder, elbow, -tilt - shoulder - elbow]
}

function pose(arm, time) {
  const { start, side, x, z, vx, vz, ax, az } = arm
  const t = time - start, u = Math.min(dwell, Math.max(0, t))

  // The cosine term scoops inward by "spread" with zero net velocity
  // change. Point the paddle normal along the planned contact force.
  const c = Math.cos(omega*u)
  const tilt = Math.atan2(ax - .5*side*spread*omega*omega*c, az)
  const px = x + vx*u + .5*ax*u*u - side*spread*.5*(1-c) - clearance*Math.sin(tilt)
  const pz = z + vz*u + .5*(az-g)*u*u - clearance*Math.cos(tilt)

  // Before and after the stroke, Hermite cubics connect to a neutral pose
  // at rest and match the contact trajectory's position and velocity.
  const a = Math.max(0, 1 - Math.abs(t-u)/transit)
  const w = a*a*(3 - 2*a), m = Math.sign(t-u)*a*a*(1-a)*transit
  return inverse(side,
    (1-w)*side*reach + w*px + m*(vx + ax*u),
    (1-w)*.61 + w*pz + m*(vz + (az-g)*u),
    w*tilt)
}

function createJuggle({ mj, model, data }) {
  const opt = model.opt, dt = opt.timestep
  opt.delete()
  let arms, passes, touched, failed, pulse, direction

  function plan(k) {
    // The six arm joints precede the three free joints (7 positions,
    // 6 velocities each). Predict the ball's state at the next catch.
    const start = first + k*beat, side = k%2 ? 1 : -1
    const i = 6 + (k%3)*7, j = 6 + (k%3)*6, t = start - data.time
    const vx = data.qvel[j], vz = data.qvel[j+2] - g*t
    const x = data.qpos[i] + vx*t
    const z = data.qpos[i+2] + data.qvel[j+2]*t - .5*g*t*(t+dt)

    // Solve for the mean support acceleration. It acts during dwell and
    // its change in velocity carries through the subsequent free flight.
    const T = 3*beat, scale = dwell*(T - dwell/2)
    const ax = (-side*reach - x - vx*T + side*spread)/scale
    const az = (height - z - vz*T + g*T*T/2)/scale
    return { k, start, side, x, z, vx, vz, ax, az }
  }

  function drive(arm, initialize = false) {
    const q = pose(arm, data.time), prev = pose(arm, data.time-dt)
    const offset = 3*(arm.k%2)
    for (let i = 0; i < 3; ++i) {
      const velocity = (q[i] - prev[i])/dt
      if (initialize) {
        data.qpos[offset+i] = q[i]
        data.qvel[offset+i] = velocity
      }
      // Feed forward desired velocity via the position servo's kv/kp ratio.
      data.ctrl[offset+i] = q[i] + (400/100000)*velocity
    }
  }

  function reset() {
    mj.mj_resetData(model, data)
    passes = 0
    touched = failed = false
    pulse = null
    direction = 1
    // Start mid-cascade with three staggered, unconstrained ballistic arcs.
    for (let i = 0; i < 3; ++i) {
      const t = first + i*beat, side = i%2 ? 1 : -1
      const vx = side*(2*reach-spread)/flight, vz = g*(t - flight/2)
      data.qpos[6+i*7] = side*reach - t*vx
      data.qpos[8+i*7] = height - t*vz + .5*g*t*(t+dt)
      data.qvel[6+i*6] = vx
      data.qvel[8+i*6] = vz
    }
    arms = [plan(0), plan(1)]
    for (const arm of arms) drive(arm, true)
    mj.mj_forward(model, data)
  }

  function step() {
    if (!failed) {
      for (let i = 0; i < 2; ++i) {
        const { k, start } = arms[i]
        if (data.time > start + dwell + transit) arms[i] = plan(k+2)
        else if (data.time < start-.02) arms[i] = plan(k)
        drive(arms[i])
      }
    }
    if (pulse) data.qfrc_applied[pulse.index] = pulse.force
    mj.mj_step(model, data)
    if (pulse && --pulse.ticks === 0) {
      data.qfrc_applied[pulse.index] = 0
      pulse = null
    }
    if (failed) return

    // Only count a pass after contact and a successful upward return.
    const elapsed = data.time - (first + passes*beat)
    const j = 6 + 6*(passes%3)
    if (elapsed >= 0 && data.qfrc_constraint[j+2] > 0 && data.qvel[j+2] < 0) touched = true
    if (elapsed >= dwell) {
      if (touched && data.qvel[j+2] > 1 && data.qvel[j]*(passes%2 ? -1 : 1) > 0) {
        ++passes
        touched = false
      } else {
        failed = true
        data.ctrl.set(data.qpos.subarray(0,6))
      }
    }
  }

  reset()
  return {
    reset, step,
    perturb() {
      if (pulse || failed) return
      // A 20 ms lateral force on the highest ball, only on user request.
      let i = 0
      for (let j = 1; j < 3; ++j) if (data.qpos[8+j*7] > data.qpos[8+i*7]) i = j
      pulse = { index:6+6*i, force:.39*direction, ticks:Math.round(.02/dt) }
      direction *= -1
    },
    get passes() { return passes },
    get phase() {
      if (failed) return 'failed'
      return passes === 1 ? '1 pass' : passes + ' passes'
    },
  }
}

export const juggleProject = {
  id: 'juggle',
  title: 'Three-ball cascade',
  method: 'Flight prediction · IK',
  description: 'Two robots meet each descending ball with a tilted paddle and launch it toward the opposite arm.',
  detail: 'Both arms predict the next contact from the ball’s position and velocity. A tilting paddle redirects it toward the opposite arm. Nudge the highest ball to change its flight.',
  xml: 'juggle.xml',
  live: createJuggle,
  action: 'Nudge',
  rate: .5,
  autoPerturb: false,
  camera: { eye:[.6,-5.8,2.3], focus:[0,0,.79], width:3.4, height:2.24 },
  trail: Object.entries(colors).map(([name,color]) => ({ name, color, radius:.014 })),
  lineWidth: 1.9,
  style({ name, body }) {
    if (colors[name]) return { region:name, ink:colors[name], solid:colors[name] }
    if (name === 'bed') return { mat:true, round:.018, stroke:.54, ink:'#11161c', solid:'#27313b' }
    if (name.endsWith('_led')) return { region:name, ink:'#60facc', solid:'#60facc' }
    if (name.endsWith('_collar') || name.endsWith('_sleeve') || name.endsWith('_bolt')) {
      return { region:name, stroke:.56, ink:'#27313b', solid:'#485667' }
    }
    if (name.endsWith('_paddle')) return { region:name, round:.009, ink:'#364355', solid:'#cdd7e0' }
    return { region:name || body, round:.01, stroke:.89, ink:'#121922', solid:'#a3aebf' }
  },
}
