import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import init from '@mujoco/mujoco'
import { loadSceneModel } from '../src/rollout.js'
import { compileMLP, observeMLP } from '../src/policy.js'
import { createTrial } from '../src/trials.js'
import { ridge,strike,stride } from '../src/walk.js'
import { projects } from '../src/catalog.js'
const mj=await init()
const load=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'))
for(const name of ['go1','g1']){
  test(name+' actor matches upstream ONNX Runtime outputs',()=>{
    const predict=compileMLP(load('public/walk/'+name+'.json'))
    const {x,y}=load('tools/vendor/playground/'+name+'.test.json')
    for(let i=0;i<x.length;i++) {
      const result=predict(x[i])
      assert.equal(result.length,y[i].length)
      result.forEach((a,j)=>assert.ok(Math.abs(a-y[i][j])<2e-5))
    }
  })
}

for(const p of [ridge,strike,stride]){
  test(p.id+' runs live at 50 Hz, responds to a physical pull and completes the preset',async t=>{
    const xml=new URL('../public/'+p.xml,import.meta.url)
    const model=await loadSceneModel(mj,readFileSync(xml,'utf8'),
      Object.fromEntries(p.assets.map(a=>[a,readFileSync(new URL(a,xml))])))
    const data=new mj.MjData(model)
    const weights=load('public/'+p.weights)
    const ctx={mj,model,data,weights}
    const live=p.live(ctx)
    t.after(()=>{observeMLP(weights,null);data.delete();model.delete()})
    const hz=p===stride?500:250
    assert.equal(model.nu,p===stride?29:12)
    assert.equal(model.jnt_type[0],mj.mjtJoint.mjJNT_FREE.value)
    const startX=data.qpos[0]
    let calls=0
    observeMLP(weights,(x,y)=>{
      calls++
      assert.equal(x.length,p.policyInfo.inputs.length)
      assert.ok(y.length===model.nu && y.every(v=>Math.abs(v)<=1))
    })
    for(let i=0;i<hz;i++)live.step()
    assert.equal(calls,50)
    assert.ok(data.qpos[0]-startX>.4)
    const q=data.qpos.slice()
    const [a,b]=live.dragOrigin()
    live.grab(a,b+.28)
    assert.deepEqual(data.qpos,q)
    live.step()
    assert.ok(data.xfrc_applied.some(f=>Math.abs(f)>1))
    live.release()
    live.step()
    assert.ok(data.xfrc_applied.every(v=>v===0))
    if(p!==strike){
      live.setGoal(1.35,.45)
      for(let i=0;i<12;i++)live.step()
      assert.ok(live.command[1]>.1)
    }
    live.reset()
    const trial=createTrial(p,{...ctx,live})
    trial.trigger()
    assert.ok(Math.abs(data.time-p.interveneAt)<1e-6)
    trial.step()
    assert.ok(data.xfrc_applied.some(f=>Math.abs(f)>.5))
    let touched=false
    for(let i=0;i<hz*7 && !['success','failed'].includes(live.phase);i++){
      trial.step()
      if(p===strike && !touched) {
        const contacts=data.contact
        for(let j=0;j<data.ncon;j++){
          const c=contacts.get(j)
          const a=model.geom_bodyid[c.geom1],b=model.geom_bodyid[c.geom2]
          if(a*b!==0 && (a===model.nbody-1||b===model.nbody-1))touched=true
          c.delete()
        }
        contacts.delete()
      }
    }
    assert.equal(live.phase,'success')
    if(p===strike) assert.ok(touched && data.qpos[19]>1.51)
    else assert.ok(Math.hypot(data.qpos[0]-1.54,data.qpos[1])<.24)
    trial.trigger()
    assert.ok(Math.abs(data.time-p.interveneAt)<1e-6)
  })
}
test('metallic shading is separate from dark Ink fills and a link shares one region',()=>{
  for(const p of projects.filter(p=>p.id==='coffee'||p.id==='lab')){
    const arm={name:'',body:'R_upper_arm_link',group:2,rgba:[.9,.9,.9,1]}
    const a=p.style({...arm,index:1}),b=p.style({...arm,index:2})
    assert.equal(a.region,b.region)
    assert.equal(a.ink,'#090a0b')
    assert.deepEqual(a.solid,[.9,.9,.9])
    assert.equal(a.stroke,1)
  }
})
