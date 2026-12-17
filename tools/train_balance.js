// Run from the project root: node tools/train_balance.js
// Reproduce the small supervised policy in public/balance.json using Node alone.
// No checkpoints, simulator rollouts, or network requests are needed. The
// teacher is a linear pole-placement controller, evaluated on synthetic states.
import { writeFileSync } from 'node:fs'
import { compileMLP } from '../src/policy.js'

// x = cart translation, a = angle from upright, u = horizontal motor force.
// Linearization at upright: 1.2*x'' + .1*a'' = u, .055*a'' + .1*x'' = .981*a.
// Choose two damped pole pairs, then match the characteristic polynomial.
const alpha = .1/.055, g = 9.81*alpha, mass = 1.2-.1*alpha
const p = 6.2, q = 14.44, r = 17, s = 100 // (D² + p D + q)(D² + r D + s)
const kx = q*s/g, kv = (p*s+r*q)/g
const gain = [
  mass*kx, mass*(q+s+p*r+g+kx)/alpha + .1*g,
  mass*kv, mass*(p+r+kv)/alpha,
]
const std = [.45, .30, 1.2, 1.7]
const clamp = x => Math.max(-1,Math.min(1,x))
let seed = 7191
function sample() {
  seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
  return seed/2147483648 - 1
}

// A bias-free, odd network guarantees the same response in both directions.
// Train all weights with Adam on the teacher's bounded action divided by 55 N.
const width = 12, n = width*5
const w = Float64Array.from({length:n}, () => .40*sample())
const m = new Float64Array(n), v = new Float64Array(n)
const grad = new Float64Array(n), h = new Float64Array(width)
const batch = 64
for (let t = 1; t <= 4000; t++) {
  grad.fill(0)
  for (let i = 0; i < batch; i++) {
    const scale = i % 2 ? 1 : .22
    const x = std.map(() => sample()*scale)
    const label = clamp(gain.reduce((u,k,j) => u + k*std[j]*x[j], 0)/55)
    let prediction = 0
    for (let j = 0; j < width; ++j) {
      let z = 0
      for (let k = 0; k < 4; ++k) z += x[k]*w[5*j+k]
      h[j] = Math.tanh(z)
      prediction += h[j]*w[5*j+4]
    }
    // Quadratic loss inside the actuator limits, extended by its tangent
    // outside them. A correctly saturated action already has zero gradient.
    const delta = (clamp(prediction)-label)/batch
    for (let j = 0; j < width; ++j) {
      grad[5*j+4] += delta*h[j]
      const back = delta*w[5*j+4]*(1-h[j]*h[j])
      for (let k = 0; k < 4; ++k) grad[5*j+k] += back*x[k]
    }
  }
  const lr = .012/(1+t/1400) * Math.sqrt(1-.999**t)/(1-.9**t)
  for (let i = 0; i < n; ++i) {
    m[i] = .9*m[i]+.1*grad[i]
    v[i] = .999*v[i]+.001*grad[i]**2
    w[i] -= lr*m[i]/(Math.sqrt(v[i])+1e-8)
  }
}
const hidden = Array.from({length:width}, (_,j) => Array.from(w.slice(5*j,5*j+4)))
const output = hidden.map((_,j) => w[5*j+4])
const spec = {std, layers:[
  { weight:hidden, bias:Array(width).fill(0), activation:'tanh' },
  { weight:[output], bias:[0], activation:'linear' },
]}
const predict = compileMLP(spec)
let sum = 0
for (let i = 0; i < 4096; i++) {
  const state = std.map(s => s*sample())
  const teacher = clamp(gain.reduce((u,k,j) => u+k*state[j], 0)/55)
  sum += Math.abs(clamp(predict(state)[0])-teacher)
}
console.log('Mean absolute action error over 4096 fresh uniform states (N):', 55*sum/4096)
writeFileSync(new URL('../public/balance.json', import.meta.url),JSON.stringify(spec,null,2)+'\n')
