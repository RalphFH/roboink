// Coordinates are [radius, height] about the bowl's local Z axis. The three
// contiguous sections make one closed, double-walled surface of revolution.
const surfaces = {
  shell: [[0,0],[.046,0],[.050,.002],[.050,.007],[.058,.010],[.067,.016],
    [.076,.024],[.085,.035],[.093,.049],[.100,.066],[.106,.085],[.108,.098]],
  rim: [[.108,.098],[.109,.100],[.108,.103],[.106,.104],[.103,.104],
    [.101,.103],[.100,.101],[.100,.098]],
  inside: [[.100,.098],[.098,.086],[.092,.068],[.085,.053],[.078,.041],
    [.069,.030],[.058,.021],[.048,.015],[.036,.012],[0,.012]],
}
const colors = {
  'bowl-blue':  { shell:'#56b9ff', rim:'#c7efff', inside:'#256aad' },
  'bowl-coral': { shell:'#ff7265', rim:'#ffd4bb', inside:'#be4443' },
  'bowl-gold':  { shell:'#ffcf3d', rim:'#fff1a6', inside:'#c27a18' },
}
const bowls = Object.keys(colors)
const hover = .265
const home = [-.18, .055, hover]
const clamp = (n, min, max) => Math.min(max, Math.max(min, n))

// The wrist compensates for the pitch of two equal links. The commanded point
// is the lower face of the vacuum cup, 205 mm below the wrist pivot.
function ik([x, y, z]) {
  const dx = x - .36, dy = y - .32, h = z + .205 - .24
  const half = Math.acos(clamp(Math.hypot(dx, dy, h) / 1.12, 0, 1))
  const shoulder = Math.atan2(h, Math.hypot(dx, dy)) + half
  return [Math.atan2(dy, dx), shoulder, -2 * half, 2 * half - shoulder]
}

export function createBowls({ mj, model, data }) {
  const options = model.opt, dt = options.timestep
  options.delete()
  const valve = mj.mj_name2id(model, mj.mjtObj.mjOBJ_SITE.value, 'vacuum')
  let stage, target, drag, next, holding, settled

  // The three slide joints of each bowl follow four revolute arm joints.
  const pos = i => Array.from(data.qpos.subarray(4 + i*3, 7 + i*3))
  function reset() {
    mj.mj_resetData(model, data)
    target = home.slice()
    next = 1
    stage = 'Approach'
    holding = false
    settled = 0
    drag = null
    const angles = ik(home)
    data.qpos.set([...angles, -.015,-.205,0, -.337,.02,0, .259,-.048,0])
    data.ctrl.set(angles)
    mj.mj_forward(model, data)
  }

  // Wait for the measured vacuum site as well as the reference to settle
  // before switching each constraint. No bowl pose is written during a step.
  function reach(to, speed) {
    const delta = to.map((x, i) => x - target[i])
    const ratio = Math.min(1, speed * dt / Math.hypot(...delta))
    target = target.map((x, i) => x + ratio*delta[i])
    const site = data.site_xpos
    const error = Math.hypot(...to.map((x, i) => x - site[valve*3 + i]))
    settled = ratio === 1 && error < .004 ? settled + dt : 0
    if (settled < .022) return false
    settled = 0
    return true
  }

  function grab(x, y, info) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Invalid table coordinates')
    const index = drag?.index ?? bowls.indexOf(info.body)
    if (index < 0) throw new Error('Pick a bowl')
    // Previously nested bowls slide as a single stack. A held bowl can be
    // steered through the arm rather than pulling against the suction cup.
    drag = { index: index < next ? 0 : index, x:clamp(x,-.39,.335), y:clamp(y,-.24,.07) }
    stage = 'Lift'
  }

  function release() {
    if (!drag) return
    drag = null
    data.qfrc_applied.fill(0, 4)
    settled = 0
    stage = 'Lift'
  }

  function step() {
    const [x, y, z] = next < 3 ? pos(next) : home
    const [gx, gy, gz] = pos(next - 1)
    if (drag) {
      if (holding && drag.index === next && target[2] > hover - .005) {
        reach([drag.x, drag.y, hover], .65)
      } else {
        reach([target[0], target[1], hover], .55)
        if (!(holding && drag.index === next)) {
          const j = 4 + drag.index * 3
          for (const a of [0,1]) {
            const error = (a ? drag.y : drag.x) - data.qpos[j+a]
            const spring = clamp(190 * error, -14, 14)
            data.qfrc_applied[j+a] = clamp(spring - 17 * data.qvel[j+a], -10, 10)
          }
        }
      }
    } else if (stage === 'Lift') {
      if (reach([target[0], target[1], hover], .50)) {
        stage = holding ? 'Transfer' : next < 3 ? 'Approach' : 'Return'
      }
    } else if (stage === 'Approach') {
      if (reach([x, y, hover], .70)) stage = 'Pick'
    } else if (stage === 'Pick') {
      if (reach([x, y, z + .012], .45)) {
        data.eq_active[next - 1] = 1
        holding = true
        stage = 'Lift'
      }
    } else if (stage === 'Transfer') {
      if (reach([gx, gy, hover], .68)) stage = 'Nest'
    } else if (stage === 'Nest') {
      if (reach([gx, gy, gz + .044 + .012 + .002], .40)) {
        data.eq_active[next - 1] = 0
        data.eq_active[next + 1] = 1
        holding = false
        next++
        stage = 'Lift'
      }
    } else if (stage === 'Return') {
      if (reach(home, .66)) stage = 'success'
    }
    data.ctrl.set(ik(target))
    mj.mj_step(model, data)
  }

  reset()
  return {
    step, reset, grab, release,
    dragOrigin(info) { return pos(bowls.indexOf(info.body)).slice(0, 2) },
    get phase() { return drag ? 'drag' : stage },
  }
}

export const bowlsProject = {
  id: 'bowls',
  title: 'Bowl stack',
  method: 'Suction · IK',
  description: 'A vacuum gripper nests the coral and gold bowls inside the blue one.',
  xml: 'bowls.xml',
  repeat: true,
  live: createBowls,
  camera: {
    eye: [.54, -1.85, 1.46], focus: [0, .05, .30],
    width: 1.56, height: 1.41,
  },
  lineWidth: 2.25,
  interaction: {
    draggable: ({body}) => bowls.includes(body),
    hint: 'Drag a bowl',
    goalHint: 'Move the blue bowl to relocate the stack',
  },
  style({ name, body, rgba }) {
    if (name === 'board') return {
      mat:true, round:.014, stroke:.5, ink:'#0e1114', solid:'#20262c',
    }
    if (colors[body]) {
      const part = name.split('-')[0]
      if (!surfaces[part]) return { hidden:true }
      const color = colors[body][part]
      return {
        profile: surfaces[part], ink:color, solid:color,
        region: body + (part === 'inside' ? '-inner' : ''),
      }
    }
    return {
      ink: rgba[0] > .18 ? '#202429' : '#0d1013',
      solid: rgba[0] > .18 ? '#505963' : '#cdd7e0',
    }
  },
}
