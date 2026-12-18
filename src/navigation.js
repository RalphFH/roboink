import { configurations } from './catalog.js'

// Inline marks keep the gallery usable offline and in a narrow iframe.
const marks = {
  stride:'<circle fill="#f4f8fb" cx="23" cy="6" r="4"/><path d="M8 18l6-7 9 3 6 9 6-4m-13-5-5 10 9 5 3 8m-12-13L6 35" stroke="#83ebcf" stroke-width="4"/>',
  strike:'<circle fill="#ffce3e" cx="20" cy="20" r="16"/><path fill="#272014" d="M20 13l7 5-3 8h-9l-2-8zm-13-3 5-4 1 6-7 4zm27 1 1 6-7-6 1-4zM15 35l5-5 6 5z"/>',
  ridge:'<path d="M3 34h10v-6h13v-6h11" stroke="#8bdac8" stroke-width="3"/><path d="M3 8l24-3 9 5-5 5-4-4-8 3L8 14l3 5-6 6m20-13-3 6 5 1" stroke="#e5eaf4" stroke-width="3.6"/>',
  hand:'<path d="M20 2 36 11 20 20 4 11Z" fill="#ffca49"/><path d="M3 13 19 22V39L3 29Z" fill="#9880ff"/><path d="M21 22 37 13V29L21 39Z" fill="#f5737d"/>',
  crane: '<path d="M5 35V7h30v28M2 7h36" stroke="#a2adb7" stroke-width="2.5"/><path d="M12 25 20 10l8 15" stroke="#c5cada"/><rect x="10" y="23" width="20" height="12" rx="2" fill="#ffcc4d"/><rect x="13" y="4" width="14" height="7" rx="1.5" fill="#8ca0ae"/>',
  coffee:'<ellipse cx="20" cy="33" rx="17" ry="5" fill="#35c8ae"/><path d="M9 10h22l-2 22H11Z" fill="#fff3cf"/><path d="M10 15h20v12H10z" fill="#ffba39"/><circle cx="20" cy="21" r="4" fill="#fff3cf"/><rect x="7" y="5" width="26" height="6" rx="2" fill="#946e59"/>',
  lab:'<path d="M8 9v20m12-20v20M32 9v20" stroke="#cae4fb" stroke-width="6"/><path d="M4 7h8" stroke="#ef7564" stroke-width="6"/><path d="M16 7h8" stroke="#56dfbd" stroke-width="6"/><path d="M28 7h8" stroke="#e0b6ff" stroke-width="6"/><path d="M2 21h36v13H2Z" fill="#6cb3e1"/>',
}
export function createNavigation(projects,select) {
  const nav = document.getElementById('tasks')
  const buttons = new Map()
  for (const [label,items] of configurations(projects)) {
    const heading = document.createElement('div')
    heading.className = 'eyebrow'
    heading.textContent = label
    nav.append(heading)
    for (const p of items) addButton(p)
  }
  function addButton(p) {
    const button=document.createElement('button')
    button.type='button'
    button.setAttribute('aria-label',p.title)
    const mark=marks[p.id]
    if(mark) button.innerHTML='<svg viewBox="0 0 40 40" aria-hidden="true">'+mark+'</svg>'
    const label=document.createElement('span')
    label.className='task-name'
    label.textContent=p.title
    const mobile=document.createElement('span')
    mobile.className='short'
    mobile.textContent=p.short ?? p.title
    button.append(label,mobile)
    button.onclick=()=>select(p)
    nav.append(button)
    buttons.set(p,button)
  }
  return (project,disabled=false) => {
    buttons.forEach((button,p)=>{
      button.disabled=disabled
      button.setAttribute('aria-pressed',String(p===project))
    })
  }
}
