import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import initMuJoCo from '@mujoco/mujoco'
import { bridgeProject } from '../src/bridge.js'
import { createArmPolicy } from '../src/bridge_ppo.js'
import { loadModel } from '../src/rollout.js'

const mj = await initMuJoCo()
const asset = name => readFileSync(new URL('../public/'+name,import.meta.url),'utf8')
const {values} = parseArgs({options:{ weights:{type:'string'} }})
const weights = JSON.parse(values.weights ? readFileSync(values.weights,'utf8') : asset('bridge-ppo.json'))
const model = loadModel(mj,asset(bridgeProject.xml))
const data = new mj.MjData(model)
function run(armPolicy,offset) {
  const trial = bridgeProject.live({mj,model,data,armPolicy})
  let peak=0, sum=0, direction=1, crossings=0, steps=0
  const q = data.qpos
  for (let k=0; k<10000;k++) {
    if (k%2000===offset) trial.perturb()
    trial.step()
    steps++
    const lean = Math.abs(q[3]+q[12]+q[13])*180/Math.PI
    peak=Math.max(peak,lean)
    sum+=lean*lean
    if (trial.phase==='failed') break
    if (direction * (Math.cos(q[0])*q[1]-Math.sin(q[0])*(q[2]-.36))>.92) {
      crossings++
      direction*=-1
    }
  }
  return {peak, sum, steps, crossings, success:trial.phase!=='failed' && crossings>=2}
}
console.log('Bridge ·',weights.steps,'training steps · 20 s per trial · 5 deck impulses')
for (const [name,controller] of [[weights.steps ? 'PPO' : 'Initial',createArmPolicy(weights)],['Feedback',undefined],['Zero torque',()=>0]]) {
  const trials = Array.from({length:10},(_,i)=>run(controller,i*200+199))
  const total = key => trials.reduce((sum,t)=>sum+Number(t[key]),0)
  console.log(name, total('success')+'/10 passed,',total('crossings'),'crossings,',
    'peak tilt', Math.max(...trials.map(t=>t.peak)).toFixed(2)+'°,',
    'RMS tilt', Math.sqrt(total('sum')/total('steps')).toFixed(2)+'°')
}
data.delete()
model.delete()
