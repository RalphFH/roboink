// Timing sweep with the shipped WASM build. No reset or retry during a shot.
import init from '@mujoco/mujoco'
import { readFileSync } from 'node:fs'
import { loadSceneModel } from '../src/rollout.js'
import { ridge, stride, strike } from '../src/walk.js'
const mj=await init()
for(const [p,start,end] of [[stride,.65,2.55],[ridge,.7,2.6],[strike,.24,1]]){
  const xml=new URL('../public/'+p.xml,import.meta.url)
  const model=await loadSceneModel(mj,readFileSync(xml,'utf8'),Object.fromEntries(
    p.assets.map(a=>[a,readFileSync(new URL(a,xml))])))
  const data=new mj.MjData(model)
  const weights=JSON.parse(readFileSync(new URL('../public/'+p.weights,import.meta.url)))
  const live=p.live({mj,model,data,weights})
  function run(at) {
    live.reset()
    let applied=false
    while(data.time<10.1 && !['success','failed'].includes(live.phase)) {
      if(!applied && data.time>=at-1e-8) {live.perturb();applied=true}
      live.step()
    }
    if (!data.qpos.every(Number.isFinite) || (Number.isFinite(at)&&!applied)) throw Error('Invalid trial')
    return {passed:live.phase==='success',seconds:data.time,tilt:live.peak}
  }
  const nominal=run(Infinity),preset=run(p.interveneAt)
  const trials=Array.from({length:20},(_,i)=>run(start+i*(end-start)/19))
  const peak=Math.max(...trials.map(t=>t.tilt))
  console.log(p.id,'nominal',nominal.passed,'preset',preset.passed,'sweep',start,end,
    trials.filter(t=>t.passed).length+'/20','max tilt',peak.toFixed(1))
  data.delete()
  model.delete()
}
