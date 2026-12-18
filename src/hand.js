// Opposing three-link fingers keep the axes of both driven pads parallel
// to world Y. The other fingers fan out for clearance as the cube rises.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
const wrap = x => Math.atan2(Math.sin(x), Math.cos(x))
function ease(t) {
  t = clamp(t, 0, 1)
  return t*t*(3-2*t)
}

function finger(y, z) {
  const a=.046, b=.044, dy=y-.058+.025, dz=z+.008
  const elbow = Math.acos(clamp((dy*dy+dz*dz-a*a-b*b)/(2*a*b), -1, 1))
  const base = Math.atan2(dz,dy)-Math.atan2(b*Math.sin(elbow),a+b*Math.cos(elbow))
  return [base, elbow, Math.PI-base-elbow]
}

function pose(y,z,spin,open) {
  const main=[...finger(y,z),spin]
  const guard=[1.62-.36*open,1.34-.24*open,.68-.17*open]
  const spread=-.010+.460*open
  return [...main,...main,-spread,...guard,spread,...guard,
    .08-.12*open,1.25-.48*open,1.12-.41*open,.65-.27*open]
}

// hand.xml orders the twenty finger hinges before the free cube. Position
// starts at qpos[20], orientation at [23] and angular velocity at qvel[23].
function angle(q) {
  const [w,x,y,z]=q.subarray(23)
  return Math.atan2(2*(w*y+x*z),1-2*(y*y+z*z))
}

export function createHand({mj,model,data}) {
  const opt=model.opt, dt=opt.timestep, quarter=Math.PI/2
  opt.delete()
  let phase, start, target, turn, spin, grabStart, landing, stable, stalled
  function go(name) {
    phase=name
    start=data.time
    stable=stalled=0
  }
  function reset() {
    mj.mj_resetData(model,data)
    grabStart=null
    spin=turn=0
    target=quarter
    data.ctrl.set(pose(.048,.025,0,.24))
    data.qpos.set(data.ctrl)
    mj.mj_forward(model,data)
    go('Pinch')
  }
  function perturb() {
    target+=quarter
    if (phase==='success') go('Pinch')
  }
  function grab(x) {
    if (!Number.isFinite(x)) throw new RangeError('Invalid cube drag coordinate')
    if (!grabStart) {
      grabStart={x,angle:phase==='Lower'||phase==='Release' ? landing : turn}
      if (phase==='success') go('Pinch')
    }
    // Drag sets an angle command. Only the fingers can move the cube.
    target=grabStart.angle+clamp((x-grabStart.x)/.035,-2,2)*quarter
  }
  function release() {
    grabStart=null
    target=Math.round(target/quarter)*quarter
  }
  function step() {
    const q=data.qpos, t=data.time-start
    turn+=wrap(angle(q)-turn)
    let height=0, grip=1, open=1
    if (phase==='Pinch') {
      grip=ease(t/.35)
      // The index and ring fingers center the cube before passing it to the rollers.
      open=.24*(1-ease(data.time/.14))+ease((t-.15)/.32)
      if (t>.5) go('Lift')
    } else if (phase==='Lift') {
      height=ease(t/.46)
      if (t>.5 && q[22]>.057) go('Rotate')
      else if (t>.9) go('failed')
    } else if (phase==='Rotate') {
      height=1
      // Rate-limit the rollers and close the loop on cube angle and velocity.
      const error=target-turn, omega=data.qvel[24]
      spin+=dt*clamp(13*error-.25*omega,-3,3)
      stable=(!grabStart && Math.abs(error)<.01 && Math.abs(omega)<.1) ? stable+dt : 0
      stalled=Math.abs(error)>.08 && Math.abs(omega)<.1 ? stalled+dt : 0
      if (stable>.09) {
        landing=target
        go('Lower')
      } else if (stalled>.55 || q[22]<.048) go('failed')
    } else if (phase==='Lower') {
      height=1-ease(t/.46)
      if (t>.55) go('Release')
    } else if (phase==='Release') {
      grip=1-ease(t/.33)
      open=1-ease(t/.48)
      if (t>.58) {
        // Check the full quaternion at rest, including any tilt across the palm.
        const aligned=Math.abs(q[23]*Math.cos(landing/2)+q[25]*Math.sin(landing/2))
        if (aligned<Math.cos(.025) || Math.abs(q[22]-.025)>.001) go('failed')
        else go(grabStart || Math.abs(target-landing)>.01 ? 'Pinch' : 'success')
      }
    } else {
      open=grip=0
    }
    const z=.025+.042*height
    const dz=height*clamp(.45*(z-q[22]),-.003,.003)
    // On loss of grip hold the last actuator command until the next trial.
    if (phase!=='failed') data.ctrl.set(pose(.048-.0116*grip,z+dz,spin,open))
    mj.mj_step(model,data)
    if (q[22]<.014 && phase!=='failed') go('failed')
  }
  reset()
  return {
    reset,step,perturb,grab,release,
    dragOrigin:()=>Array.from(data.qpos.slice(20,23)),
    get target(){return target},
    get phase(){
      if (phase!=='Rotate') return phase
      const degrees=x=>Math.round(x*180/Math.PI)+'°'
      return degrees(turn)+' → '+degrees(target)
    }
  }
}

const faces = {citrine:'#ffce3e', indigo:'#9184ff', coral:'#ff684b',
  mint:'#51ebbc', azure:'#51baff', orchid:'#f179bf'}
export const handProject = {
  id:'hand', title:'In-hand rotation', short:'Hand',
  description:'Pinch, lift and turn a cube between two powered fingertips.',
  method:'IK · Pose feedback', detail:'The index and ring fingers center the cube. The thumb and middle finger turn it by friction, adjusting to its measured height and angle.',
  metric:({qpos})=>'Lift '+Math.max(0,Math.round(1000*(qpos[22]-.025)))+' mm',
  action:'Turn 90°', xml:'hand.xml', live:createHand,
  labels:{success:'Aligned',failed:'Lost grip'},
  camera:{eye:[-.31,-.49,.55],focus:[.008,-.015,.018],width:.30,height:.325},
  lineWidth:1.75,
  interaction:{
    draggable:info=>info.body==='cube', plane:'xz',
    hint:'Drag the cube sideways', goalHint:'Release to align',
  },
  style({name}) {
    if (faces[name]) return {ink:faces[name],solid:faces[name],region:name,round:.00035,stroke:.25}
    if (name==='core') return {ink:'#080c13',solid:'#192030',round:.002}
    if (name.startsWith('pin-')) return {ink:'#56697e',solid:'#39455c',region:name,stroke:.35}
    if (name.startsWith('pad-') || name==='wristband' || name.startsWith('mark-'))
      return {ink:'#5cf6cd',solid:'#41d9ad',round:.001}
    if (name.startsWith('wheel-') || name.startsWith('tip-') || name==='cuffcap')
      return {ink:'#202835',solid:'#233249'}
    if (name.startsWith('hinge-')) return {ink:'#111622',solid:'#53627b'}
    if (name==='socket') return {ink:'#45566e',solid:'#54657b',region:name,stroke:.48}
    if (name==='axle') return {ink:'#0b1018',solid:'#212a35',region:name,stroke:.5}
    if (name==='cuff') return {ink:'#0d1421',solid:'#dce5f2',region:name}
    if (name==='thenar' || name==='thumb-base') return {ink:'#171d2b',solid:'#707f95',region:'thumb mount'}
    if (name==='inlay') return {ink:'#1b2330',solid:'#404a60',round:.003}
    return {ink:'#090c13',solid:'#dae2ee',round:.006}
  }
}
