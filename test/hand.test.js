import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import initMuJoCo from '@mujoco/mujoco'
import { handProject, cubePose } from '../src/hand.js'
import { loadModel } from '../src/rollout.js'

const mj = await initMuJoCo()
const file = new URL('../public/'+handProject.xml, import.meta.url)
const xml = readFileSync(file,'utf8')
const assets = Object.fromEntries(handProject.assets.map(path=>[path,readFileSync(new URL(path,file))]))
function fixture(t) {
  const model = loadModel(mj,xml,assets)
  const data = new mj.MjData(model)
  t.after(()=>{ data.delete(); model.delete() })
  const live = handProject.live({mj,model,data})
  const run=n=>{for(let i=0;i<n;i++) live.step()}
  return {model,data,live,run,pose:()=>cubePose(data.qpos)}
}

test('Shadow Hand has 24 hand joints, four coupled tendons and one unattached cube',t=>{
  const {model,data} = fixture(t)
  assert.deepEqual([model.nq,model.nv,model.nu,model.ntendon,model.neq],[31,30,20,4,0])
  assert.equal(model.jnt_type[24],mj.mjtJoint.mjJNT_FREE.value)
  assert.equal(data.ncon,0,'spawn without initial penetration')
  assert.equal(model.body_mass[model.nbody-1],.065)
})

test('the 20 commands alone reproduce the roll and three-finger regrasp in bare MuJoCo',t=>{
  const {model,data,live,pose}=fixture(t)
  const shadow = new mj.MjData(model)
  shadow.qpos.set(data.qpos)
  shadow.ctrl.set(data.ctrl)
  mj.mj_forward(model,shadow)
  let peak=0
  try {
    for(let tick=0;tick<1000;tick++) {
      live.step()
      shadow.ctrl.set(data.ctrl)
      mj.mj_step(model,shadow)
      assert.ok(data.qfrc_applied.every(x=>x===0))
      if(tick%25===24) assert.deepEqual(data.qpos,shadow.qpos)
      if (tick===160) assert.ok(pose().x>.095)
      peak=Math.max(peak,pose().roll)
    }
    assert.ok(peak>1.50)
    assert.equal(live.grip,7)
    assert.equal(live.phase,'success')
    assert.ok(pose().x<.07 && pose().error<.05)
  } finally { shadow.delete() }
})

test('pose feedback changes live finger targets and a small impulse can be recovered',t=>{
  const {live,run,data}=fixture(t)
  run(250)
  const reference=data.ctrl[10]
  live.reset()
  run(190)
  live.perturb()
  run(1)
  assert.equal(data.qfrc_applied[25],-.19)
  run(59)
  assert.equal(data.qfrc_applied[25],0)
  assert.ok(Math.abs(data.ctrl[10]-reference)>1e-4)
  run(760)
  assert.equal(live.phase,'success')
})

test('strong pull can remove the block and release stops applying force',t=>{
  const {live,run,data}=fixture(t)
  run(210)
  const [x,y]=live.dragOrigin()
  live.grab(x,y+.14)
  run(260)
  live.release()
  run(160)
  assert.ok(data.qfrc_applied.every(x=>x===0))
  assert.equal(live.phase,'failed')
  live.reset()
  run(970)
  assert.equal(live.phase,'success')
})

test('thumb motors are needed for a secure hold even if the ring finger rolls the cube',t=>{
  const {model,live,run,pose}=fixture(t)
  for(const values of [model.actuator_gainprm,model.actuator_biasprm]) {
    const stride=values.length/model.nu
    values.fill(0,2*stride,7*stride)
  }
  run(1120)
  assert.ok(pose().error<.14)
  assert.equal(live.grip & 1,0)
  assert.equal(live.phase,'failed')
})

test('removing contact lets gravity pull the block through the hand',t=>{
  const {model,data,live,run}=fixture(t)
  model.geom_contype.fill(0)
  model.geom_conaffinity.fill(0)
  run(160)
  assert.equal(data.ncon,0)
  assert.ok(data.qpos[26]<-.2)
  assert.equal(live.phase,'failed')
})
