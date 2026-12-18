import { coffee } from './cells/coffee.js'
import { lab } from './cells/lab.js'
import { crane } from './cells/crane.js'
import { handProject } from './hand.js'
import { handTrial } from './trials.js'
import { ridge, stride, strike } from './walk.js'

const hand={
  ...handProject,title:'Quarter turn',configuration:'Dexterous hand',robot:'Shadow Hand',pin:4,
  trial:handTrial,cover:'previews/hand.webp',motion:'previews/turn.webp',
  methods:['Pose feedback','Trajectory optimization'],notices:['licenses/shadow.txt'],
  prompt:'Nudge the cube as it rolls. Watch the thumb and two fingertips close around the new face.',
}

// This order groups navigation. The pin field ranks the gallery independently.
export const project = { tasks:[coffee,lab,strike,ridge,hand,stride,crane] }
