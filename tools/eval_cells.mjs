// Paired, deterministic timing sweep in the browser's exact MuJoCo build.
// Each row uses one model, one disturbance and identical times for every controller.
import init from '@mujoco/mujoco'
import { loadSceneModel } from '../src/rollout.js'
import { readFileSync } from 'node:fs'
import { galleryItems, projects } from '../src/catalog.js'

const mj=await init()
const read=path=>readFileSync(new URL('../public/'+path,import.meta.url),'utf8')
const times={crane:[.6,2.5],coffee:[1.95,2.90],lab:[1.65,3.17]}
const n=20
for (const p of galleryItems(projects).filter(p=>times[p.id])) {
  const [lo,hi]=times[p.id]
  const xml=new URL('../public/'+p.xml,import.meta.url)
  const model=await loadSceneModel(mj,read(p.xml),Object.fromEntries(
    (p.assets??[]).map(name=>[name,readFileSync(new URL(name,xml))])))
  const data=new mj.MjData(model)
  const weights=JSON.parse(read(p.weights))
  console.log(p.title+' · trigger '+lo+'–'+hi+' s · check at t=6 s')
  const policies=[['MLP',true],[p.baseline,false]]
  if (p.id==='lab') policies.push(['Closed target',false,0])
  for(const [name,enabled,fixedGrip] of policies) {
    const live=p.live({mj,model,data,weights,fixedGrip})
    live.setNetwork(enabled)
    function trial(time) {
      live.reset()
      let peak=0,sum=0,count=0
      const trigger=Math.round(500*time)
      for(let i=0;i<3000;i++) {
        if(i===trigger) live.perturb()
        live.step()
        if(i>=trigger) peak=Math.max(peak,live.error)
        if(p.id==='lab' && i>=685 && i<2075) {sum+=live.opening;count++}
      }
      if (!data.qpos.every(Number.isFinite) || Math.abs(data.time-6)>.00001) throw Error('Invalid run')
      return {pass:live.phase==='success',peak,final:live.error,avg:count?sum/count:0}
    }
    const nominal=trial(Infinity)
    const preset=trial(p.interveneAt)
    const rows=Array.from({length:n},(_,i)=>trial(lo+(hi-lo)*i/(n-1)))
    const avg=key=>rows.reduce((v,row)=>v+row[key],0)/n
    console.log(' ',name,'| nominal',nominal.pass,'| preset',preset.pass,'| sweep',rows.filter(r=>r.pass).length+'/'+n,
      '| mean peak',avg('peak').toFixed(2),p.traceUnit,
      p.id==='coffee'?'| mean final offset '+avg('final').toFixed(2)+' mm':p.id==='lab'?'| mean jaw target '+avg('avg').toFixed(3)+' mm':'')
  }
  data.delete()
  model.delete()
}
