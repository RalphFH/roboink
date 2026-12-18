import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import initMuJoCo from '@mujoco/mujoco'
import { project as legacy } from '../src/legacy.js'
import { createTrial, balanceTrial } from '../src/trials.js'
import { loadModel } from '../src/rollout.js'

const mj=await initMuJoCo()
function fixture(t,id) {
  const p=legacy.tasks.find(task=>task.id===id)
  const file=new URL('../public/'+p.xml,import.meta.url)
  const assets=Object.fromEntries((p.assets??[]).map(name=>[name,readFileSync(new URL(name,file))]))
  const model=loadModel(mj,readFileSync(file,'utf8'),assets)
  const data=new mj.MjData(model)
  t.after(()=>{data.delete();model.delete()})
  const weights=p.weights && JSON.parse(readFileSync(new URL('../public/'+p.weights,import.meta.url)))
  const live=p.live({mj,model,data,weights,usePPO:p.defaultPPO})
  const trial=createTrial(p,{live,data})
  function advance(seconds) {
    const end=data.time+seconds
    while (data.time<end-1e-8) trial.step()
  }
  return {trial,data,live,advance}
}

test('recovery timer excludes the pull, resets on excursions, and never declares a fall recovered',()=>{
  const data={time:0,qpos:[0,.1]}
  const live={phase:'drag',disturbed:true}
  const trial=balanceTrial.create({live,data})
  const sample=t=>{data.time=t;trial.sample()}
  trial.edit()
  sample(1.2)
  assert.equal(trial.trace.length,0)
  live.disturbed=false
  live.phase='Recovering'
  data.qpos[1]=.02
  sample(1.3)
  data.qpos[1]=-.11
  sample(1.59)
  data.qpos[1]=.02
  sample(1.60)
  sample(1.85)
  assert.match(trial.read(),/Recovering/)
  sample(1.9)
  assert.match(trial.read(),/Steady in 0.60 s · Peak 6.3°/)
  live.phase='failed'
  assert.match(trial.read(),/^Fell/)
})

for (const id of ['bridge','balance']) {
  test(id+' inline impulse yields measured tilt and a fresh two-second trace',t=>{
    const {trial,data,live,advance}=fixture(t,id)
    assert.equal(live.network,true)
    trial.trigger()
    trial.step()
    assert.ok(data.qfrc_applied.some(x=>x!==0))
    advance(2.3)
    assert.match(trial.read(),/Steady in/)
    assert.equal(trial.trace.length,201)
    assert.ok(Math.max(...trial.trace.map(Math.abs))>3)
    trial.trigger()
    assert.equal(trial.trace.length,0)
    assert.match(trial.read(),/Disturbed/)
  })
}
test('mid-push retargeting keeps state and measures goal error from the live puck',t=>{
  const {trial,live,data,advance}=fixture(t,'push')
  trial.trigger()
  advance(3.7)
  assert.match(trial.read(),/On target/)
  const before=[...data.qpos],goal=live.goal
  trial.trigger()
  assert.deepEqual([...data.qpos],before)
  assert.notDeepEqual(live.goal,goal)
  assert.match(trial.read(),/Aligning/)
  advance(4)
  assert.match(trial.read(),/On target/)
})
test('an extra nudge counts only future passes',t=>{
  const {trial,advance}=fixture(t,'juggle')
  trial.trigger()
  advance(2)
  assert.match(trial.read(),/^[1-9]\d* passes/)
  trial.trigger()
  assert.equal(trial.read(),'0 passes since nudge')
})
for (const [id,seconds,result] of [['hand',2,'Secured'],['catch',2,'Caught'],['bowls',10,'Stack complete']]) {
  test(id+' inline action can be repeated',t=>{
    const {trial,advance}=fixture(t,id)
    for(let run=0;run<2;run++) {
      trial.trigger()
      advance(seconds)
      assert.ok(trial.read().includes(result),trial.read())
    }
  })
}
