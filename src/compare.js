import { observeMLP } from './policy.js'

// Each line comes from the active MuJoCo simulation. Keep one previous
// preset run for comparison, never overlay a hand-edited disturbance.
export function compare(card,ctx,live,retry,signal) {
  const {project:p,status}=card, info=p.policyInfo, {data,weights}=ctx
  const el=document.createElement('div')
  el.className='comparison'
  el.innerHTML=`
    <div class="drive"><span></span><button type="button"></button></div>
    <svg aria-hidden="true" viewBox="0 0 400 42" preserveAspectRatio="none">
      <path stroke="#39444f" d="M0 40H400M100 2V40M200 2V40M300 2V40"/>
      <polyline stroke="#ffcd57" stroke-dasharray="4 3"/>
      <polyline stroke="#69e1bf"/>
    </svg>
    <div class="axis"><span></span><span></span><span>0–4 s</span></div>`
  status.after(el)
  const button=el.querySelector('button')
  button.title='Restart from the same pose and apply the preset disturbance. Manual drags are not replayed.'
  const [command,label,legend]=el.querySelectorAll('span')
  const [dashed,line]=el.querySelectorAll('polyline')
  let sample,origin,run,reference,dirty
  observeMLP(weights,(_,out)=>{sample=info.action(out)})
  signal.addEventListener('abort',()=>{el.remove();observeMLP(weights,null)},{once:true})
  function begin(preset) {
    reference=preset && run?.preset ? run : null
    run={name:live.network?'MLP':p.baseline,preset,values:[]}
    origin=data.time
    record()
    button.textContent='Retry with '+(live.network?p.baseline:'MLP')
    legend.textContent=reference?'┄ '+reference.name:''
  }
  function record() {
    // Retain sub-frame impacts, even on a low refresh rate display.
    const t=data.time-origin
    if (!run || t<0 || t>4.00001) return
    const i=Math.ceil((t-1e-7)/.02)
    run.values[i]=Math.max(run.values[i]??0,live.error)
    dirty=true
  }
  function draw() {
    const name=live.network?'MLP · '+info.hz+' Hz':p.baseline
    const value=live.network && sample!=null?' · '+[].concat(sample).map(v=>v.toFixed(p.decimals??0).replace(/^-0$/, '0')).join(' / ')+' '+p.unit:''
    command.textContent=name+value
    if (!dirty) return
    dirty=false
    const peak=Math.max(0,...run.values)
    const max=Math.max(1,peak,...(reference?.values??[]))
    label.textContent=p.traceLabel+' · '+peak.toFixed(1)+(p.traceUnit==='°'?'':' ')+p.traceUnit+' peak'
    const points=r=>r?.values.map((v,i)=>2*i+','+(40-37*v/max).toFixed(2)).join(' ')??''
    dashed.setAttribute('points',points(reference))
    line.setAttribute('points',points(run))
  }
  button.onclick=()=>{
    sample=null
    retry()
  }
  return {begin,record,draw}
}
