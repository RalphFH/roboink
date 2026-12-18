import { project } from './project.js'

// Keep the original single-project API. A gallery is opt-in, and contains
// complete, independent projects. The first entry is the default task.
export const projects = project.tasks ?? [project]
export function resolveProject(key) {
  const alias={insert:'coffee',carry:'lab'}
  return projects.find(p=>p.id===key) ?? projects.find(p=>p.id===alias[key]) ?? projects[0]
}
export function assetPaths(p) {
  const folder = p.xml.slice(0,p.xml.lastIndexOf('/')+1)
  const data = (p.assets ?? []).map(path => folder + path)
  return [p.xml,...data,p.recording,p.weights,p.cover,p.motion,...(p.notices??[])].filter(Boolean)
}

export function validateGallery(items) {
  const ids=new Set()
  for(const p of items) {
    if (!p.xml || !p.title || !p.camera || !(p.live || p.recording))
      throw Error('Incomplete demo: '+p.id)
    if (items.length>1 && (!p.id || p.id==='gallery' || ids.has(p.id)))
      throw Error('Invalid or duplicate task id: '+p.id)
    ids.add(p.id)
    if (p.configuration!=null && (typeof p.configuration!=='string' || !p.configuration.trim()))
      throw Error('Invalid robot configuration: '+p.id)
    if (p.methods!=null && (!Array.isArray(p.methods) || p.methods.some(m=>typeof m!=='string' || !m.trim())))
      throw Error('Invalid control methods: '+p.id)
    if (p.pin!=null && (!Number.isInteger(p.pin) || p.pin<1))
      throw Error('Invalid pin order: '+p.id)
    if (p.trial && (!p.live || !p.trial.label || typeof p.trial.create!=='function' ||
        !Number.isFinite(p.trial.start ?? 0) || (p.trial.start ?? 0)<0))
      throw Error('A quick trial needs a live controller: '+p.id)
    if (p.motion && !p.cover) throw Error('Motion preview needs a cover: '+p.id)
    if (p.policyInfo && (!p.weights || !p.policyInfo.inputs?.length ||
        !(p.policyInfo.hz>0) || typeof p.policyInfo.action!=='function'))
      throw Error('Incomplete policy metadata: '+p.id)
  }
}
validateGallery(projects)

// A robot has one configuration, but may combine several control methods.
// Keep the declaration order for navigation, and rank pins within a filter.
export function configurations(items) {
  const groups = new Map()
  for (const item of items) {
    const label=item.configuration ?? 'Other'
    if (!groups.has(label)) groups.set(label,[])
    groups.get(label).push(item)
  }
  return groups
}

export function methodsFor(items) {
  const names=new Set(items.flatMap(p=>p.methods ?? []))
  return [...(items.some(p=>p.policyInfo) && items.some(p=>!p.policyInfo)?['AI policies']:[]),...names]
}

export function galleryItems(items,method) {
  return items.filter(p=>!method || (method==='AI policies' ? !!p.policyInfo : p.methods?.includes(method)))
    .sort((a,b)=>(a.pin ?? Infinity)-(b.pin ?? Infinity))
}
