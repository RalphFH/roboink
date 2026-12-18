import { compileMLP } from './policy.js'
import { bridgeProject, feedback } from './bridge.js'

export function createArmPolicy(weights) {
  if (weights?.task !== 'roboink/boom-balance-v1' || weights.stride !== 5 ||
      weights.torque !== 10 || weights.layers?.at(-1)?.weight?.length !== 1)
    throw new Error('Expected a bridge arm policy')
  const predict = compileMLP(weights)
  let torque
  return ({data, tick}) => {
    if (tick % weights.stride === 0) {
      const {qpos:q, qvel:v} = data
      const arm = q[3] + q[12], rate = v[3] + v[12]
      const [action] = predict([arm, arm + q[13], rate, rate + v[13]])
      torque = weights.torque * Math.tanh(action)
    }
    return torque
  }
}

export function createCrossing(ctx) {
  const opt = ctx.model.opt
  const dt = opt.timestep
  opt.delete()
  if (dt !== .002 || ctx.model.nq !== 14 || ctx.model.nu !== 9)
    throw new Error('Expected the bridge model at 500 Hz')
  const learned = createArmPolicy(ctx.weights)
  let network = ctx.usePPO ?? true
  const trial = bridgeProject.live({
    ...ctx, armPolicy: state => network ? learned(state) : feedback(state.data),
  })
  Object.defineProperty(trial, 'network', {get:() => network})
  trial.setNetwork = value => { network = value; trial.reset() }
  return trial
}
