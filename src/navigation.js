// Inline marks keep the gallery usable offline and in a narrow iframe.
const marks = {
  juggle: '<path d="M5 28Q18 -4 35 28M5 28Q20 39 35 28" stroke="#838fa1" stroke-width="1.5" stroke-dasharray="1.5 4"/><circle cx="20" cy="10" r="5.7" fill="#ffd052"/><circle cx="8" cy="24" r="5.7" fill="#60facc"/><circle cx="32" cy="24" r="5.7" fill="#ff7752"/>',
  hand: '<path fill="#ffcf3d" d="m20 3 15 8-15 8-15-8Z"/><path fill="#ff7752" d="m4 13 15 8v16L4 29Z"/><path fill="#5ce5be" d="m36 13-15 8v16l15-8Z"/>',
  bridge: '<path d="M3 29l34 5M18 35l2-3 2 3" stroke="#8fa3b5" stroke-width="2.6"/><path d="m10 27 3-5-3-5h19l-3 5 2 7M19 17l4-11" stroke="#e4ebf1" stroke-width="2.5"/><rect x="8" y="15" width="23" height="6" rx="2" fill="#67e5c3"/><circle cx="23" cy="6" r="4.6" fill="#ff7951"/>',
  bowls: '<path fill="#4baffb" d="M4 22q1 12 16 12t16-12Z"/><path fill="#f67164" d="M4 16q1 12 16 12t16-12Z"/><path fill="#ffcb42" d="M4 10q1 12 16 12t16-12Z"/><ellipse fill="#ffec9f" cx="20" cy="10" rx="16" ry="4"/>',
  balance: '<path d="M4 34h32" stroke="#c5cbd6" stroke-width="2"/><rect x="11" y="26" width="18" height="6" rx="2" fill="#8693a1"/><path d="M20 27 26 8" stroke="#e6ecf1" stroke-width="3"/><circle cx="26" cy="8" r="6" fill="#fa805a"/>',
  push: '<ellipse cx="28" cy="12" rx="10" ry="5.5" fill="none" stroke="#62dcc1" stroke-width="1.7"/><path d="M12 16 22 11m-4 0 4 0-2 4" stroke="#acbac6" fill="none"/><path fill="#f0ae24" d="M3 23v6a11 5 0 0 0 22 0v-6"/><ellipse cx="14" cy="23" rx="11" ry="5" fill="#ffdc6b"/>',
  catch: '<path d="M2 15q11-20 23-3" fill="none" stroke="#aaa" stroke-dasharray="2 3" stroke-width="2"/><path fill="#41c9b6" d="M14 23h23l-3 10q-9 4-17 0Z"/><ellipse fill="#9ef5df" cx="25.5" cy="23" rx="11.5" ry="3"/><circle cx="25.5" cy="13" r="5" fill="#ff855d"/>',
}
export function createNavigation(projects,select) {
  const nav = document.getElementById('tasks')
  const buttons = projects.map((p,index) => {
    if (p.group || index===0) {
      const heading = document.createElement('div')
      heading.className = 'eyebrow'
      heading.textContent = p.group ?? 'Tasks'
      nav.append(heading)
    }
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
    return button
  })
  return (project,disabled=false) => {
    buttons.forEach((button,i)=>{
      button.disabled=disabled
      button.setAttribute('aria-pressed',String(projects[i]===project))
    })
  }
}
