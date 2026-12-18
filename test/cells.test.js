import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import init from '@mujoco/mujoco'
import { loadSceneModel } from '../src/rollout.js'
import { insert } from '../src/cells/insert.js'
import { carry } from '../src/cells/carry.js'
import { projects, resolveProject } from '../src/catalog.js'
import { observeMLP } from '../src/policy.js'
import { createTrial } from '../src/trials.js'

const mj=await init()
const read=path=>readFileSync(new URL('../public/'+path,import.meta.url),'utf8')
async function scene(t,p,extra={}) {
  const xml=new URL('../public/'+p.xml,import.meta.url)
  const model=await loadSceneModel(mj,read(p.xml),Object.fromEntries(
    (p.assets??[]).map(name=>[name,readFileSync(new URL(name,xml))])))
  const data=new mj.MjData(model)
  const weights=JSON.parse(read(p.weights))
  const ctx={mj,model,data,weights,...extra}
  const live=p.live(ctx)
  const trial=createTrial(p,{...ctx,live})
  t.after(()=>{observeMLP(weights,null); data.delete(); model.delete()})
  function advance(time,check) {
    for(let i=0;i<Math.round(time*500);i++) {
      live.step()
      check?.()
    }
    assert.ok(data.qpos.every(Number.isFinite))
  }
  return {model,data,live,trial,advance,weights}
}

for (const p of [...projects.filter(p=>p.xml.startsWith('cells/')),insert,carry]) {
  test(p.id+' uses live inference at the declared rate and switches in place',async t=>{
    const {data,weights,live,advance}=await scene(t,p)
    let calls=0
    observeMLP(weights,(obs,out)=>{
      calls++
      assert.equal(obs.length,p.policyInfo.inputs.length)
      assert.ok([...obs,...out].every(Number.isFinite))
    })
    advance(1)
    assert.equal(calls,p.policyInfo.hz)
    const before=Array.from([...data.qpos,...data.qvel,data.time])
    live.setNetwork(false)
    assert.deepEqual([...data.qpos,...data.qvel,data.time],before)
    advance(.1)
    assert.equal(calls,p.policyInfo.hz)
    live.setNetwork(true)
    advance(.1)
    assert.equal(calls,p.policyInfo.hz+p.policyInfo.hz/10)
  })

  test(p.id+' completes nominally with both controllers and recovers from the inline intervention with its MLP',async t=>{
    const {data,live,trial,advance}=await scene(t,p)
    for (const enabled of [true,false]) {
      live.setNetwork(enabled)
      live.reset()
      advance(6)
      assert.equal(live.phase,'success')
      live.reset()
      // A new first-press trial must use the preset start time.
      const run=enabled?trial:createTrial(p,{data,live})
      run.trigger()
      assert.ok(Math.abs(data.time-p.interveneAt)<1e-6)
      advance(6-p.interveneAt)
      assert.equal(live.phase==='success',enabled)
      assert.ok(Number.isFinite(live.error))
    }
  })
}

test('hanging crate has passive swing, a releasable external pull and movable target',async t=>{
  const {model,data,live,advance}=await scene(t,resolveProject('crane'))
  assert.equal(model.nv,4)
  assert.equal(model.nu,2)
  advance(1)
  const q=Array.from(data.qpos)
  live.grab(-.6,.4)
  assert.deepEqual(Array.from(data.qpos),q)
  advance(.15)
  assert.ok(data.xfrc_applied.some(v=>Math.abs(v)>20))
  live.release()
  advance(.002)
  assert.ok(data.xfrc_applied.every(v=>v===0))
  live.setGoal(-.62,.13)
  advance(5)
  assert.equal(live.phase,'success')
  const [x,y]=live.dragOrigin()
  assert.ok(Math.hypot(x+.62,y-.13)<.04)
})

