// Supervised flight prediction. One shared network predicts the landing
// coordinate along either horizontal axis. No simulator or extra packages.
import { writeFileSync } from 'node:fs'
import { compileMLP } from '../src/policy.js'

let seed = 241116
function random() {
  seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
const uniform = (min,max) => min + (max-min)*random()
const height = .258
const mean = [0,.55,.7,0], std = [.54,.26,1.1,2.3]
const N = 24
const params = new Float64Array(6*N+1)
const grad = params.slice(), m = params.slice(), v = params.slice()
for (let i=0;i<params.length;i++) params[i] = uniform(-.38,.38)

function sample() {
  const x = uniform(-.7,.52), vx = uniform(-1,2.45)
  const z = uniform(height,1.04), vz = uniform(-3.85,3.55)
  const t = (vz + Math.sqrt(vz*vz + 2*9.81*(z-height))) / 9.81
  return {obs:[x,z,vx,vz], target:x+vx*t}
}

const batch = 64
const hidden = new Float64Array(N)
for (let step=1;step<=12000;step++) {
  grad.fill(0)
  for (let b=0;b<batch;b++) {
    const {obs,target} = sample()
    const inputs = obs.map((x,i)=>(x-mean[i])/std[i])
    let out = params[6*N]
    for(let i=0;i<N;i++) {
      let a=params[4*N+i]
      for (let k=0;k<4;k++) a+=params[4*i+k]*inputs[k]
      hidden[i] = Math.tanh(a)
      out += hidden[i]*params[5*N+i]
    }
    const err = (out-target)/batch
    grad[6*N] += err
    for(let i=0;i<N;i++) {
      const h = hidden[i], delta = err*params[5*N+i]*(1-h*h)
      grad[5*N+i] += err*h
      grad[4*N+i] += delta
      for(let k=0;k<4;k++) grad[4*i+k] += delta*inputs[k]
    }
  }
  const lr = .00025 + .0045*(1+Math.cos(Math.PI*step/12000))
  for(let j=0;j<params.length;j++) {
    m[j] = .9*m[j] + .1*grad[j]
    v[j] = .999*v[j] + .001*grad[j]*grad[j]
    params[j] -= lr * (m[j]/(1-.9**step)) / (Math.sqrt(v[j]/(1-.999**step))+1e-8)
  }
}

const row = (start,n) => Array.from(params.slice(start,start+n),x=>+x.toFixed(8))
const spec = {mean,std,layers:[
  {weight:Array.from({length:N},(_,i)=>row(4*i,4)),bias:row(4*N,N),activation:'tanh'},
  {weight:[row(5*N,N)],bias:row(6*N,1),activation:'linear'},
]}
const predict = compileMLP(spec)
let total = 0
for (let i=0;i<5000;i++) {
  const {obs,target} = sample()
  total += Math.abs(predict(obs)[0]-target)
}
console.log('5,000 held-out states, mean absolute position error (mm)',(total/5).toFixed(2))
writeFileSync(new URL('../public/catch.json',import.meta.url),JSON.stringify(spec)+'\n')
