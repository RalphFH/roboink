import { createGallery } from './gallery.js'
import { inspect } from './inspector.js'
import loadMujoco from '@mujoco/mujoco'
import wasmURL from '@mujoco/mujoco/mujoco.wasm?url'
import { loadSceneModel, createReplay } from './rollout.js'
import { projects, resolveProject } from './catalog.js'
import { createNavigation } from './navigation.js'
import { createViewer, bindInteraction } from './viewer.js'

const $ = id => document.getElementById(id)
const params = new URLSearchParams(location.search)
document.body.classList.toggle('embed',params.get('embed') === '1')
document.body.classList.toggle('single', projects.length === 1)
let styleName = params.get('view') || 'ink'
function currentProject() { return resolveProject(location.hash.slice(1) || params.get('task')) }
const nav = createNavigation(projects, project => {
  if (currentProject() !== project) location.hash = project.id
})

const bundle = JSON.parse($('bundle')?.textContent || 'null')
function decode(base64) {
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0))
}
async function asset(path, kind) {
  if (bundle) {
    const bytes = decode(bundle.files[path])
    if (kind === 'arrayBuffer') return bytes.buffer
    const text = new TextDecoder().decode(bytes)
    return kind === 'json' ? JSON.parse(text) : text
  }
  const res = await fetch(new URL(path,document.baseURI))
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Missing asset: ' + path)
  }
  return res[kind]()
}

function showError(error) {
  console.error(error)
  $('notice').hidden = false
  $('notice').textContent = error.message || String(error)
  $('notice').classList.add('error')
}

function showController({method = '', detail = ''}) {
  $('description').dataset.method = method
  $('method').textContent = method
  $('detail').textContent = detail
}

let gallery
let runtime, generation=0, cleanup
// Gallery trials and the full viewer share the engine, assets and settings.
// Each session owns its model and data, including on a cancelled navigation.
async function loadScene(project,usePPO,cancelled) {
  const folder = project.xml.slice(0,project.xml.lastIndexOf('/') + 1)
  const [mj,xml,assets,initial,weights] = await Promise.all([
    runtime ??= loadMujoco(bundle ? { wasmBinary:decode(bundle.wasm) } : { locateFile: () => wasmURL }),
    asset(project.xml,'text'),
    Promise.all((project.assets ?? []).map(async path => [
      path, new Uint8Array(await asset(folder + path,'arrayBuffer')),
    ])),
    project.recording ? asset(project.recording,'json') : null,
    project.weights ? asset(project.weights,'json') : null,
  ])
  if (cancelled()) return
  const model = await loadSceneModel(mj,xml,Object.fromEntries(assets))
  const data = new mj.MjData(model)
  const ctx = {mj,model,data,weights}
  if (project.ppo) ctx.usePPO = usePPO
  const release = () => { data.delete(); model.delete() }

  const opt = model.opt
  const dt = opt.timestep
  opt.delete()
  return {ctx,initial,dt,release}
}

