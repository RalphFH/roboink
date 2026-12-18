// Mark contact onsets at MuJoCo's actual contact positions. Old steps fade
// by shrinking in world space. The meshes are never part of the simulation.
import * as T from 'three'
import { inkMaterial } from './ink.js'

export function footprints({mj,model,data},project,scene,renderer,firstId) {
  const human=project.configuration==='Humanoid'
  const feet=project.steps.map(name=>mj.mj_name2id(model,mj.mjtObj.mjOBJ_GEOM.value,name))
  const shape=new T.CylinderGeometry(1,1,.005,24).rotateX(Math.PI/2)
  const colors=['#5fdfc1','#ffcb46'].map((ink,i)=>inkMaterial({ink,stroke:.43},firstId+i,renderer.shared))
  const stamps=Array.from({length:24},()=>{
    const m=new T.Mesh(shape,colors[0])
    m.visible=false
    scene.add(m)
    return m
  })
  const planted=new Map()
  let cursor=0,previous=-1
  return {
    update(){
      const t=data.time
      if(t<previous || t-previous>.25) {
        planted.clear()
        for(const stamp of stamps)stamp.visible=false
      }
      previous=t
      const touched=new Set()
      const list=data.contact
      for(let i=0;i<data.ncon;i++){
        const c=list.get(i)
        const f=Math.max(feet.indexOf(c.geom1),feet.indexOf(c.geom2))
        if(f>=0 && c.frame[2]**2>.5) {
          touched.add(f)
          if(!planted.has(f)) {
            const m=stamps[cursor++%stamps.length]
            const id=feet[f],rot=9*id
            m.material=colors[f%2]
            m.position.fromArray(data.geom_xpos,3*id)
            m.position.z=c.pos[2]+.006
            m.rotation.z=Math.atan2(data.geom_xmat[rot+3],data.geom_xmat[rot])
            m.userData.time=t
            m.visible=true
          }
          planted.set(f,t)
        }
        c.delete()
      }
      list.delete()
      for(const [foot,time] of planted)if(!touched.has(foot)&&t-time>.065)planted.delete(foot)
      for(const m of stamps)if(m.visible) {
        const s=1-(t-m.userData.time)/(human?2.5:1.1)
        m.visible=s>0
        m.scale.set(s*(human?.093:.038),s*(human?.041:.038),1)
      }
    },
    dispose(){shape.dispose();colors.forEach(m=>m.dispose())},
  }
}

// An arrow visualizes the last force actually applied by the live controller.
// Draw it in the scene so it stays aligned when orbiting or zooming.
export function forceArrow({mj,model,data},project,scene,renderer,id) {
  const body=mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,project.forceTarget)
  const material=inkMaterial({ink:'#ff784f',stroke:1},id,renderer.shared)
  const arrow=new T.Group()
  const stem=new T.Mesh(new T.CylinderGeometry(.032,.032,.74,10),material)
  const tip=new T.Mesh(new T.ConeGeometry(.103,.28,14),material)
  stem.position.y=-.63
  tip.position.y=-.14
  arrow.add(stem,tip)
  scene.add(arrow)
  const axis=new T.Vector3(0,1,0), vector=new T.Vector3()
  let last=-10
  return {
    update(){
      const t=data.time
      if(t<last) last=-10
      vector.fromArray(data.xfrc_applied,6*body)
      const force=vector.length()
      if (force>.001) {
        last=t
        arrow.quaternion.setFromUnitVectors(axis,vector.normalize())
        arrow.position.fromArray(data.xpos,3*body).addScaledVector(vector,-.18)
        arrow.userData.length=Math.min(.84,.46+force*.003)
      }
      arrow.visible=t-last<.32
      if (arrow.visible) arrow.scale.setScalar(arrow.userData.length*Math.min(1,(.32-t+last)*5))
    },
    dispose(){stem.geometry.dispose();tip.geometry.dispose();material.dispose()},
  }
}
