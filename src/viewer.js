import * as T from 'three'
import { footprints, forceArrow } from './footprints.js'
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
    const shape = style.profile
      ? new T.LatheGeometry(style.profile.map(([r,z])=>new T.Vector2(r,z)),80).rotateX(Math.PI/2)
      : geometry(mj, model, i, style.round)
    const mesh = new T.Mesh(shape, material)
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
    const smallPanel = w<=600 && document.body.clientHeight>510 && h<=510
    const top = view.borderless ? 0 : smallPanel ? 96 : h <= 510 ? 48 : project.traceLabel ? 130 : 86
    const bottom = view.borderless ? 0 : h <= 510 ? 72 : 120
    const fit = Math.max(h * (smallPanel ? .46 : .62), h - top - bottom)
    const scale = .5 * Math.max(view.height/h, view.width/w, view.height * (project.traceLabel ? .93 : .8)/fit)
    camera.left = -scale*w
    camera.right = scale*w
    camera.top = scale*(h + top - bottom)
    camera.bottom = camera.top - 2*h*scale
    camera.updateProjectionMatrix()
    dirty = true
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()

  const ray = new T.Raycaster()
  function pointRay(e) {
    const rect = canvas.getBoundingClientRect()
    ray.setFromCamera(new T.Vector2(2*(e.clientX-rect.left)/rect.width-1,
      1-2*(e.clientY-rect.top)/rect.height),camera)
    return ray
  }

  // Trail samples are actual positions, never a predicted flight path.
  const trails = Array.isArray(project.trail) ? project.trail :
    project.trail ? [{name:project.trail}] : []
  const traces = trails.map(({name,color='#ffb885',radius=.008,duration=.54},index) => {
    const mesh = meshes.find(m => m.userData.name === name)
    if (!mesh) throw new Error('No visible geom for trail: '+name)
    const sphere = new T.SphereGeometry(radius,12,8)
    const ink = inkMaterial({ink:color,solid:color,stroke:.48},ids.size+index+1,renderer.shared)
    const dots = Array.from({length:19}, (_,i) => {
      const dot = new T.Mesh(sphere,ink)
      dot.scale.setScalar(1-i/25)
      scene.add(dot)
      return dot
    })
    const history = []
    return {
      update() {
        const pos = new T.Vector3().setFromMatrixPosition(mesh.matrix)
        const t = data.time, last = history[0]
        if (last && (t<last.t || t-last.t>.12 || pos.distanceTo(last.pos)>.42)) history.length=0
        if (!history.length || t-history[0].t >= duration/dots.length) history.unshift({t,pos})
        history.length = Math.min(history.length,dots.length+1)
        for(let i=0;i<dots.length;i++) {
          const past=history[i+1]
          dots[i].visible=!!past && past.pos.distanceTo(pos)>.045 && t-past.t<=duration
          if (dots[i].visible) dots[i].position.copy(past.pos)
        }
      },
      dispose() { sphere.dispose(); ink.dispose() },
    }
  })
  const base=ids.size+traces.length+1
  if(project.steps)traces.push(footprints({mj,model,data},project,scene,renderer,base))
  if(project.forceTarget)traces.push(forceArrow({mj,model,data},project,scene,renderer,base+2))
  let followed=0
  function draw(changed, goal) {
    if (!changed && !dirty) return
    for (const mesh of meshes) applyPose(mesh,data)
    for (const trace of traces) trace.update()
    if(view.follow) {
      const x=data.qpos[0]*view.follow
      camera.position.x+=x-followed
      orbit.target.x+=x-followed
      followed=x
    }
    renderer.draw(scene,camera,goal)
    dirty = false
  }
  function dispose() {
    observer.disconnect()
    orbit.dispose()
    for (const trace of traces) trace.dispose()
    for (const obj of meshes) {
      obj.geometry.dispose()
      obj.material.dispose()
    }
    renderer.dispose()
  }
  return {
    draw, orbit, dispose,
    pick(e) { return pointRay(e).intersectObjects(meshes,false)[0] },
    onPlane(e,axis,d) {
      const n = axis==='xz' ? new T.Vector3(0,1,0) : new T.Vector3(0,0,1)
      const beam = pointRay(e).ray
      if(Math.abs(beam.direction.dot(n))<.035) return null
      return beam.intersectPlane(new T.Plane(n,-d),new T.Vector3())
    },
    style(name) { renderer.style(name,meshes); dirty = true },
    home() { orbit.reset(); followed=0; dirty = true },
  }
}

// One active pointer owns a pull. Other drags stay with OrbitControls.
export function bindInteraction(canvas, viewer, spec, live, enabled, onEdit, signal) {
  let pull, tap
  const pointers = new Set()
  const vertical = spec.plane === 'xz'
  function draggable(info) {
    if (!info || !spec.draggable) return false
    return typeof spec.draggable === 'function' ? spec.draggable(info) : info.name===spec.draggable
  }
  function finish() {
    if (pull) live.release()
    pull = tap = null
    viewer.orbit.enabled = true
    canvas.classList.remove('pull','over')
  }
  canvas.addEventListener('pointerdown', e => {
    pointers.add(e.pointerId)
    if (!enabled() || e.button !== 0 || e.shiftKey || pointers.size > 1) {
      tap = null
      return
    }
    const hit = viewer.pick(e)
    if (!hit) return
    const info = hit.object.userData
    if (draggable(info)) {
      e.stopImmediatePropagation()
      const [x,y,z] = live.dragOrigin?.(info) ?? live.puck
      const b = vertical ? z : y
      pull = {
        id:e.pointerId, info, dx:x-hit.point.x, db:b-(vertical?hit.point.z:hit.point.y),
        depth:vertical?hit.point.y:hit.point.z,
      }
      canvas.setPointerCapture(e.pointerId)
      canvas.classList.add('pull')
      viewer.orbit.enabled = false
      live.grab(x,b,info)
      onEdit()
    } else if (spec.surface && info.name === spec.surface) {
      tap = { id:e.pointerId, x:e.clientX, y:e.clientY, point:hit.point }
    }
  },{capture:true,signal})
  canvas.addEventListener('pointermove', e => {
    if (tap && Math.hypot(tap.x-e.clientX,tap.y-e.clientY)>4) tap = null
    if (pull?.id === e.pointerId) {
      const p = viewer.onPlane(e,spec.plane,pull.depth)
      if (p) live.grab(p.x+pull.dx,(vertical?p.z:p.y)+pull.db,pull.info)
    } else if (!pointers.size) {
      canvas.classList.toggle('over',enabled() && draggable(viewer.pick(e)?.object.userData))
    }
  },{signal})
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    canvas.addEventListener(type,e => {
      pointers.delete(e.pointerId)
      if (type==='pointerup' && tap?.id===e.pointerId && enabled()) {
        live.setGoal(tap.point.x,tap.point.y)
        onEdit()
      }
      if (pull?.id===e.pointerId || tap?.id===e.pointerId) finish()
    },{capture:true,signal})
  }
  const cancel = () => { pointers.clear(); finish() }
  window.addEventListener('blur',cancel,{signal})
  return cancel
}