test('moving an occupied socket makes contact and requires actual withdrawal and travel',async t=>{
  const {live,data,advance}=await scene(t,insert)
  advance(2.6)
  assert.equal(live.phase,'success')
  for(const [x,y] of [[-.183,-.029],[-.052,-.145]]) {
    const before=Array.from(data.qpos)
    live.grab(x,y)
    assert.deepEqual(Array.from(data.qpos),before)
    advance(.06)
    assert.ok(data.ncon>0 && live.peak>5)
    live.release()
    let cleared=false
    advance(4,()=>{cleared ||= data.site_xpos[5]>.136})
    assert.ok(cleared)
    assert.equal(live.phase,'success')
    const [u,v]=live.dragOrigin()
    assert.ok(Math.hypot(x-u,y-v)<.001)
  }
})

test('the carton travels under friction, can slip out, and also tolerates a firm constant grip',async t=>{
  const p=carry
  const {model,data,live,advance}=await scene(t,p)
  assert.equal(model.neq,0)
  assert.equal(model.nu,12)
  assert.equal(model.nv,18)
  advance(2)
  assert.ok(data.qpos[14]>.25 && data.ncon>=2)
  const initial=live.squeeze
  live.perturb()
  let max=0
  advance(.3,()=>{max=Math.max(max,live.squeeze)})
  assert.ok(max>initial+.3)
  advance(3)
  assert.equal(live.phase,'success')
  live.reset()
  advance(1.62)
  live.grab(0,-.15)
  advance(2)
  live.release()
  advance(2)
  assert.equal(live.phase,'failed')
  assert.ok(live.peak>.062)
  const strong=await scene(t,p,{fixedGrip:.0026})
  strong.live.setNetwork(false)
  strong.trial.trigger()
  strong.advance(3.87)
  assert.equal(strong.live.phase,'success')
})

test('the assembled joints, inertias, meshes, collisions and drives match the pinned Menagerie UR5e',async t=>{
  const p=carry
  const xml=readFileSync(new URL('../tools/vendor/ur5e/ur5e.xml',import.meta.url),'utf8')
  const files=Object.fromEntries(p.assets.map(name=>[name.slice('ur5e/'.length),
    readFileSync(new URL('../public/cells/'+name,import.meta.url))]))
  const stock=await loadSceneModel(mj,xml.replaceAll('.obj','.msh'),files)
  t.after(()=>stock.delete())
  assert.equal(stock.njnt,6)
  assert.equal(stock.nmesh,20)
  assert.equal(Array.from(stock.mesh_facenum).reduce((a,b)=>a+b),121783)
  for (const [id,arms] of [['insert',['R']],['carry',['L','R']]]) {
    const {model}=await scene(t,id==='insert'?insert:carry)
    assert.equal(model.nmesh,stock.nmesh)
    assert.deepEqual(model.mesh_facenum,stock.mesh_facenum)
    for(const tag of arms) {
      function mapped(kind,i) {
        const type=mj.mjtObj['mjOBJ_'+kind].value
        const name=mj.mj_id2name(stock,type,i)
        const index=mj.mj_name2id(model,type,tag+'_'+name)
        assert.ok(index>=0,name)
        return index
      }
      function compare(i,j,fields) {
        for(const [field,n] of Object.entries(fields))
          assert.deepEqual(model[field].slice(j*n,(j+1)*n),stock[field].slice(i*n,(i+1)*n),field)
      }
      for(let i=1;i<stock.nbody;i++) {
        const j=mapped('BODY',i)
        compare(i,j,{body_mass:1,body_inertia:3,body_ipos:3,body_iquat:4,body_pos:3,body_quat:4,body_geomnum:1})
        for(let k=0;k<stock.body_geomnum[i];k++)
          compare(stock.body_geomadr[i]+k,model.body_geomadr[j]+k,{geom_type:1,geom_size:3,geom_pos:3,geom_quat:4,geom_dataid:1})
      }
      for(let i=0;i<stock.njnt;i++) {
        const j=mapped('JOINT',i)
        compare(i,j,{jnt_type:1,jnt_axis:3,jnt_pos:3,jnt_range:2,dof_armature:1})
        const a=mapped('ACTUATOR',i)
        compare(i,a,{actuator_forcerange:2,actuator_ctrlrange:2,actuator_gainprm:10,actuator_biasprm:10})
        assert.equal(model.actuator_trnid[2*a],j)
      }
    }
  }
})

