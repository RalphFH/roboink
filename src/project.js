import { juggleProject } from './juggle.js'
import { handProject } from './hand.js'
import { bridgeProject } from './bridge.js'
import { createCrossing } from './bridge_ppo.js'
import { bowlsProject } from './bowls.js'
import { balanceProject } from './balance.js'
import { catchProject } from './catch.js'
import { createPush } from './push.js'

// Replace this object to adapt the viewer. XML, recording & weights paths are relative to public/.
// For a recording-only page, set recording and omit live and interaction.
const pushProject = {
  id: 'push', method: 'Feedback + IK',
  description: 'A four-joint arm moves behind the puck and pushes it toward the mint target.',
  title: 'Puck push',
  xml: 'push.xml',
  assets: [],                 // relative to the XML, e.g. ['meshes/link.stl']
  recording: null,            // e.g. 'local/run.json'
  weights: 'push-ppo.json',   // e.g. 'local/actor.json' becomes ctx.weights
  live: createPush,
  ppo: {
    method: 'PPO · Contact control',
    detail: 'A policy trained with PPO adjusts joint targets at 25 Hz during the push. Scripted IK handles approach, lift and recovery. Switch to IK to compare.',
  },
  camera: {
    eye: [.54, -1.85, 1.28],
    focus: [0, .05, .31],
    width: 1.56, height: 1.41,
  },
  lineWidth: 2.35,             // CSS pixels
  interaction: {
    draggable: 'puck', surface: 'board',
    goals: [[-.2,-.03],[.22,.035],[-.29,-.2],[.18,-.19]],
    hint: 'Drag the puck',
    goalHint: 'Click the mat to set a goal',
  },
  style({ name, body, rgba }) {
    if (name === 'board') return {
      mat: true, round: .014, stroke: .5, ink: '#0e1114', solid: '#20262c',
    }
    if (body === 'puck') return { ink: '#ffce32', solid: '#ffce32' }
    return {
      ink: rgba[0] > .18 ? '#202429' : '#0d1013',
      solid: rgba[0] > .18 ? '#505963' : '#cdd7e0',
    }
  },
}

// For one task, export its config directly. For a gallery give every task an id.
export const project = {
  tasks: [
    { ...juggleProject, group:'Showcase', short:'Juggle' },
    handProject,
    { ...bridgeProject, weights:'bridge-ppo.json', live:createCrossing,
      defaultPPO:true, baseline:'Classic',
      ppo:{
        method:'Gait IK · PPO balance',
        detail:'The legs follow a diagonal trot. A 4 → 32 → 1 network reads the arm and pole angles and speeds at 100 Hz, then commands shoulder torque. Switch to Classic for analytic feedback.',
      } },
    { ...bowlsProject, group:'Examples', labels:{success:'Stack complete'}, short:'Stack',
      detail:'The arm steers a suction cup using inverse kinematics. Each bowl stays upright on three slide joints. Switchable MuJoCo constraints model suction and seating. A stack slides as one unit.' },
    { ...catchProject, short:'Catch',
      detail:'At 50 Hz, a 4 → 24 → 1 MLP predicts each landing coordinate from position and velocity. Inverse kinematics moves the bowl. Switch the MLP off to hold the arm still.' },
    { ...pushProject, short:'Push',
      detail:'Inverse kinematics guides the tip behind the puck. The arm updates its push direction every physics step. Switch to PPO to let a learned policy control the push.' },
    { ...balanceProject, short:'Balance', action:'Nudge', labels:{failed:'Fell'},
      detail:'A 4 → 12 → 1 MLP learned to imitate a stabilizing feedback law. It reads cart position, pole angle and both velocities at 100 Hz. Switch it off to cut motor force.' },
  ],
}
