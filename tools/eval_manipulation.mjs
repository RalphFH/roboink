// Deterministic endurance checks in the gallery's WASM runtime. No auto-reset.
import { readFileSync } from 'node:fs'
import initMuJoCo from '@mujoco/mujoco'
import { handProject } from '../src/hand.js'
import { juggleProject } from '../src/juggle.js'
import { loadModel } from '../src/rollout.js'

const mj = await initMuJoCo()
function run(project, evaluate) {
  const xml = readFileSync(new URL('../public/'+project.xml, import.meta.url),'utf8')
  const model = loadModel(mj,xml)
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
  const offsets = [.028,-.042,.063,-.065,.051,-.045]
  for (const mode of ['Auto','Drag']) {
    live.reset()
    let peak = 0, aligned = 0
    for (let cycle=0; cycle<30; cycle++) {
      const [x,,z] = live.dragOrigin()
      const dx = offsets[cycle%offsets.length]
      if (mode==='Auto' && cycle>0) live.perturb()
      if (mode==='Drag') live.grab(x,z)
      for (let tick=0; tick<4000; tick++) {
        if (mode==='Drag') {
          if (tick<1600 && tick%20===0) live.grab(x+dx*Math.min(tick/800,1),z)
          if (tick===1600) live.release()
        }
        live.step()
      }
      // Distance between the target rotation and measured quaternion, in degrees.
      const [w,,y] = data.qpos.slice(23)
      const dot = Math.abs(w*Math.cos(live.target/2)+y*Math.sin(live.target/2))
      const error = 360/Math.PI*Math.acos(Math.min(1,dot))
      peak = Math.max(peak,error)
      if (live.phase==='success' && error<.5) aligned++
    }
    console.log('Hand ·',mode,aligned+'/30 aligned · peak settled error',peak.toFixed(4)+'°')
    if (aligned!==30) process.exitCode = 1
  }
})