test('the desk and lab share the upstream Panda fingers, tendons and actuators',async t=>{
  const source=readFileSync(new URL('../tools/vendor/panda/hand.xml',import.meta.url),'utf8')
  const files=Object.fromEntries(resolveProject('lab').assets.filter(path=>path.startsWith('panda/'))
    .map(path=>[path.slice('panda/'.length),readFileSync(new URL('../public/cells/'+path,import.meta.url))]))
  const stock=await loadSceneModel(mj,source,files)
  t.after(()=>stock.delete())
  for(const [id,arms] of [['coffee',['R']],['lab',['L','R']]]) {
    const {model}=await scene(t,resolveProject(id))
    assert.equal(model.nmesh,20+stock.nmesh)
    assert.equal(model.neq,arms.length)
    assert.equal(model.ntendon,arms.length)
    for (const [a,tag] of arms.entries()) {
      // The only coupling is between the two finger joints on this hand.
      assert.equal(model.eq_type[a],mj.mjtEq.mjEQ_JOINT.value)
      assert.equal(model.eq_obj1id[a],a*8+6)
      assert.equal(model.eq_obj2id[a],a*8+7)
      assert.equal(model.actuator_trnid[2*(7*a+6)],a)
      assert.deepEqual(model.actuator_gainprm.slice((7*a+6)*10,(7*a+7)*10),stock.actuator_gainprm)
      assert.deepEqual(model.actuator_biasprm.slice((7*a+6)*10,(7*a+7)*10),stock.actuator_biasprm)
      for (let i=0;i<2;i++) {
        const k=mj.mj_name2id(model,mj.mjtObj.mjOBJ_JOINT.value,tag+'_finger_joint'+(i+1))
        assert.equal(k,a*8+6+i)
        assert.deepEqual(model.jnt_range.slice(k*2,k*2+2),stock.jnt_range.slice(i*2,i*2+2))
        assert.equal(model.dof_armature[k],stock.dof_armature[i])
      }
    }
  }
})

test('grasp the cup, track manual coaster edits in midair and on descent, then let go',async t=>{
  const {data,live,advance}=await scene(t,resolveProject('coffee'))
  for(const [time,x,y] of [[2.21,-.213,-.196],[3.78,.14,-.05]]) {
    live.reset()
    assert.equal(data.qpos[6],.04)
    advance(2.2)
    assert.ok(data.qpos[10]>.18 && data.qpos[6]>.029 && data.qpos[6]<.034)
    advance(time-2.2)
    const before=Array.from(data.qpos)
    live.grab(x,y)
    assert.deepEqual(Array.from(data.qpos),before)
    advance(.45)
    live.release()
    advance(4.2)
    assert.equal(live.phase,'success')
    assert.ok(data.qpos[6]>.039 && data.qpos[7]>.039)
    assert.ok(Math.hypot(data.qpos[8]-x,data.qpos[9]-y)<.006)
  }
})

test('each Panda grips a rack handle and a sufficiently hard pull breaks the grasp',async t=>{
  const p=resolveProject('lab')
  const {live,data,advance}=await scene(t,p)
  for(const z of [.16,-.1]) {
    live.reset()
    advance(2.38)
    assert.ok(data.qpos[18]>.19)
    for(const j of [6,7,14,15]) assert.ok(data.qpos[j]>.021 && data.qpos[j]<.026)
    const open=live.opening
    live.grab(0,z)
    advance(.18)
    assert.ok(live.opening<open-2)
    advance(.13)
    live.release()
    advance(3.5)
    assert.equal(live.phase,z>0?'success':'failed')
    assert.ok(data.xfrc_applied.every(f=>f===0))
    for(const j of [6,7,14,15]) assert.ok(data.qpos[j]>.039)
  }
  const closed=await scene(t,p,{fixedGrip:0})
  closed.live.setNetwork(false)
  closed.trial.trigger()
  closed.advance(3.4)
  assert.equal(closed.live.phase,'success')
})
