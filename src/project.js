import { createPush } from './push.js'

// Replace this object to adapt the viewer. XML, recording & weights paths are relative to public/.
// For a recording-only page, set recording and omit live and interaction.
export const project = {
  title: 'Puck push',
  xml: 'push.xml',
  assets: [],                 // relative to the XML, e.g. ['meshes/link.stl']
  recording: null,            // e.g. 'local/run.json'
  weights: null,              // e.g. 'local/actor.json' becomes ctx.weights
  live: createPush,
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
