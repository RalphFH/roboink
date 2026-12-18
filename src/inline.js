import { createViewer, bindInteraction } from './viewer.js'
import { compare } from './compare.js'
import { createTrial } from './trials.js'

// The shaded strip represents ±3°. The chart spans two simulated seconds
// after the external force stops, independent of the frame or playback rate.
function tiltChart(card,trace,signal) {
  const plot=document.createElement('div')
  plot.className='tilt-chart'
  plot.innerHTML=`
    <svg aria-hidden="true" viewBox="0 0 400 50" preserveAspectRatio="none">
      <rect width="400" fill="currentColor" opacity=".11"/>
      <path stroke="#425759" stroke-dasharray="3 4" d="M0 25H400"/>
      <polyline stroke-width="1.7" vector-effect="non-scaling-stroke"/>
    </svg>
    <div><span>Pole tilt · ±3° band</span><span>0–2 s after release</span></div>`
  const band=plot.querySelector('rect'), line=plot.querySelector('polyline')
  card.status.after(plot)
  signal.addEventListener('abort',()=>plot.remove(),{once:true})
  let length=-1
  return ()=>{
    if (length===trace.length) return
    length=trace.length
    const scale=23/Math.max(7,...trace.map(Math.abs))
    band.setAttribute('y',25-3*scale)
    band.setAttribute('height',6*scale)
    line.setAttribute('points',trace.map((value,i)=>2*i+','+(25-value*scale).toFixed(2)).join(' '))
  }
}

// Only the current card owns a simulation. Reuse the canvas/WebGL context
// across switches and cancel pending loads before instantiating a scene.
export function inlinePlayer(loadScene,onChange) {
  const canvas=document.createElement('canvas')
  let current

  function stop() {
    if (!current) return
    const {card,life}=current
    current=null
    life.abort()
    canvas.remove()
    card.article.classList.remove('running')
    card.status.textContent=''
    card.button.disabled=false
    card.close.hidden=true
    onChange()
  }

  async function start(card) {
    if (current?.card===card) {
      current.again?.()
      return
    }
    stop()
    const life=new AbortController(), {signal}=life
    const {article,project,button,close,status,art}=card
    current={card,life}
    button.disabled=true
    status.textContent='Loading simulation…'
    close.hidden=false
    onChange()
    function error(e) {
      if (signal.aborted) return
      stop()
      status.textContent='Could not start. Try opening the full demo.'
      console.error(e)
    }
    try {
      const scene=await loadScene(project,!!project.defaultPPO,()=>signal.aborted)
      if (!scene || signal.aborted) { scene?.release(); return }
      const {ctx,dt,release}=scene
      let cancelDrag,view,frame,observer
      signal.addEventListener('abort',()=>{
        cancelAnimationFrame(frame)
        observer?.disconnect()
        cancelDrag?.()
        view?.dispose()
        release()
      },{once:true})
      const live=await project.live(ctx)
      if (signal.aborted) return
      let trial=createTrial(project,{...ctx,live})
      const camera={...project.camera,borderless:true,height:project.camera.height*.87,...project.coverCamera}
      art.append(canvas)
      canvas.setAttribute('aria-label',project.title+' · '+(project.interaction?.hint ?? 'Drag to orbit'))
      article.classList.add('running')
      view=createViewer(canvas,ctx,{...project,camera,lineWidth:Math.min(2,project.lineWidth ?? 1.9)})
      let previous,bank=0,visible=true
      const panel=project.traceLabel && compare(card,ctx,live,()=>{
        cancelDrag?.()
        live.setNetwork(!live.network)
        live.reset()
        trial=createTrial(project,{...ctx,live})
        bank=0
        previous=null
        current.again(true)
      },signal)
      if (project.interaction) {
        cancelDrag=bindInteraction(canvas,view,project.interaction,live,
          ()=>live.phase!=='failed',()=>{trial.edit?.();panel?.begin(false)},signal)
      }
      const updateChart=trial.trace && tiltChart(card,trial.trace,signal)
      function display() {
        updateChart?.()
        panel?.draw()
        ctx.mj.mj_fwdPosition(ctx.model,ctx.data)
        view.draw(true,live.goal)
        const value=trial.read()
        if (status.textContent!==value) status.textContent=value
      }
      function animate(now) {
        if (signal.aborted) return
        try {
          if (visible && !document.hidden) {
            bank+=Math.min((now-(previous ?? now))/1000,.08)*(project.rate ?? 1)
            while (bank>=dt) {
              if (panel || live.phase!=='failed') trial.step()
              panel?.record()
              bank-=dt
            }
            display()
          }
          previous=now
          frame=requestAnimationFrame(animate)
        } catch(e) { error(e) }
      }
      observer=new IntersectionObserver(([entry])=>{
        visible=entry.isIntersecting
        if (!visible) cancelDrag?.()
        previous=null
      })
      observer.observe(art)
      document.addEventListener('visibilitychange',()=>{previous=null;cancelDrag?.()},{signal})
      current.again=(preset=false)=>{
        cancelDrag?.()
        trial.trigger()
        panel?.begin(preset)
        display()
        // If a visitor scrolled past the picture to reach the button, bring
        // the running simulation back on screen instead of pausing it offscreen.
        const rect=art.getBoundingClientRect()
        if (rect.bottom<rect.height/2 || rect.top>innerHeight-rect.height/2)
          article.scrollIntoView({block:'nearest'})
      }
      current.again(true)
      button.disabled=false
      frame=requestAnimationFrame(animate)
    } catch(e) { error(e) }
  }
  return {start,stop,get active(){return !!current}}
}
