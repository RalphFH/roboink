import assert from 'node:assert/strict'
import test from 'node:test'
import { Mesh, Vector3 } from 'three'
import load from '@mujoco/mujoco'
import { applyPose, describeGeom, geometry } from '../src/geometry.js'

const mj = await load()

test('Z-up cylinder position and orientation match the MuJoCo geom frame', t => {
  const model = mj.MjModel.from_xml_string(`<mujoco>
    <worldbody><body name="body" pos="1 2 3">
      <geom type="cylinder" name="long" size=".2 .8" zaxis="1 0 0"/>
    </body></worldbody></mujoco>`)
  const data = new mj.MjData(model)
  t.after(() => { data.delete(); model.delete() })
  mj.mj_forward(model,data)
  const mesh = new Mesh(geometry(mj,model,0))
  mesh.userData = describeGeom(mj,model,0)
  assert.equal(mesh.userData.name, 'long')
  assert.equal(mesh.userData.body, 'body')
  applyPose(mesh,data)
  mesh.geometry.applyMatrix4(mesh.matrix)
  mesh.geometry.computeBoundingBox()
  const box = mesh.geometry.boundingBox
  assert.ok(box.getCenter(new Vector3()).distanceTo(new Vector3(1,2,3)) < 1e-6)
  assert.ok(box.getSize(new Vector3()).distanceTo(new Vector3(1.6,.4,.4)) < 1e-6)
})

test('MuJoCo mesh indices are relative to each mesh vertex array', t => {
  const model = mj.MjModel.from_xml_string(`<mujoco><asset>
    <mesh name="a" vertex="0 0 0 1 0 0 0 1 0 0 0 1"/>
    <mesh name="b" vertex="0 0 0 2 0 0 0 2 0 0 0 2"/>
    </asset><worldbody><geom type="mesh" mesh="b"/></worldbody></mujoco>`)
  t.after(() => model.delete())
  const g = geometry(mj,model,0)
  assert.equal(g.attributes.position.count, 4)
  assert.equal(g.index.count, 12)
  assert.deepEqual(new Set(g.index.array), new Set([0,1,2,3]))
  g.computeBoundingSphere()
  assert.ok(Number.isFinite(g.boundingSphere.radius))
})
