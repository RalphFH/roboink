// Deterministic endurance checks in the gallery's WASM runtime. No auto-reset.
import { readFileSync } from 'node:fs'
import initMuJoCo from '@mujoco/mujoco'
import { handProject, cubePose } from '../src/hand.js'
import { juggleProject } from '../src/juggle.js'
import { loadModel } from '../src/rollout.js'

const mj = await initMuJoCo()
function run(project, evaluate) {
  const xml = readFileSync(new URL('../public/'+project.xml, import.meta.url),'utf8')
  const source = new URL('../public/'+project.xml, import.meta.url)
  const assets = (project.assets??[]).map(key=>[key,readFileSync(new URL(key,source))])
  const model = loadModel(mj,xml,Object.fromEntries(assets))
  const data = new mj.MjData(model)
  try {
    evaluate(project.live({mj,model,data}),data)
  } finally {
    data.delete()
    model.delete()
  }
}

run(juggleProject,(live,data)=>{
  let impulses = 0, closest = Infinity
  for (let tick=0; tick<240*2000; tick++) {
    if (tick%1034===0) { live.perturb(); impulses++ }
    live.step()
    if (live.phase==='failed') throw new Error('Lost a ball at '+data.time+' s')
    const q = data.qpos
    for (const [a,b] of [[6,13],[13,20],[20,6]]) {
      closest = Math.min(closest,Math.hypot(q[a]-q[b],q[a+1]-q[b+1],q[a+2]-q[b+2]))
    }
  }
  console.log('Cascade · 240 s ·',impulses,'nudges ·',live.phase,'· min center distance',
    (100*closest).toFixed(1),'cm')
})

run(handProject,(live,data)=>{
  // Test independent horizontal starts. Pair opposite lateral forces at
  // the same instant for a fair comparison. No pose edits after tick 0.
  function trials(seed,mm,directions) {
    let passed=0, peak=0
    const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
    for(let i=0;i<20;i++) {
      const dx=mm*.002*(random()-.5), dy=mm*.002*(random()-.5)
      const pulse=Math.floor(random()*700)
      for(const direction of directions) {
        live.reset()
        data.qpos[24]+=dx
        data.qpos[25]+=dy
        for(let tick=0;tick<940;tick++){
          if(tick===pulse) live.perturb(direction)
          live.step()
        }
        const error=cubePose(data.qpos).error*180/Math.PI
        peak=Math.max(peak,error)
        if (live.phase==='success' && live.grip===7 && error<8) passed++
      }
    }
    console.log('Shadow Hand · ±'+mm+' mm ·',directions.length===1?'one direction':'paired directions',
      '·',passed+'/'+(20*directions.length),'secured · max final error',peak.toFixed(2)+'°')
    return passed
  }
  // Fixed regression set. The separate sweep reports failures as well.
  if(trials(71653,2,[-1])!==20) process.exitCode=1
  if(process.argv.includes('--sweep')) {
    for (const mm of [2,5,10]) trials(3814335,mm,[-1,1])
  }
})
