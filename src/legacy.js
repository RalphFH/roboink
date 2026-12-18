import { juggleProject } from './juggle.js'
import { handProject } from './hand.js'
import { bridgeProject } from './bridge.js'
import { createCrossing } from './bridge_ppo.js'
import { bowlsProject } from './bowls.js'
import { balanceProject } from './balance.js'
import { catchProject } from './catch.js'
import { bridgeTrial, pushTrial, cascadeTrial, balanceTrial, handTrial, throwTrial, stackTrial } from './trials.js'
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
    { ...pushProject, short:'Push',defaultPPO:true,
      cover:'previews/push.webp',coverTime:1.22,configuration:'Single arm',
      methods:['PPO','IK'], pin:2, trial:pushTrial,
      prompt:'Shift the goal mid-push or drag the puck off course.',
      policyInfo:{method:'PPO',hz:25,inputs:['Goal tangent','Goal radial','Tip tangent','Tip radial','Speed tangent','Speed radial','Goal distance','Reach'],
        output:'Requested pan / half-angle · mrad',action:y=>[21*Math.tanh(y[0]),-15*Math.tanh(y[1])],script:'rl/train.py',
        about:'During contact the network sets two joint increments. IK handles approach and recovery.'},
      detail:'Inverse kinematics guides the tip behind the puck. The arm updates its push direction every physics step. Switch to PPO to let a learned policy control the push.' },
    { ...catchProject, configuration:'Single arm', short:'Catch', trial:throwTrial,
      cover:'previews/catch.webp',coverTime:.85,methods:['Supervised MLP','IK'],
      prompt:'Drag the ball mid-flight and release it above the table.',
      policyInfo:{method:'Supervised MLP',hz:50,inputs:['Y position','Height','Y speed','Vertical speed'],
        output:'Landing Y · m',action:y=>y[0],script:'train_catch.js',seed:241116,
        about:'The same network runs twice per update, once per axis. The latest call shows Y. IK moves the catcher.'},
      detail:'At 50 Hz, a 4 → 24 → 1 MLP predicts each landing coordinate from position and velocity. Inverse kinematics moves the bowl. Switch the MLP off to hold the arm still.' },
    { ...bowlsProject, labels:{success:'Stack complete'}, short:'Stack',
      cover:'previews/bowls.webp',coverTime:1.5,configuration:'Single arm',
      methods:['IK'], trial:stackTrial,
      prompt:'Move the blue bowl while the suction cup is in transit.',
      detail:'The arm steers a suction cup using inverse kinematics. Each bowl stays upright on three slide joints. Switchable MuJoCo constraints model suction and seating. A stack slides as one unit.' },
    { ...juggleProject, short:'Juggle', cover:'previews/juggle.webp', coverTime:.83,
      configuration:'Dual arm', methods:['Flight prediction','IK'], pin:3, trial:cascadeTrial,
      prompt:'Deflect the highest ball and count the next passes.' },
    { ...handProject, configuration:'Dexterous hand', trial:handTrial,
      cover:'previews/hand.webp', motion:'previews/turn.webp',
      methods:['Trajectory optimization','Pose feedback'],
      prompt:'Nudge the cube mid-turn. Can three fingers secure the new face?',
      evidence:'36/40 secured · ±2 mm starts · 0.19 N push',
      notices:['licenses/shadow.txt'] },
    { ...bridgeProject, weights:'bridge-ppo.json', live:createCrossing,
      cover:'previews/bridge.webp', coverTime:2.1,
      configuration:'Quadruped', methods:['PPO','IK'], pin:1, trial:bridgeTrial,
      motion:'previews/crossing.webp',
      prompt:'Rock the bridge, then pull the orange tip. Watch how fast the shoulder brings the pole back upright.',
      policyInfo:{method:'PPO',hz:100,inputs:['Arm angle','Pole angle','Arm rate','Pole rate'],
        output:'Shoulder torque · N·m', action:y=>10*Math.tanh(y[0]),script:'rl/train.py',
        about:'World angles in radians and rates in rad/s. The policy controls the shoulder. The legs use IK.'},
      defaultPPO:true, baseline:'Classic',
      ppo:{
        method:'Gait IK · PPO balance',
        detail:'The legs follow a diagonal trot. A 4 → 32 → 1 network reads the arm and pole angles and speeds at 100 Hz, then commands shoulder torque. Switch to Classic for analytic feedback.',
      } },
    { ...balanceProject, short:'Balance',
      cover:'previews/balance.webp',coverTime:.13,configuration:'Cart–pole',
      methods:['Supervised MLP'], trial:balanceTrial,
      prompt:'Pull the pole and see how quickly the cart steadies it.',
      policyInfo:{method:'Imitation MLP',hz:100,inputs:['Cart position','Pole angle','Cart speed','Pole rate'],
        output:'Requested force · N',action:y=>55*Math.max(-1,Math.min(1,y[0])),script:'train_balance.js',seed:7191,
        about:'A small network imitates a stabilizing controller. Turning it off cuts motor force.'},
      action:'Nudge', labels:{failed:'Fell'},
      detail:'A 4 → 12 → 1 MLP learned to imitate a stabilizing feedback law. It reads cart position, pole angle and both velocities at 100 Hz. Switch it off to cut motor force.' },
  ],
}
