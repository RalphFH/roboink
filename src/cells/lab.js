import { cell,controller,clamp,ease } from './common.js'
import { command,equipped } from './panda.js'

const opening=a=>.014*(1-Math.max(0,Math.min(1,a)))
const metric=({qpos:q})=>'To mat '+Math.round(1000*Math.hypot(q[16],q[17]+.222))+' mm'
// The rack handles are 190 mm either side of its centre. Include the
// measured roll when comparing each handle with its own fingertips.
function slip(data) {
  const q=data.qpos
  const tilt=.38*(q[20]*q[22]-q[19]*q[21])
  return [data.site_xpos[5]-q[18]+tilt-.024,data.site_xpos[11]-q[18]-tilt-.024]
}
function createLab(ctx) {
  const {mj,model,data}=ctx
  const id=mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,'rack')
  return controller(ctx,act=>{
    let phase,tick,drag,pulse,peak,grip,lost,previous,sliding
    function move(t,initial=false) {
      const y=.222-.444*ease((t-2.1)/1.22)
      const z=.089+.15*(1-ease(t/.68)+ease((t-1.37)/.7)-ease((t-3.35)/.8)+ease((t-4.58)/.61))
      const gap=t<.74 || t>4.24 ? .04 : grip
      command(data,0,[-.737,0],-.19,y,z,gap,initial)
      command(data,1,[.737,0],.19,y,z,gap,initial)
    }
    function reset() {
      mj.mj_resetData(model,data)
      tick=pulse=sliding=peak=previous=0
      lost=false
      drag=null
      phase='Reaching'
      grip=.014
      move(0,true)
      mj.mj_forward(model,data)
    }
    function step() {
      const t=data.time,q=data.qpos,v=data.qvel
      if (tick++%5===0) {
        const [l,r]=t>=1.23 && t<4.24?slip(data):[0,0]
        const mean=(l+r)*.5
        const u=act([clamp(l,.03),clamp(r,.03),clamp(100*(mean-previous),.21)])
        previous=mean
        grip=u?opening(u[0]):(ctx.fixedGrip??.014)
      }
      move(t)
      const f=data.xfrc_applied.subarray(id*6,id*6+3)
      f.fill(0)
      if (drag) {
        f[0]=clamp(9*(drag[0]-q[16])-v[16],1.5)
        f[2]=clamp(38*(drag[1]-q[18])-v[18],12)
      } else if (pulse>0 && t>1.5) {f[2]=-2.2;pulse--}
      mj.mj_step(model,data)
      mj.mj_fwdPosition(model,data)
      sliding=t>=1.37 && t<4.15?Math.max(0,...slip(data)):0
      peak=Math.max(peak,sliding)
      if (sliding>.043 || Math.abs(q[16])>.055) lost=true
      const seated=Math.hypot(q[16],q[17]+.222)<.022 && Math.abs(q[18]-.065)<.004 &&
        Math.hypot(...v.subarray(16,19))<.023 && Math.abs(q[19])>.995
      phase=drag?'drag':lost?'failed':t<.74?'Reaching':t<1.37?'Grasping':t<2.1?'Lifting':
        t<3.35?'Transferring':t<4.24?'Lowering':t<5.1?'Releasing':seated?'success':'failed'
    }
    return {
      reset,step,
      perturb(){if (data.time>4.15) reset();pulse=100},
      dragOrigin:()=>Array.from(data.qpos.slice(16,19)),
      grab(x,z){drag=[x,z];pulse=0},release(){drag=null},
      get error(){return 1000*sliding},get opening(){return grip*2000},
      get phase(){return phase},get peak(){return peak},
      get readout(){return (phase==='success'?'Delivered':phase==='failed'?'Lost grip':phase==='drag'?'Pulling':phase)+' · Peak slip '+(1000*peak).toFixed(1)+' mm'},
    }
  })
}
export const lab=cell({
  ...equipped,id:'lab',robot:'2 × UR5e + Panda Hand',configuration:'Dual arm',title:'Sample transfer',short:'Samples',pin:6,motion:'previews/lab-loop.webp',
  methods:['MLP','Grip feedback','IK'],method:'MLP · Grip reflex',baseline:'Fixed grip',
  unit:'mm',decimals:1,traceLabel:'Slip',traceUnit:'mm',
  action:'Press rack',interveneAt:2.56,coverTime:2.68,live:createLab,metric,
  prompt:'Pull the sample rack down. Can the grippers tighten in time to keep it level?',
  description:'Two UR5e arms grasp the handles of a sample rack with matching Panda Hands.',
  detail:'Each hand squeezes one handle. The MLP regulates the jaw command during the carry. Both arms follow a shared transfer path.',
  camera:{eye:[.55,-2.68,1.32],focus:[0,0,.213],width:2.17,height:1.39},coverCamera:{height:1.26},
  labels:{success:'Delivered',failed:'Lost grip'},
  interaction:{draggable:info=>info.body==='rack',plane:'xz',hint:'Pull the sample rack down',goalHint:'Release to test grip'},
  policyInfo:{method:'Grip imitation',hz:100,inputs:['Left slip','Right slip','Slip rate'],
    output:'Requested jaw gap · mm',action:y=>2000*opening(y[0]),script:'train_cells.py',
    about:'Smaller gap commands squeeze harder. Both grippers use the same command while carrying. The 28 mm baseline holds a constant target. Vials are fixed in the free rack.'},
})
