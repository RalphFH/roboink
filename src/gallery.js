import { configurations, galleryItems, methodsFor } from './catalog.js'
import { inlinePlayer } from './inline.js'

const icons={
  Humanoid:'<circle cx="12" cy="4" r="2.3"/><path d="M4 14l3-6h10l3 6M9 8l1 6-3 8m8-14-1 6 3 8m-7-8h4"/>',
  'Gantry crane':'<path d="M2 21h4m12 0h4M4 20V5h16v15M2 3h20M9 6v2h6V6m-3 2v4m-4 3 4-3 4 3"/><rect x="7" y="15" width="10" height="5" rx="1"/>',
  All:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  'Single arm':'<path d="M2 21h10m-8 0 2-9m4-1 1 10M9 8l7-5 3 2-2 7m-3 2 1-3 5 1 1 3"/><circle cx="8" cy="10" r="2.6"/>',
  'Dual arm':'<path d="M1 21h7m-5 0 1-9m2 0 1 9M4 8l4-4 2 5m4 0 2-5 4 4m-2 4-1 9m4 0-1-9m-4 9h7"/><circle cx="5" cy="10" r="2"/><circle cx="19" cy="10" r="2"/>',
  'Dexterous hand':'<path d="M7 12V5a1.6 1.6 0 013.2 0v6-8a1.6 1.6 0 013.2 0v8-6.5a1.6 1.6 0 013.2 0v7-4a1.6 1.6 0 013.2 0V15a7 7 0 01-7 7h-1q-3 0-5-3l-4-6c-1-2 1.4-3.5 3-1.7L8 14"/>',
  Quadruped:'<path d="M3 7h14l4 2v4h-4m0-3v3H6l-3-3zM6 12l-3 4 2 5m4-8-2 4 2 4m6-8 3 3-2 5m-4-8 2 4-2 4M3 7 1 5"/>',
  'Cart–pole':'<path d="M2 21h20M12 14l3-8"/><rect x="6" y="14" width="12" height="5" rx="1.5"/><circle cx="16" cy="4" r="2.3"/>',
}
function icon(name) {
  return icons[name]?'<svg aria-hidden="true" viewBox="0 0 24 24">'+icons[name]+'</svg>':''
}

export function createGallery(projects,urlFor,loadScene) {
  const root=document.getElementById('gallery')
  const grid=root.querySelector('.tiles')
  const filters=root.querySelector('.filters')
  const methods=root.querySelector('select')
  const reduce=matchMedia('(prefers-reduced-motion: reduce)')
  const groups=configurations(projects)
  let selection='All',featured,hovered,items=[],position=0
  const cycle=document.createElement('div')
  cycle.className='cycle'
  cycle.innerHTML=`
    <button aria-label="Previous featured demo"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
    <span aria-live="polite"></span>
    <button aria-label="Next featured demo"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>`
  cycle.querySelectorAll('button').forEach((button,i)=>{
    button.onclick=()=>{
      const focused=button===document.activeElement
      update(false,(position+(i?1:-1)+items.length)%items.length)
      if (focused) button.focus({preventScroll:true})
    }
  })
  const player=inlinePlayer(loadScene,motion)
  const cards=new Map(projects.map(p=>{
    const article=document.createElement('article')
    article.className='tile'
    article.innerHTML=`
      <div class="art">
        <a class="preview" tabindex="-1" aria-hidden="true"></a>
        <button class="close-trial" hidden>×</button>
      </div>
      <div class="copy">
        <div class="kicker"><span></span><b></b></div>
        <h2><a></a></h2><p></p>
        <div class="actions"><a class="launch">Open demo <span aria-hidden="true">↗</span></a></div>
        <div class="result"></div>
      </div>`
    const find=sel=>article.querySelector(sel)
    const art=find('.art'), preview=find('.preview'), close=find('.close-trial')
    const status=find('.result')
    for (const a of article.querySelectorAll('a')) a.href='#'+p.id
    let image
    if (p.cover) {
      image=new Image()
      image.alt=''
      preview.append(image)
    } else preview.textContent=p.short ?? p.title
    find('.kicker span').textContent=[p.configuration ?? 'Other',p.robot].filter(Boolean).join(' · ')
    find('.kicker b').textContent=p.methods?.join(' + ') ?? p.method ?? ''
    find('h2 a').textContent=p.title
    find('p').textContent=p.prompt ?? p.description
    if (p.evidence) {
      const note=document.createElement('small')
      note.textContent=p.evidence
      find('p').after(note)
    }
    const card={article,project:p,image,status,art,close}
    article.addEventListener('pointerenter',e=>{
      if (e.pointerType==='mouse') {hovered=p;motion()}
    })
    article.addEventListener('pointerleave',()=>{
      if(hovered===p) {hovered=null;motion()}
    })
    if (p.trial) {
      const button=document.createElement('button')
      button.className='run'
      button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h5l3-9 4 18 3-9h5"/></svg>'
      button.append(p.trial.label)
      card.button=button
      button.onclick=()=>player.start(card)
      close.setAttribute('aria-label','Stop '+p.title)
      close.onclick=()=>{player.stop();button.focus()}
      if (p.trial.note) status.title=p.trial.note
      find('.actions').prepend(button)
    }
    return [p,card]
  }))
  const buttons=['All',...groups.keys()].map(name=>{
    const button=document.createElement('button')
    button.innerHTML=icon(name)
    button.append(name)
    button.onclick=()=>{
      if (selection===name) return
      selection=name
      update(true)
    }
    filters.append(button)
    return {name,button}
  })
  function motion() {
    for(const {image,project:p,article} of cards.values()) {
      if (!image || !article.isConnected) continue
      const active=(p===featured || p===hovered) && !root.hidden && !reduce.matches && !player.active
      const src=active && p.motion ? p.motion : p.cover
      if (image.dataset.active!==src) {
        image.dataset.active=src
        image.src=urlFor(src)
      }
    }
  }
  function update(regroup=false,next=0) {
    hovered=null
    player.stop()
    const pool=selection==='All'?projects:groups.get(selection)
    if (regroup) {
      const options=methodsFor(pool).filter(name=>galleryItems(pool,name).length<pool.length)
      methods.replaceChildren(new Option('All methods',''),...options.map(label=>new Option(label,label)))
      methods.parentElement.hidden=!options.length
    }
    for (const {name,button} of buttons) button.setAttribute('aria-pressed',String(name===selection))
    items=galleryItems(pool,methods.value)
    position=next
    featured=items[position]
    cycle.hidden=items.length<2
    cycle.querySelector('span').textContent=String(position+1).padStart(2,'0')+' / '+String(items.length).padStart(2,'0')
    cards.get(featured).article.querySelector('.copy').append(cycle)
    const ordered=[featured,...items.filter(p=>p!==featured)]
    grid.classList.toggle('pair',items.length===3 || items.length===2)
    grid.replaceChildren(...ordered.map(p=>{
      const {article}=cards.get(p)
      article.classList.toggle('featured',p===featured)
      article.classList.toggle('wide',items.length===2&&p!==featured)
      return article
    }))
    root.querySelector('output').textContent=items.length+(items.length===1?' demo':' demos')
    motion()
  }
  methods.onchange=()=>update()
  reduce.addEventListener('change',motion)
  update(true)
  return active=>{
    root.hidden=!active
    document.body.classList.toggle('browsing',active)
    if (active) document.title='RoboInk · Robot gallery'
    else player.stop()
    motion()
  }
}
