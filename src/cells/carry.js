import { cell,controller,clamp,ease } from './common.js'
import { ur5e,joints,drive } from './ur5e.js'

// Each wrist has its flange site and an added tool centre site.
const slip=data=>(data.site_xpos[5]+data.site_xpos[11])/2-data.qpos[14]
const offset=q=>Math.hypot(q[12],q[13]+.29)
const metric=({qpos:q})=>'To pallet '+Math.round(offset(q)*1000)+' mm'
const squeeze=a=>.0008+.0035*Math.max(0,Math.min(1,a))

function createCarry(ctx) {
  const {mj,model,data}=ctx
  const cargo=mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,'case')
  return controller(ctx,act=>{
    let phase,tick,drag,pulse,peak,grip,lost,previous,sliding
    function command(t,initial=false) {
      const close=ease((t-.16)/.53)-ease((t-3.94)/.52)
      const x=.259-(.072+grip)*close
      const y=.29-.58*ease((t-1.64)/1.52)
      const z=.108+.165*(ease((t-.82)/.82)-ease((t-3.16)/.78))
      const left=joints(-.74,0,-x,y,z)
      const right=joints(.74,0,x,y,z)
      if (initial) {
        data.qpos.set(left)
        data.qpos.set(right,6)
        data.ctrl.set(data.qpos.subarray(0,12))
      } else {
        drive(data,0,left)
        drive(data,6,right)
      }
    }
    function reset() {
      mj.mj_resetData(model,data)
      tick=peak=pulse=sliding=0
      lost=false
      drag=null
      phase='Closing'
      grip=squeeze(0)
      command(0,true)
      mj.mj_forward(model,data)
      previous=slip(data)
    }
    function step() {
      const t=data.time,q=data.qpos,v=data.qvel
      if (tick++%5===0) {
        const delta=slip(data)
        const u=act([clamp(delta,.02),clamp((delta-previous)*100,.32)])
        previous=delta
        grip=u?squeeze(u[0]):(ctx.fixedGrip ?? .0012)
      }
      command(t)
      const f=data.xfrc_applied.subarray(cargo*6,cargo*6+3)
      f.fill(0)
      if (drag) {
        f[0]=clamp(100*(drag[0]-q[12])-5*v[12],8)
        f[2]=clamp(270*(drag[1]-q[14])-6*v[14],135)
      } else if (pulse>0 && t>=.9) {f[2]=-27;pulse--}
      mj.mj_step(model,data)
      mj.mj_fwdPosition(model,data)
      // After release the tool-to-carton distance is no longer slip.
      sliding=t>.82 && t<3.94 ? Math.abs(slip(data)) : 0
      if (t>.82 && t<3.94) {
        peak=Math.max(peak,sliding)
        if (sliding>.062 || Math.abs(q[12])>.09) lost=true
      }
      const seated=offset(q)<.025 && Math.abs(q[14]-.108)<.005 &&
        Math.hypot(...v.subarray(12,15))<.03 && Math.abs(q[15])>.995
      phase=drag?'drag':lost?'failed':t<.82?'Closing':t<1.64?'Lifting':
        t<3.16?'Transferring':t<3.94?'Lowering':t<4.55?'Releasing':seated?'success':'failed'
    }
    return {
      reset,step,
      perturb() { if (data.time>3.94) reset(); pulse=120 },
      dragOrigin:()=>Array.from(data.qpos.slice(12,15)),
      grab(x,z){drag=[x,z];pulse=0},release(){drag=null},
      get error(){return sliding*1000},
      get squeeze(){return grip*1000},
      get phase(){return phase}, get peak(){return peak},
      get readout(){return (phase==='success'?'Delivered':phase==='failed'?(lost?'Dropped':'Off pallet'):phase==='drag'?'Pulling':phase)+' · Peak slip '+(1000*peak).toFixed(1)+' mm'},
    }
  })
}
export const carry=cell({
  ...ur5e,robot:'2 × UR5e',id:'carry',configuration:'Dual arm',title:'Carton transfer',short:'Transfer',pin:3,
  unit:'mm/pad',decimals:2,traceLabel:'Slip',traceUnit:'mm',
  methods:['MLP','Grip feedback','IK'],method:'MLP · Grip reflex',baseline:'Fixed grip',
  action:'Press down',interveneAt:2.13,coverTime:2.22,live:createCarry,metric,
  description:'Two UR5e arms press against a 1.35 kg carton and carry it across the gap using friction.',
  prompt:'Press the carton down in midair. Can both arms tighten their grip before it slips?',
  detail:'IK moves the arms along a shared route. The network changes how far each pad squeezes inward. The carton is a free body with no attachment.',
  camera:{eye:[.54,-2.8,1.53],focus:[0,0,.173],width:2.24,height:1.52},coverCamera:{height:1.39},
  labels:{failed:'Transfer failed',success:'Delivered'},
  interaction:{draggable:info=>info.body==='case',plane:'xz',hint:'Pull the carton down',goalHint:'Release to test grip'},
  policyInfo:{method:'Grip imitation',hz:100,inputs:['Vertical slip','Slip rate'],
    output:'Inward travel per pad · mm',action:y=>1000*squeeze(y[0]),script:'train_cells.py',
    about:'Measured slip and slip speed control squeeze during transport. Fixed grip uses 1.2 mm per pad. A stronger constant grip can also withstand the preset press.'},
})
