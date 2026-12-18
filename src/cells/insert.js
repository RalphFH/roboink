import { ur5e,joints,drive } from './ur5e.js'
import { cell,controller,clamp } from './common.js'

// Site 0 is the stock attachment_site. Site 1 is the end of the probe.
const tool=data=>data.site_xpos.subarray(3,6)
const socket=q=>[-.1+q[6],-.1+q[7]]
function offset(data) {
  const [x,y]=tool(data),[u,v]=socket(data.qpos)
  return [u-x,v-y,Math.hypot(u-x,v-y)]
}
const depth=data=>Math.max(0,Math.min(.060,.136-tool(data)[2]))
const metric=data=>(depth(data)*1000).toFixed(0)+' mm deep · '+(offset(data)[2]*1000).toFixed(1)+' mm offset'
function createInsert(ctx) {
  const {mj,model,data}=ctx
  const id=mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,'R_tool')
  return controller(ctx,act=>{
    let tick,shift,drag,phase,stable,peak,next,x,y,z,dz
    let target,axial,side
    const aim=()=>joints(.372,.241,x,y,z)
    function reset() {
      mj.mj_resetData(model,data)
      tick=stable=peak=next=0
      shift=[0,0]
      drag=false
      phase='Approach'
      x=-.1;y=-.1;z=.256;dz=-1
      axial=side=0
      target=aim()
      data.qpos.set(target)
      data.ctrl.set(target)
      mj.mj_forward(model,data)
    }
    function step() {
      const q=data.qpos
      const [dx,dy,d]=offset(data)
      const [tx,ty,tz]=tool(data)
      if (tick++%10===0) {
        const u=act([dx,dy,d,Math.min(45,axial),Math.min(45,side)])
        // The position-only baseline uses the original calibrated socket.
        const a=u ? clamp(u[0],1) : clamp((-.1-x)*55,1)
        const b=u ? clamp(u[1],1) : clamp((-.1-y)*55,1)
        dz=u ? clamp(u[2],1) : -1
        x=tx+clamp(x+.0038*a-tx,.005)
        y=ty+clamp(y+.0038*b-ty,.005)
        // Nominal seat is 76 mm above the table. Limit preload to 0.2 mm.
        z=Math.max(.0758,Math.min(.256,tz+clamp(z+.002*dz-tz,.004)))
        target=aim()
      }
      drive(data,0,target)
      data.ctrl.set(shift,6)
      mj.mj_step(model,data)
      mj.mj_rnePostConstraint(model,data)
      // World-frame contact wrench, excluding gravity and actuator torque.
      const f=data.cfrc_ext
      axial=Math.max(0,f[6*id+5])
      side=Math.hypot(f[6*id+3],f[6*id+4])
      peak=Math.max(peak,axial,side)
      mj.mj_fwdPosition(model,data)
      const speed=Math.abs(tool(data)[2]-tz)/.002
      stable=!drag && Math.hypot(q[6]-shift[0],q[7]-shift[1])<.001 &&
        offset(data)[2]<.0025 && depth(data)>.058 && speed<.015 ? stable+1:0
      phase=drag?'drag':stable>=120?'success':axial>25?'Contact limit':dz>.25?'Retracting':
        d>.003?(side>20?'Jammed':'Aligning'):tz>.138?'Approach':'Inserting'
    }
    function move(x,y) {
      shift=[clamp(x,.095),clamp(y,.095)]
      stable=peak=0
    }
    return {
      reset,step,
      perturb(){ const [x,y]=[[.056,-.042],[-.063,.052],[.042,.056],[-.034,-.024]][next++%4];move(x,y) },
      grab(x,y){drag=true;move(x+.1,y+.1)},release(){drag=false},
      dragOrigin:()=>socket(data.qpos),
      get error(){return Math.max(axial,side)},
      get phase(){return phase},
      get readout(){return (phase==='success'?'Seated':phase==='drag'?'Moving fixture':phase)+' · '+metric(data)},
      get peak(){return peak},
    }
  })
}
export const insert=cell({
  ...ur5e,robot:'UR5e',id:'insert',configuration:'Single arm',title:'Connector seating',short:'Insert',pin:2,
  unit:'mm/s',traceLabel:'Contact',traceUnit:'N',
  methods:['MLP','Force feedback','IK'],method:'MLP · Compliant insertion',baseline:'Fixed aim',
  action:'Shift socket',interveneAt:1.35,coverTime:.86,live:createInsert,metric,
  prompt:'Shift the blue socket mid-insertion. Watch the arm back out, realign and seat the probe.',
  description:'A Universal Robots UR5e seats a rectangular test probe in a movable connector fixture.',
  detail:'The network uses position error and simulated contact loads to command XYZ motion. Six-axis IK drives the UR5e. Fixed aim keeps the original alignment.',
  camera:{eye:[-.94,-2.5,1.37],focus:[0,0,.18],width:1.49,height:1.34},coverCamera:{height:1.25},
  interaction:{draggable:info=>info.body==='socket',hint:'Drag the socket',goalHint:'Release to seat the probe'},
  labels:{success:'Seated'},
  policyInfo:{method:'Servo imitation',hz:50,inputs:['Error X','Error Y','Offset','Axial load','Side load'],
    output:'Tool X / Y / Z · mm/s',action:y=>[190*clamp(y[0],1),190*clamp(y[1],1),100*clamp(y[2],1)],script:'train_cells.py',
    about:'Requested velocity before travel limits. Force estimates come from simulation constraints. The probe is a fixed tool on the wrist.'},
})
