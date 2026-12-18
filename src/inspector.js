import cellTraining from '../tools/train_cells.py?raw'
import { observeMLP } from './policy.js'

const $=id=>document.getElementById(id)
const format=n=>Number(n).toFixed(3)

export function inspect(project,{weights,data},signal) {
  const info=project.policyInfo
  const panel=$('policy'), toggle=$('inspect')
  toggle.hidden=!info
  panel.hidden=true
  toggle.setAttribute('aria-expanded','false')
  if (!info) return null
  const widths=[weights.layers[0].cols ?? weights.layers[0].weight[0].length,...weights.layers.map(l=>l.rows ?? l.weight.length)]
  if (widths[0]!==info.inputs.length) throw Error('Policy input labels differ from weight dimensions')
  $('policy-kind').textContent=info.method+'  /  '+info.hz+' Hz'
  $('architecture').textContent=widths.join(' → ')
  $('about-policy').textContent=info.about
  $('out-label').textContent=info.output
  $('train-link').hidden=!info.script && !info.source
  const source=$('model-link')
  source.hidden=!project.modelSource
  if (project.modelSource) {
    source.href=project.modelSource
    source.textContent=(project.handSource?'UR5e':project.robot)+' · MuJoCo Menagerie ↗'
  }
  const hand=$('hand-link')
  hand.hidden=!project.handSource
  if (project.handSource) {
    hand.href=project.handSource
    hand.textContent='Panda Hand · MuJoCo Menagerie ↗'
  }
  const link=$('train-link')
  if(info.source){
    link.removeAttribute('download')
    link.href=info.source
    link.textContent='Original policy and inference code ↗'
  } else if (info.script==='train_cells.py') {
    const url=URL.createObjectURL(new Blob([cellTraining],{type:'text/plain'}))
    link.href=url
    link.download=info.script
    link.textContent='Training code ↓'
    signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true})
  } else if (info.script) {
    link.removeAttribute('download')
    link.textContent='Training code ↗'
    link.href='https://github.com/RalphFH/roboink/blob/main/tools/'+info.script
  }
  const seed=weights.seed ?? info.seed
  $('training').textContent=[
    (new Blob([JSON.stringify(weights)]).size/1024).toFixed(1)+' KiB JSON',
    seed==null?null:'Seed '+seed,
    weights.steps?weights.steps.toLocaleString('en-US')+' decisions':null,
  ].filter(Boolean).join(' · ')
  const indices=info.summary ?? info.inputs.map((_,i)=>i)
  const rows=indices.map(index=>{
    const name=info.inputs[index]
    const row=document.createElement('div')
    row.innerHTML='<span></span><i></i><b></b>'
    row.firstChild.textContent=name
    return row
  })
  $('signals').replaceChildren(...rows)
  const bars=info.summary && document.createElement('div')
  if(bars) {
    bars.className='actuators'
    for(let i=0;i<widths.at(-1);i++)bars.append(document.createElement('i'))
    $('out-value').replaceChildren(bars)
  } else $('out-value').replaceChildren()
  let sample
  observeMLP(weights,(input,output)=>{ sample={input,output,time:data.time} })
  function visible(show) {
    panel.hidden=!show
    toggle.setAttribute('aria-expanded',String(show))
    if (show) $('close-policy').focus()
  }
  toggle.onclick=()=>visible(panel.hidden)
  $('close-policy').onclick=()=>{visible(false);toggle.focus()}
  window.addEventListener('keydown',e=>{
    if (e.key==='Escape' && !panel.hidden) $('close-policy').click()
  },{signal})
  signal.addEventListener('abort',()=>{visible(false);observeMLP(weights,null)})
  return {
    clear() { sample=null },
    draw(enabled,replay) {
      if (panel.hidden) return
      const state=replay?'Replay · poses only':!enabled?'Network off':!sample?'Awaiting inference':
        data.time-sample.time>2/info.hz?'Last inputs':'Live inputs'
      const use=enabled && !replay && sample
      $('signal-status').textContent=state+(use?' · normalized':'')
      rows.forEach((row,i)=>{
        const n=use?sample.input[indices[i]]:0
        row.children[1].style.setProperty('--amount',Math.min(50,Math.abs(n)*22)+'%')
        row.children[1].classList.toggle('negative',n<0)
        row.lastChild.textContent=use?format(n):'—'
      })
      if (bars) {
        const actions=use && info.action(sample.output)
        for(const [i,bar] of Array.from(bars.children).entries()) {
          const a=actions?actions[i]:0
          bar.style.setProperty('--value',Math.abs(a)*100+'%')
          bar.classList.toggle('negative',a<0)
          bar.title='Joint '+(i+1)+' · '+format(a)+' rad'
        }
      } else $('out-value').textContent=use?[].concat(info.action(sample.output)).map(format).join(' / '):'—'
    },
  }
}
