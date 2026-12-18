import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { assetPaths, projects, resolveProject, validateGallery, configurations, galleryItems, methodsFor } from '../src/catalog.js'
import { compileMLP, observeMLP } from '../src/policy.js'

test('all shipped demo links resolve and their offline assets are present',()=>{
  assert.deepEqual(projects.map(p=>p.id),['coffee','lab','strike','ridge','hand','stride','crane'])
  for (const id of ['coffee','lab','strike','ridge','hand','stride','crane']) {
    assert.equal(resolveProject(id).id,id)
  }
  for (const project of projects) {
    for(const path of assetPaths(project)) {
      assert.ok(statSync(new URL('../public/'+path,import.meta.url)).size>0,path)
    }
    if(!project.policyInfo) continue
    const info=project.policyInfo
    const weights=JSON.parse(readFileSync(new URL('../public/'+project.weights,import.meta.url)))
    const action=info.action(compileMLP(weights)(info.inputs.map(()=>0)))
    assert.ok([].concat(action).every(Number.isFinite))
    if(info.script)assert.ok(statSync(new URL('../tools/'+info.script,import.meta.url)).isFile())
    else assert.ok(info.source.startsWith('https://github.com/google-deepmind/'))
  }
})

test('custom task, gallery and inspector metadata are validated',()=>{
  const p={title:'Custom',xml:'model.xml',camera:{},recording:'demo.json'}
  assert.doesNotThrow(()=>validateGallery([p]))
  assert.throws(()=>validateGallery([p,p]),/id/)
  assert.throws(()=>validateGallery([{...p,id:'a'},{...p,id:'a'}]),/duplicate/)
  assert.throws(()=>validateGallery([{...p,motion:'a.webp'}]),/cover/)
  assert.throws(()=>validateGallery([{...p,policyInfo:{}}]),/metadata/)
})

test('an inspector reads normalized inputs and cannot modify the live action',()=>{
  const spec={mean:[2,3],std:[2,4],layers:[{weight:[[3,-1]],bias:[1],activation:'linear'}]}
  const predict=compileMLP(spec)
  let count=0
  observeMLP(spec,(x,y)=>{
    count++
    assert.deepEqual([...x],[2,-1])
    assert.equal(y[0],8)
    x.fill(0)
    y.fill(0)
  })
  const obs=[6,-1]
  assert.equal(predict(obs)[0],8)
  assert.deepEqual(obs,[6,-1])
  observeMLP(spec,null)
  assert.equal(predict(obs)[0],8)
  assert.equal(count,1)
})

test('configuration is unique, methods overlap, pin order is independent of navigation',()=>{
  const groups=configurations(projects)
  const ids=items=>items.map(p=>p.id)
  assert.equal(groups.size,6)
  assert.deepEqual(ids(groups.get('Single arm')),['coffee'])
  assert.deepEqual(ids(groups.get('Dual arm')),['lab'])
  assert.deepEqual(ids(groups.get('Gantry crane')),['crane'])
  assert.deepEqual(ids(groups.get('Quadruped')),['strike','ridge'])
  assert.deepEqual(ids(groups.get('Humanoid')),['stride'])
  assert.deepEqual(ids(groups.get('Dexterous hand')),['hand'])
  assert.deepEqual(ids(galleryItems(projects)),['coffee','stride','strike','hand','ridge','lab','crane'])
  assert.deepEqual(ids(galleryItems(projects,'RL')),['stride','strike','ridge'])
  assert.deepEqual(ids(galleryItems(projects,'MLP')),['coffee','lab','crane'])
  assert.deepEqual(ids(galleryItems(projects,'IK')),['coffee','lab'])
  assert.deepEqual(ids(galleryItems(projects,'Target tracking')),['coffee'])
  assert.ok(methodsFor(projects).includes('AI policies'))
  for (const p of projects) {
    assert.ok(p.interaction.draggable && p.trial && p.live && p.motion)
    if(p.traceLabel) assert.ok(p.policyInfo && p.baseline)
    if(p.id==='hand') {
      assert.ok(assetPaths(p).includes('licenses/shadow.txt') && !p.policyInfo)
      continue
    }
    if(p.methods.includes('RL')){
      const shipped=assetPaths(p)
      assert.ok(shipped.includes('licenses/playground.txt'))
      assert.ok(shipped.includes('licenses/'+p.robot.split(' ')[1].toLowerCase()+'.txt'))
      assert.ok(shipped.every(path=>/^(walk|licenses|previews)\//.test(path)))
      continue
    }
    const shipped=assetPaths(p)
    assert.ok(shipped.every(path=>/^(?:cells|previews)\/(?:crane|coffee|lab|lab-loop|hoist|serve)\./.test(path) ||
      path==='licenses/ur5e.txt' || path.startsWith('cells/ur5e/assets/') ||
      path==='licenses/panda.txt' || path.startsWith('cells/panda/assets/')))
    if (p.id!=='crane') {
      assert.ok(shipped.includes('licenses/ur5e.txt') && shipped.includes('licenses/panda.txt'))
      assert.equal(shipped.filter(path=>path.startsWith('cells/panda/assets/')).length,8)
      assert.equal(shipped.filter(path=>path.endsWith('.msh.gz')).length,20)
    }
  }
  for (const group of groups.values()) {
    for (const m of methodsFor(group)) assert.ok(galleryItems(group,m).length)
  }
  assert.throws(()=>validateGallery([{...projects[0],pin:0}]),/pin/)
  assert.throws(()=>validateGallery([{...projects[0],configuration:[]}]),/configuration/)
  assert.throws(()=>validateGallery([{...projects[0],methods:'PPO'}]),/methods/)
  assert.throws(()=>validateGallery([{...projects[0],trial:{}}]),/trial/)
})
