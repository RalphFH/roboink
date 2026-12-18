// Run the same target sequence through all three controllers in the web runtime.
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import loadMujoco from '@mujoco/mujoco'
import { createPush } from '../src/push.js'

const { values } = parseArgs({ options: {
  weights: { type: 'string' },
  seed: { type: 'string', default: '42' },
  trials: { type: 'string', default: '32' },
  details: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} })
if (values.help) {
  console.log('node tools/eval_push.mjs [--weights public/push-ppo.json] [--seed 42] [--trials 32] [--details]')
  process.exit(0)
}
const seed = Number(values.seed), trials = Number(values.trials)
if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error('Expected a uint32 seed')
if (!Number.isSafeInteger(trials) || trials < 1) throw Error('Expected a positive trial count')

const asset = name => new URL('../public/' + name, import.meta.url)
const actor = JSON.parse(readFileSync(values.weights ?? asset('push-ppo.json'), 'utf8'))
const zero = structuredClone(actor)
const output = zero.layers.at(-1)
output.weight.forEach(row => row.fill(0))
output.bias.fill(0)

const mj = await loadMujoco()
const model = mj.MjModel.from_xml_string(readFileSync(asset('push.xml'), 'utf8'))
const data = new mj.MjData(model)
const timeoutSeconds = 8
const opt = model.opt
const steps = Math.round(timeoutSeconds / opt.timestep)
opt.delete()

function targets([x0, y0]) {
  let state = seed
  const rand = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  const goals = []
  while (goals.length < trials) {
    const x = -.40 + .70 * rand(), y = -.235 + .285 * rand()
    if (Math.hypot(x - x0, y - y0) >= .09) goals.push([x, y])
  }
  return goals
}

function evaluate(sim, goals, name) {
  let successes = 0, totalTime = 0, totalError = 0
  const results = values.details ? [] : undefined
  for (const [x, y] of goals) {
    sim.reset()
    sim.setGoal(x, y)
    if (name !== 'ik' && !sim.network) throw Error('PPO was not activated')
    for (let i = 0; i < steps && sim.phase !== 'success'; i++) sim.step()
    const [px, py] = sim.puck
    const errorMm = 1000 * Math.hypot(px - x, py - y)
    if (!Number.isFinite(errorMm)) throw Error('Nonfinite puck position')
    const success = sim.phase === 'success'
    totalError += errorMm
    if (success) {
      successes++
      totalTime += data.time
    }
    results?.push({ target: [x, y], errorMm, successSeconds: success ? data.time : null })
  }
  return {
    successes, successRate: successes / trials,
    meanFinalErrorMm: totalError / trials,
    meanSuccessSeconds: successes ? totalTime / successes : null,
    results,
  }
}

try {
  const ctx = { mj, model, data }
  const baseline = createPush(ctx)
  const start = baseline.puck.slice(0, 2)
  const goals = targets(start)
  const ik = evaluate(baseline, goals, 'ik')
  const ppo = evaluate(createPush({ ...ctx, weights: actor, usePPO: true }), goals, 'ppo')
  const ablation = evaluate(createPush({ ...ctx, weights: zero, usePPO: true }), goals, 'zero')
  console.log(JSON.stringify({ seed, trials, timeoutSeconds, start, ik, ppo, zero: ablation }, null, 2))
} finally {
  data.delete()
  model.delete()
}
