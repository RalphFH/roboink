import { initial, meshes, poses } from './shadow_motion.js'

const clip = (x, bound) => Math.min(bound,Math.max(-bound,x))
const rad = Math.PI/180

// Undo wrist yaw and pitch. A good turn aligns the whole cube with
// Ry(-90°) in palm axes, even if the hand itself is moving.
export function cubePose(q) {
  const a=q[0], b=q[1]
  const c=Math.cos(a/2), s=Math.sin(a/2)
  const w=q[27]*c-q[30]*s, y=q[29]*c+q[28]*s
  const dot=w*Math.cos(b/2+Math.PI/4)-y*Math.sin(b/2+Math.PI/4)
  const roll=-2*Math.atan2(y,w)-b
  const dx=q[24]-.21301, z=q[26]-.01
  const along=dx*Math.cos(a)-q[25]*Math.sin(a)
  return {
    roll:Math.atan2(Math.sin(roll),Math.cos(roll)),
    error:2*Math.acos(Math.min(1,Math.abs(dot))),
    x:(along-.034)*Math.cos(b)+z*Math.sin(b),
    y:dx*Math.sin(a)+q[25]*Math.cos(a),
    z:z*Math.cos(b)-(along-.034)*Math.sin(b),
  }
}

export function createHand({mj,model,data}) {
  const body = name => mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,name)
  const cube = body('cube')
  const pads = ['rh_thdistal','rh_mfdistal','rh_rfdistal'].map(body)
  let tick, phase, gripAt, stable, pulse, sign, pull, grip
  // Check the actual manifold, including the thumb in opposition.
  function contacts() {
    const list = data.contact
    let mask=0
    for (let i=0;i<data.ncon;i++) {
      const c = list.get(i)
      const a=model.geom_bodyid[c.geom1], b=model.geom_bodyid[c.geom2]
      c.delete()
      const j=pads.indexOf(a===cube?b:b===cube?a:-1)
      if (j>=0) mask |= 1<<j
    }
    list.delete()
    return mask
  }
  function reset() {
    mj.mj_resetData(model,data)
    data.qpos.set(initial)
    data.ctrl.set(poses[0])
    tick=stable=pulse=0
    grip=0
    sign=1
    gripAt=null
    pull=null
    phase='Cradle'
    mj.mj_forward(model,data)
  }

  function blend(u,a,b,t) {
    const s=t*t*(3-2*t)
    for (let i=0;i<u.length;i++) u[i]=poses[a][i]*(1-s)+poses[b][i]*s
  }

  function control(p,u,v) {
    const step=tick-160
    if (step<0) return
    if (step<345) {
      const i=Math.floor(step/115)
      blend(u,i,i+1,((step%115)+1)/115)
      phase=i===0?'Curl':'Roll'
      // Correct lateral drift and undershoot with the two flexors and wrist.
      const deviation=clip(p.y*22,.09)*Math.sin(Math.PI*step/345)
      u[10]-=deviation
      u[13]+=deviation
      if (step>150 && step<265) {
        const lag=clip((step-150)/115,1)
        const assist=clip((.31+.90*lag-p.roll)*.22,.08)*Math.sin(Math.PI*lag)
        u[1]+=assist
        u[11]+=assist
        u[14]+=assist
      }
      return
    }
    // Wait for the block to tip over the edge before regrasping.
    if (gripAt==null && p.roll>68*rad && p.x<.084) gripAt=tick
    if (gripAt==null) {
      phase='Roll'
      const assist=Math.min(.25,(step-345)*.002)
      u[1]=poses[3][1]+assist
      u[11]=poses[3][11]+assist
      u[14]=poses[3][14]+assist
      if (step>515) phase='failed'
      return
    }
    const t=Math.min(1,(tick-gripAt+1)/210)
    blend(u,3,4,t)
    u[2]+=t*clip((p.x-.055)*7,.09)
    u[4]+=t*clip((p.y-.003)*5,.045)
    phase=t<1?'Regrasp':'Hold'
    if (t===1) {
      if (tick%5===0) grip=contacts()
      const secure=grip===7 && p.error<8*rad && p.x>.039 && p.x<.075 && Math.abs(p.y)<.017 &&
        p.z>.03 && p.z<.047 && Math.hypot(...v.subarray(24,27))<.01 &&
        Math.hypot(...v.subarray(27,30))<.2 && data.qfrc_constraint[26]>.25
      stable=secure?stable+1:0
      if (stable>=100 && !pull) phase='success'
      else if (tick-gripAt>570 && !pull && !stable) phase='failed'
    }
  }
  function step() {
    // A second MjData can grow WASM memory and detach previous views.
    const q=data.qpos, v=data.qvel
    const p=cubePose(q)
    if (p.z<-.02 || Math.abs(p.y)>.09 || p.x>.2) phase='failed'
    if (phase!=='failed') control(p,data.ctrl,v)
    // Only an explicit interaction applies external force to the free body.
    const f=data.qfrc_applied
    f[24]=pull?clip(28*(pull.x-q[24])-1.1*v[24],1.3):0
    f[25]=pull?clip(28*(pull.y-q[25])-1.1*v[25],1.3):pulse>0 ? .19*sign : 0
    if (pulse>0) --pulse
    mj.mj_step(model,data)
    tick++
  }
  reset()
  return {
    reset,step,
    perturb(direction) {
      if (pulse) return
      pulse=10
      sign=direction===1 || direction===-1 ? direction : -sign
    },
    dragOrigin:()=>Array.from(data.qpos.slice(24,27)),
    grab(x,y) { if (Number.isFinite(x+y)) pull={x,y} },
    release() { pull=null },
    get grip() { return grip },
    get phase() { return pull?'drag':phase },
  }
}

const faces={citrine:'#ffce3e',indigo:'#8976fc',coral:'#ff684b',mint:'#51ebbc',azure:'#51baff',orchid:'#eb79ae'}
export const handProject={
  id:'hand', title:'Shadow Hand', short:'Hand', xml:'shadow/hand.xml', assets:meshes,
  description:'Roll a free cube across the palm, then close three fingertips around its new face.',
  method:'Trajectory + pose feedback', detail:'20 actuators drive 24 joints. Optimized references adapt to simulated cube pose. A turn counts when three fingers hold the cube within 8° of its target for 0.2 s.',
  live:createHand, rate:.5, autoPerturb:false, repeat:true, delay:1.1,
  metric:({qpos})=>'Target error '+Math.round(cubePose(qpos).error/rad)+'°',
  action:'Nudge', labels:{success:'Secured',failed:'Missed turn'},
  coverCamera:{focus:[.279,0,.039],width:.366,height:.238}, coverTime:.798,
  camera:{eye:[.03,-.52,.76],focus:[.302,0,.045],width:.36,height:.29},
  lineWidth:1.9,
  interaction:{draggable:info=>info.body==='cube', hint:'Pull the cube',goalHint:'Release to test the grip'},
  style({name,body,group,rgba}) {
    if (group===3) return {hidden:true}
    if (faces[name]) return {ink:faces[name],solid:faces[name],region:name,round:.00035,stroke:.22}
    if (name==='core') return {ink:'#080c13',solid:'#192030',round:.002}
    const tip=body.endsWith('distal'), metal=rgba[0]>.6
    return {machined:true,region:body,stroke:tip ? 1 : .88,
      ink:tip?'#14191b':'#090a0b',solid:tip?'#435765':metal?'#99adbf':'#d3dce4'}
  },
}
