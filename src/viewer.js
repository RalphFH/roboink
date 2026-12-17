import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { geometry, describeGeom, applyPose } from './geometry.js'
import { createInkRenderer, inkMaterial } from './ink.js'

export function createViewer(canvas, {mj, model, data}, project) {
  const renderer = createInkRenderer(canvas, project.lineWidth)
  const scene = new T.Scene()
  const ids = new Map()
  const meshes = []
  for (let i=0; i<model.ngeom; ++i) {
    const info = describeGeom(mj, model, i)
    const style = project.style?.(info) ?? {}
    if (style.hidden || info.rgba[3] === 0) continue
    const key = style.region ?? (info.bodyId ? 'b'+info.bodyId : 'g'+i)
    if (!ids.has(key)) ids.set(key, ids.size + 1)
    const color = info.rgba.slice(0,3)
    const material = inkMaterial({ink:color,solid:color,...style}, ids.get(key), renderer.shared)
    const mesh = new T.Mesh(geometry(mj, model, i, style.round), material)
    mesh.userData = info
    mesh.matrixAutoUpdate = false
    scene.add(mesh)
    meshes.push(mesh)
  }
  if (!meshes.length) throw new Error('No visible geometry')
  const view = project.camera
  const camera = new T.OrthographicCamera(-1,1,1,-1,.001,1000)
  camera.up.set(0,0,1)
  camera.position.fromArray(view.eye)
  const orbit = new OrbitControls(camera, canvas)
  orbit.target.fromArray(view.focus)
  orbit.maxPolarAngle = Math.PI * .49
  orbit.minZoom = .45
  orbit.maxZoom = 6
  orbit.update()
  orbit.saveState()
  let dirty = true
  orbit.addEventListener('change', () => { dirty = true })

  function resize() {
    const w = Math.max(1,canvas.clientWidth), h = Math.max(1,canvas.clientHeight)
    renderer.resize(w,h)
    // The header and the replay scrubber overlay the WebGL canvas.
    const top = h <= 510 ? 50 : 68
    const bottom = h <= 510 ? 72 : w <= 970 ? 115 : 82
    const fit = Math.max(h * .62, h - top - bottom)
    const scale = .5 * Math.max(view.height/h, view.width/w, view.height * .8/fit)
    camera.left = -scale*w
    camera.right = scale*w
    camera.top = scale*(h + top - bottom)
    camera.bottom = camera.top - 2*h*scale
    camera.updateProjectionMatrix()
    dirty = true
  }
  new ResizeObserver(resize).observe(canvas)
  resize()

  const ray = new T.Raycaster()
  function pointRay(e) {
    const rect = canvas.getBoundingClientRect()
    ray.setFromCamera(new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,
      1-2*(e.clientY-rect.top)/rect.height),camera)
    return ray
  }

  function draw(changed, goal) {
    if (!changed && !dirty) return
    for (const mesh of meshes) applyPose(mesh,data)
    renderer.draw(scene,camera,goal)
    dirty = false
  }
  return {
    draw, orbit,
    pick(e) { return pointRay(e).intersectObjects(meshes,false)[0] },
    onPlane(e,z) {
      return pointRay(e).ray.intersectPlane(new T.Plane(new T.Vector3(0,0,1),-z),new T.Vector3())
    },
    style(name) { renderer.style(name,meshes); dirty = true },
    home() { orbit.reset(); dirty = true },
  }
}

// Intercept a drag only when the chosen visible geom was hit. A short click
// on the table changes the goal; orbiting the view must not change the task.
export function bindInteraction(canvas, viewer, spec, live, enabled, onEdit) {
  let pull, tap
  const pointers = new Set()
  function finish() {
    if (pull) live.release()
    pull = tap = null
    viewer.orbit.enabled = true
    canvas.classList.remove('pull')
  }
  canvas.addEventListener('pointerdown', e => {
    pointers.add(e.pointerId)
    if (!enabled() || e.button !== 0 || e.shiftKey || pointers.size > 1) {
      tap = null
      return
    }
    const hit = viewer.pick(e)
    if (!hit) return
    if (hit.object.userData.name === spec.draggable) {
      e.stopImmediatePropagation()
      const [x,y] = live.puck
      pull = { id:e.pointerId, dx:x-hit.point.x, dy:y-hit.point.y, z:hit.point.z }
      canvas.setPointerCapture(e.pointerId)
      canvas.classList.add('pull')
      viewer.orbit.enabled = false
      live.grab(x,y)
      onEdit()
    } else if (hit.object.userData.name === spec.surface) {
      tap = { id:e.pointerId, x:e.clientX, y:e.clientY, point:hit.point }
    }
  },true)
  canvas.addEventListener('pointermove', e => {
    if (tap && Math.hypot(tap.x-e.clientX,tap.y-e.clientY)>4) tap = null
    if (pull?.id === e.pointerId) {
      const p = viewer.onPlane(e,pull.z)
      if (p) live.grab(p.x + pull.dx,p.y + pull.dy)
    } else if (!pointers.size) {
      canvas.classList.toggle('over',enabled() && viewer.pick(e)?.object.userData.name === spec.draggable)
    }
  })
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    canvas.addEventListener(type,e => {
      pointers.delete(e.pointerId)
      if (type==='pointerup' && tap?.id===e.pointerId && enabled()) {
        live.setGoal(tap.point.x,tap.point.y)
        onEdit()
      }
      if (pull?.id===e.pointerId || tap?.id===e.pointerId) finish()
    },true)
  }
  const cancel = () => { pointers.clear(); finish() }
  window.addEventListener('blur',cancel)
  return cancel
}