async function init() {
  const request = ++generation
  cleanup?.()
  cleanup = null
  const key = location.hash.slice(1) || params.get('task')
  const browse = projects.length>1 && !document.body.classList.contains('embed') && (!key || key==='gallery')
  if (browse && !gallery) {
    gallery=createGallery(projects,path=>bundle ? 'data:image/webp;base64,'+bundle.files[path] : path,loadScene)
  }
  gallery?.(browse)
  if (browse) return
  const project = currentProject()
  nav(project,true)
  $('title').textContent = project.title
  document.title = project.title + ' · RoboInk'
  $('description').textContent = project.description || ''
  const usePPO = !!project.ppo && (params.has('policy') ? params.get('policy') === 'ppo' : !!project.defaultPPO)
  showController(usePPO ? project.ppo : project)
  $('tools').hidden = true
  $('notice').hidden = false
  $('notice').classList.remove('error')
  $('notice').textContent = 'Loading ' + project.title + '…'
  const life = new AbortController()
  const signal = life.signal
  let raf, errorTimer
  const loaded=await loadScene(project,usePPO,()=>request!==generation)
  if (!loaded || request!==generation) { loaded?.release(); return }
  const {ctx,initial,dt,release}=loaded
  const {mj,model,data}=ctx
  cleanup = () => {life.abort(); release()}
  const probe=inspect(project,ctx,signal)
  const live = project.live ? await project.live(ctx) : null
  if (request !== generation) return
  if (!live && !initial) throw new Error('Provide a live controller or a recording in project.js')
  const view = createViewer($('scene'),ctx,project)
  let paused = params.has('paused') ? params.get('paused') === '1' : matchMedia('(prefers-reduced-motion: reduce)').matches, speed = project.rate ?? 1, dirty = true
  $('speed').textContent = speed + '×'
  let replay, clip, capture, last, bank = 0, ticks = 0
  let auto = true, atGoal = 0, index = 0, idleTime = 0
  const spec = project.interaction
  const stride = Math.max(1,Math.round(.02/dt))

  function pause(value) {
    paused = value
    $('play').classList.toggle('stopped',paused)
    const label = paused ? 'Play' : 'Pause'
    $('play').title = label+' (Space)'
    $('play').setAttribute('aria-label',label)
    dirty = true
  }
  const cancelDrag = spec && live ? bindInteraction($('scene'),view,spec,live,
    () => !replay, () => { auto = false; atGoal = 0; pause(false) }, signal) : () => {}
  cleanup = () => {
    cancelAnimationFrame(raf)
    clearTimeout(errorTimer)
    life.abort()
    cancelDrag()
    view.dispose()
    release()
  }

  function controls() {
    nav(project, !!capture)
    const home=document.querySelector('.home-link')
    if (capture) home.removeAttribute('href')
    else home.href='#gallery'
    $('action').textContent = project.action || ''
    $('action').hidden = !!replay || !project.action || (!!capture && !!live.next)
    $('network').hidden = !!replay || !live?.setNetwork
    if (live?.setNetwork) {
      const toggle = $('network')
      toggle.disabled = !!capture
      const cell=!!project.baseline && !project.ppo
      toggle.classList.toggle('compare',!!project.ppo || cell)
      toggle.dataset.actor=project.ppo?'PPO':'MLP'
      toggle.setAttribute('aria-checked',String(live.network))
      const baseline = project.baseline ?? 'IK'
      toggle.setAttribute('aria-label',project.ppo ? 'PPO for ' + project.title + ' (off uses ' + baseline + ')' : 'MLP controller')
      const label = toggle.querySelector('span')
      if (cell) {
        label.textContent=baseline
        toggle.title='Switch to '+(live.network?baseline:'MLP')+' without resetting'
        toggle.setAttribute('aria-label','MLP controller for '+project.title+' (off uses '+baseline+')')
        showController({...project,method:(replay ? clip.network : live.network) ? project.method : baseline})
      } else if (project.ppo) {
        const ppoActive = replay ? clip.network === true : live.network
        showController(ppoActive ? project.ppo : project)
        label.textContent = baseline
        toggle.title = 'Switch to ' + (live.network ? baseline : 'PPO') + ' and restart this trial'
      } else {
        label.textContent = live.network ? 'MLP on' : 'MLP off'
        toggle.title = (live.network ? 'Disable' : 'Enable') + ' the network and restart this trial'
      }
    }
    document.body.classList.toggle('replay',!!replay)
    $('back').hidden = !live || !replay
    $('save').hidden = $('timeline').hidden = !replay
    $('record').hidden = !!replay
    $('open').disabled = $('reset').disabled = !!capture
    $('record').classList.toggle('on',!!capture)
    $('record').querySelector('span').textContent = capture ? 'Stop' : 'Record'
    $('record').title = capture ? 'Stop and replay' : 'Record trajectory'
    $('record').setAttribute('aria-label',$('record').title)
    $('drag').hidden = !spec?.hint
    $('target').hidden = !spec?.goalHint
    $('drag').textContent = spec?.hint ?? ''
    $('target').textContent = spec?.goalHint ?? ''
    dirty = true
  }
  function startReplay(recording) {
    if (recording?.task && recording.task !== project.id) {
      throw new Error('Open this recording in the “'+(projects.find(p=>p.id===recording.task)?.title ?? recording.task)+'” task.')
    }
    if (project.id==='hand' && recording?.task==='hand' && recording.qpos?.[0]?.length===27 && model.nq===31) {
      throw new Error('This hand recording uses the original model. Open it in RoboInk v0.4.0.')
    }
    if (recording?.goals != null && (!Array.isArray(recording.goals) ||
      recording.goals.length !== recording.qpos?.length ||
      recording.goals.some(g => !Array.isArray(g) || g.length !== 2 || !g.every(Number.isFinite)))) {
      throw new Error('Expected one [x, y] goal per frame')
    }
    cancelDrag()
    replay = createReplay(ctx,recording)
    clip = recording
    capture = null
    $('duration').textContent = replay.duration.toFixed(2)+'s'
    $('seek').max = replay.duration
    pause(false)
    controls()
  }
  function reset() {
    cancelDrag()
    probe?.clear()
    bank = ticks = index = atGoal = idleTime = 0
    auto = true
    if (replay) replay.reset()
    else live.reset()
    dirty = true
  }
  function sample() {
    capture.qpos.push(Array.from(data.qpos))
    if (capture.goals) capture.goals.push([...live.goal])
  }
  function nextTrial() {
    probe?.clear()
    cancelDrag()
    if (live.next) live.next()
    else live.reset()
    atGoal = idleTime = 0
    auto = true
  }
  function finished() {
    return live.phase === 'failed' || (project.repeat && live.phase === 'success')
  }
  function step() {
    live.step()
    if (finished() && !capture) {
      atGoal += dt
      if (atGoal >= (project.delay ?? (live.phase === 'failed' ? 1.6 : 2.5))) nextTrial()
    } else if (auto && spec?.goals?.length) {
      atGoal = live.phase === 'success' ? atGoal + dt : 0
      if (atGoal > 2.5) {
        live.setGoal(...spec.goals[index++ % spec.goals.length])
        atGoal = 0
      }
    }
    else atGoal = 0
    if (auto && live.perturb && project.autoPerturb !== false && !capture && (idleTime += dt) > 4) {
      live.perturb()
      idleTime=0
    }
    if (capture && ++ticks % stride === 0) {
      sample()
      if (ticks*dt >= 60 || (live.terminal && capture.qpos.length>1)) startReplay(capture)
    }
  }
  function draw() {
    const goal = replay ? clip.goals?.[Math.floor(replay.time * clip.fps)] : live.goal
    view.draw(dirty,goal)
    probe?.draw(live?.network,!!replay)
    if (!dirty) return
    dirty = false
    $('mode').textContent = paused ? 'Paused' : replay ? 'Replay' : capture ? 'Recording' : 'Live'
    $('status').style.color = paused ? 'var(--muted)' : capture ? '#fa9393' : 'var(--mint)'
    $('metric').textContent = project.metric?.(data) ?? ''
    if (replay) {
      $('clock').textContent = replay.time.toFixed(2)+'s'
      $('seek').value = replay.time
      $('phase').textContent = clip.qpos.length + ' frames'
    } else {
      const labels = { approach:'Approach', push:'Pushing', success:'On target', drag:'Dragging' }
      const label = project.labels?.[live.phase] ?? labels[live.phase] ?? live.phase ?? ''
      $('phase').textContent = capture ? (ticks*dt).toFixed(1)+'s' : label
    }
  }

  $('network').onclick = () => {
    cancelDrag()
    probe?.clear()
    live.setNetwork(!live.network)
    bank = atGoal = idleTime = 0
    if (!project.ppo) auto = true
    pause(false)
    controls()
  }
  $('action').onclick = () => {
    cancelDrag()
    atGoal=idleTime=0
    if (live.perturb) { live.perturb(); auto=false }
    else live.next?.()
    pause(false)
  }
  $('play').onclick = () => pause(!paused)
  $('reset').onclick = reset
  $('home').onclick = () => view.home()
  $('screen').hidden = !document.fullscreenEnabled
  $('screen').onclick = () => (document.fullscreenElement
    ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(showError)
  $('speed').onclick = () => {
    speed = speed === 1 ? .25 : speed === .25 ? .5 : 1
    $('speed').textContent = speed + '×'
  }
  $('record').onclick = () => {
    if (capture) { startReplay(capture); return }
    if (finished()) nextTrial()
    ticks = 0
    capture = { task:project.id, fps: 1/(dt*stride), qpos: [] }
    if (live.setNetwork) capture.network = live.network
    if (live.goal) capture.goals = []
    sample()
    pause(false)
    controls()
  }
  $('back').onclick = () => {
    replay = clip = null
    reset()
    pause(false)
    controls()
  }
  $('seek').oninput = e => { pause(true); replay.seek(e.target.valueAsNumber) }
  $('save').onclick = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(clip)], {type:'application/json'}))
    a.download = (project.id || 'roboink')+'-rollout.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href),1000)
  }
  $('open').onclick = () => $('file').click()
  $('file').onchange = async e => {
    const file = e.target.files[0]
    if (!file) return
    try {
      const input = JSON.parse(await file.text())
      if (signal.aborted) return
      startReplay(input)
      $('notice').hidden = true
    } catch (error) {
      showError(error)
      errorTimer = setTimeout(() => { $('notice').hidden = true },4000)
    } finally { e.target.value = '' }
  }
  const tabs = [...document.querySelectorAll('[data-view]')]
  for (const tab of tabs) tab.onclick = () => {
    styleName = tab.dataset.view
    view.style(styleName)
    tabs.forEach(b => b.setAttribute('aria-pressed',String(b===tab)))
    dirty = true
  }
  ;(tabs.find(b => b.dataset.view === styleName) || tabs[0]).click()
  window.addEventListener('keydown',e => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input') || (e.code === 'Space' && e.target.matches('button'))) return
    const key = {Space:'play',KeyR:'reset',KeyC:'home',KeyF:'screen'}[e.code]
    if (key) { e.preventDefault(); $(key).click() }
  },{signal})
  document.addEventListener('visibilitychange',() => { last = null; cancelDrag() },{signal})
  if (initial) {
    startReplay(initial)
    pause(params.has('paused') ? params.get('paused') === '1' : matchMedia('(prefers-reduced-motion: reduce)').matches)
  } else pause(paused)
  controls()
  $('notice').hidden = true
  $('tools').hidden = false
  function frame(now) {
    try {
      const dtWall = Math.min((now - (last ?? now))/1000,.08) * speed
      last = now
      if (!paused && !document.hidden) {
        if (replay) replay.advance(dtWall)
        else {
          bank += dtWall
          while (bank >= dt && !replay) { step(); bank -= dt }
          if (!replay) {
            // mj_step advances qpos but the visible geom transforms still
            // refer to the previous integration step.
            mj.mj_fwdPosition(model,data)
          }
        }
        dirty = true
      }
      draw()
      raf = requestAnimationFrame(frame)
    } catch (error) { showError(error) }
  }
  raf = requestAnimationFrame(frame)
}
function switchTask() {
  init().catch(error=>{
    nav(currentProject(),false)
    showError(error)
  })
}
window.addEventListener('hashchange',switchTask)
switchTask()
