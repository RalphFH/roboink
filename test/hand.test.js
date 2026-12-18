import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import initMuJoCo from '@mujoco/mujoco'
import { handProject } from '../src/hand.js'
import { loadModel } from '../src/rollout.js'

const mj = await initMuJoCo()
const xml = readFileSync(new URL('../public/'+handProject.xml, import.meta.url), 'utf8')
const quarter = Math.PI/2

function fixture(t) {
  const model = loadModel(mj,xml)
  const data = new mj.MjData(model)
  t.after(() => { data.delete(); model.delete() })
  const live = handProject.live({mj,model,data})
  function run(ticks) {
    for (let i=0; i<ticks; i++) live.step()
  }
  // Geodesic error includes any wobble about the two uncontrolled axes.
  function error(target) {
    const [w,,y] = data.qpos.slice(23)
    const dot = Math.abs(w*Math.cos(target/2) + y*Math.sin(target/2))
    return 2*Math.acos(Math.min(1,dot))
  }
  function contacts() {
    const names = new Set()
    const contacts = data.contact
    for (let i=0; i<data.ncon; i++) {
      const c=contacts.get(i)
      for (const id of [c.geom1,c.geom2]) names.add(mj.mj_id2name(model,mj.mjtObj.mjOBJ_GEOM.value,id))
      c.delete()
    }
    contacts.delete()
    return names
  }
  function settled(target) {
    assert.equal(live.phase,'success')
    assert.ok(error(target)<.01, 'cube facing intended way')
    assert.ok(Math.abs(data.qpos[22]-.025)<.0002, 'back on the palm')
    assert.deepEqual(contacts(),new Set(['palm','core','tip-index','tip-ring']))
    assert.ok(Math.hypot(...data.qvel.slice(20))<.005)
  }
  return {model,data,live,run,error,settled,contacts}
}

test('free cube turns a full revolution across four pinch, lift and release cycles',t=>{
  const {model,data,live,run,settled,contacts}=fixture(t)
  assert.equal(model.nq,27)
  assert.equal(model.nv,26)
  assert.equal(model.nu,20)
  assert.equal(model.neq,0)
  assert.equal(model.jnt_type[20],mj.mjtJoint.mjJNT_FREE.value)
  for (let i=1; i<=4; i++) {
    if (i>1) live.perturb()
    run(1350)
    assert.ok(data.qpos[22]>.06)
    assert.deepEqual(contacts(),new Set(['pad-thumb','pad-middle','core']))
    assert.ok(data.qfrc_applied.every(x=>x===0))
    assert.ok(data.xfrc_applied.every(x=>x===0))
    run(2200)
    settled(i*quarter)
  }
})

test('off-center starts are corrected by the index and ring fingers',t=>{
  const {live,data,run,settled}=fixture(t)
  for (const x of [-.005,.005]) {
    live.reset()
    data.qpos[20]=x
    run(400)
    assert.ok(Math.abs(data.qpos[20])<.001, 'within 1 mm of center before lift')
    run(3200)
    settled(quarter)
  }
})

test('sideways drag commands a reverse turn, release aligns the nearest face',t=>{
  const {live,run,error,settled}=fixture(t)
  const [x,,z]=live.dragOrigin()
  live.grab(x,z)
  live.grab(x-.024,z)
  const hover = live.target
  assert.ok(hover < -quarter/2 && hover > -quarter)
  run(2100)
  assert.ok(error(hover)<.015)
  live.release()
  run(2400)
  settled(-quarter)
})

test('new target during a turn and opposing external torque are handled in flight',t=>{
  const {live,data,run,error,settled}=fixture(t)
  run(1350)
  live.perturb()
  data.qfrc_applied[24]=-.04
  run(50)
  data.qfrc_applied[24]=0
  assert.ok(error(quarter)>.5, 'measurable lag after a 50 ms disturbance')
  run(2900)
  settled(2*quarter)
})

test('without roller motors the hand lifts the cube but cannot turn it',t=>{
  const {model,data,live,run,error}=fixture(t)
  for (const i of [3,7]) {
    for (const params of [model.actuator_gainprm,model.actuator_biasprm]) {
      const width=params.length/model.nu
      params.fill(0,i*width,(i+1)*width)
    }
  }
  run(1250)
  assert.ok(data.qpos[22]>.06)
  run(2000)
  assert.equal(live.phase,'failed')
  assert.ok(error(0)<.01)
})

test('zero actuator force leaves the cube on the palm',t=>{
  const {model,data,live,run,error}=fixture(t)
  model.actuator_gainprm.fill(0)
  model.actuator_biasprm.fill(0)
  run(1800)
  assert.equal(live.phase,'failed')
  assert.ok(Math.abs(data.qpos[22]-.025)<.0002)
  assert.ok(error(0)<.01)
})
