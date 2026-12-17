// MuJoCo and the viewer both use metres and Z up. No axis swap for imported meshes.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

function meshGeometry(model, id) {
  const v = 3 * model.mesh_vertadr[id], f = 3 * model.mesh_faceadr[id]
  const vertices = model.mesh_vert.slice(v, v + 3 * model.mesh_vertnum[id])
  const faces = model.mesh_face.slice(f, f + 3 * model.mesh_facenum[id])
  const result = new T.BufferGeometry()
  result.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  result.setIndex(new T.Uint32BufferAttribute(faces, 1))
  result.computeVertexNormals()
  return result
}

export function geometry(mj, model, i, round = 0) {
  const [x, y, z] = model.geom_size.subarray(i * 3, i * 3 + 3)
  const type = mj.mjtGeom
  switch (model.geom_type[i]) {
    case type.mjGEOM_BOX.value:
      return round ? new RoundedBoxGeometry(x*2, y*2, z*2, 4, round) : new T.BoxGeometry(x*2, y*2, z*2)
    case type.mjGEOM_CAPSULE.value:
      return new T.CapsuleGeometry(x, 2*y, 14, 48).rotateX(Math.PI / 2)
    case type.mjGEOM_CYLINDER.value:
      return new T.CylinderGeometry(x, x, 2*y, 72).rotateX(Math.PI / 2)
    case type.mjGEOM_ELLIPSOID.value:
      return new T.SphereGeometry(1, 48, 24).scale(x, y, z)
    case type.mjGEOM_SPHERE.value:
      return new T.SphereGeometry(x, 48, 24)
    case type.mjGEOM_PLANE.value:
      return new T.PlaneGeometry(x ? 2*x : 5, y ? 2*y : 5)
    case type.mjGEOM_MESH.value:
      return meshGeometry(model, model.geom_dataid[i])
    default:
      throw new Error('Unsupported visible geom type ' + model.geom_type[i] + ' at geom ' + i)
  }
}

export function describeGeom(mj, model, i) {
  const bodyId = model.geom_bodyid[i], material = model.geom_matid[i]
  const name = mj.mj_id2name(model, mj.mjtObj.mjOBJ_GEOM.value, i) || ''
  const body = mj.mj_id2name(model, mj.mjtObj.mjOBJ_BODY.value, bodyId) || ''
  let rgba = model.geom_rgba.slice(i * 4, i * 4 + 4)
  if (material >= 0 && rgba[0] === .5 && rgba[1] === .5 && rgba[2] === .5 && rgba[3] === 1) {
    rgba = model.mat_rgba.slice(material * 4, material * 4 + 4)
  }
  return { name, body, bodyId, index: i, rgba: Array.from(rgba), group: model.geom_group[i] }
}

export function applyPose(mesh, data) {
  const i = mesh.userData.index
  const p = data.geom_xpos, r = data.geom_xmat
  const a = 9 * i, b = 3 * i
  mesh.matrix.set(
    r[a],   r[a+1], r[a+2], p[b],
    r[a+3], r[a+4], r[a+5], p[b+1],
    r[a+6], r[a+7], r[a+8], p[b+2],
    0, 0, 0, 1,
  )
  mesh.matrixWorldNeedsUpdate = true
}
