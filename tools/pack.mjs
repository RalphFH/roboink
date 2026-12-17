// Produce a single file that can run straight from file://. Include only
// explicitly named scene assets. Do not recursively bundle the public folder.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { project } from '../src/project.js'

const dist = resolve('dist')
function read(path, encoding = 'utf8') {
  const file = resolve(dist,path)
  if (!file.startsWith(dist + sep)) throw new Error('Asset outside dist: ' + path)
  return readFileSync(file,encoding)
}
const folder = project.xml.slice(0,project.xml.lastIndexOf('/')+1)
const assets = (project.assets ?? []).map(path => folder + path)
const files = [project.xml, ...assets, project.recording, project.weights].filter(Boolean)
const wasm = readdirSync('dist/assets').find(path => /^mujoco-.*\.wasm$/.test(path))
if (!wasm) throw new Error('MuJoCo WASM asset missing. Run npm run build first.')
const bundle = {
  wasm: read('assets/' + wasm, 'base64'),
  files: Object.fromEntries(files.map(path => [path,read(path,'base64')])),
}
const html = read('index.html')
const jsTag = html.match(/<script type="module"[^>]* src="([^"]+)"><\/script>/)
const cssTag = html.match(/<link rel="stylesheet"[^>]* href="([^"]+)">/)
if (!jsTag || !cssTag) throw new Error('Expected a single Vite entry and stylesheet')
const legal = ['mujoco','three'].map(id => id+'\n'+read('licenses/'+id+'.txt')).join('\n')
const out = html
  .replaceAll('./mark.svg', 'data:image/svg+xml;base64,'+read('mark.svg','base64'))
  .replace(cssTag[0], () => '<style>'+read(cssTag[1])+'</style>')
  .replace(jsTag[0], () =>
    '<script type="text/plain" id="notices">'+legal+'</script>\n' +
    '<script type="application/json" id="bundle">'+JSON.stringify(bundle).replaceAll('<','\\u003c')+'</script>\n'+
    '<script type="module">'+read(jsTag[1]).replace(/<\/script/gi,'<\\/script')+'</script>')
mkdirSync('portable',{recursive:true})
writeFileSync('portable/RoboInk.html',out)
console.log('Saved portable/RoboInk.html ('+(Buffer.byteLength(out)/1e6).toFixed(1)+' MB)')
