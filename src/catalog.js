import { project } from './project.js'

// Keep the original single-project API. A gallery is opt-in, and contains
// complete, independent projects. The first entry is the default task.
export const projects = project.tasks ?? [project]
export function resolveProject(key) {
  return projects.find(p => p.id === key) ?? projects[0]
}
export function assetPaths(p) {
  const folder = p.xml.slice(0,p.xml.lastIndexOf('/')+1)
  const data = (p.assets ?? []).map(path => folder + path)
  return [p.xml,...data,p.recording,p.weights].filter(Boolean)
}
