import { clamp, controller, cell, style } from './common.js'

const length=1.15
function position(q) {
  return [q[1]+length*Math.sin(q[2])*Math.cos(q[3]),q[0]+length*Math.sin(q[3])]
}
const swing=q=>Math.acos(Math.min(1,Math.cos(q[2])*Math.cos(q[3])))*180/Math.PI

function createCrane(ctx) {
  const {mj,model,data}=ctx
  const id=mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,'cargo')
  return controller(ctx,act=>{
    let target,tick,pulse,side,drag,stable,phase,last,peak,plan
    function reset() {
      mj.mj_resetData(model,data)
      data.qpos.set([.33,-1.04,0,0])
      target=[1.05,-.36]
      tick=pulse=stable=last=peak=0
      side=1
      drag=null
      plan=null
      phase='Travelling'
      mj.mj_forward(model,data)
    }
    function restart() { stable=0; last=data.time; peak=0; phase='Recovering' }
    // Cycloidal position reference tuned for the nominal suspension.
    // Match position, speed and feedforward acceleration without observing swing.
    function track() {
      const q=data.qpos,v=data.qvel,period=4.6,kp=1600
      plan ??= {start:data.time,origin:[q[0],q[1]]}
      const u=Math.min(1,(data.time-plan.start)/period)
      const theta=2*Math.PI*u
      const x=u-Math.sin(theta)/(2*Math.PI)
      const speed=(1-Math.cos(theta))/period
      const accel=2*Math.PI*Math.sin(theta)/period**2
      for (let j=0;j<2;j++) {
        const mass=j===0?68:48
        const delta=target[1-j]-plan.origin[j]
        const feedback=kp*(plan.origin[j]+delta*x-q[j])+1.5*Math.sqrt(kp*mass)*(delta*speed-v[j])
        data.ctrl[j]=clamp(feedback+mass*delta*accel,j===0?260:190)
      }
    }
    function step() {
      const q=data.qpos,v=data.qvel
      if (tick++%10===0) {
        const x=q[1]-target[0], y=q[0]-target[1]
        const u=act([x,y,q[2],q[3],v[1],v[0],v[2],v[3]])
        if (u) {
          plan=null
          data.ctrl[0]=260*clamp(u[1],1)
          data.ctrl[1]=190*clamp(u[0],1)
        } else track()
      }
      const f=data.xfrc_applied.subarray(6*id,6*id+3)
      f.fill(0)
      if (drag) {
        const [x,y]=position(q)
        f[0]=clamp(370*(drag[0]-x)-48*(v[1]+length*v[2]),135)
        f[1]=clamp(370*(drag[1]-y)-48*(v[0]+length*v[3]),135)
      } else if (pulse>0) {
        f[0]=side*100
        f[1]=-side*80
        pulse--
      }
      mj.mj_step(model,data)
      const tilt=swing(q),[x,y]=position(q)
      const distance=Math.hypot(x-target[0],y-target[1])
      peak=Math.max(peak,tilt)
      const quiet=tilt<1.5 && distance<.04 && Math.hypot(v[0],v[1])<.08 && Math.hypot(v[2],v[3])<.075
      stable=quiet && !drag && !pulse ? stable+1 : 0
      phase=drag?'drag':tilt>52?'failed':stable>=175?'success':pulse?'Side load':distance>.32?'Travelling':'Settling'
    }
    return {
      reset,step,
      perturb(){ restart();side*=-1;pulse=72 },
      dragOrigin:()=>position(data.qpos),
      grab(x,y){if (!drag) restart();drag=[x,y];pulse=0},
      release(){drag=null;stable=0;last=data.time},
      get error(){return swing(data.qpos)},
      get goal(){return target},
      setGoal(x,y){plan=null;target=[clamp(x,1.24),clamp(y,.56)];restart()},
      get phase(){return phase},
      get readout(){
        const [x,y]=position(data.qpos)
        const state=phase==='success'?'Steady in '+(data.time-last-(stable-175)*.002).toFixed(2)+' s':phase==='drag'?'Pulling':phase
        return state+' · '+Math.round(Math.hypot(x-target[0],y-target[1])*1000)+' mm · Peak '+peak.toFixed(1)+'°'
      },
    }
  })
}
export const crane=cell({
  id:'crane',configuration:'Gantry crane',title:'Crane anti-sway',short:'Crane',pin:7,motion:'previews/hoist.webp',
  unit:'N',traceLabel:'Swing',traceUnit:'°',
  methods:['MLP','LQR imitation'],method:'MLP · Trolley force',baseline:'Path PD',
  action:'Push load',interveneAt:1.25,coverTime:1.12,live:createCrane,
  description:'Position a suspended 24 kg crate above the target and settle its swing.',
  prompt:'Push the hanging crate sideways or move the target. Can the crane stop the swing and still hit its mark?',
  detail:'A two-axis trolley carries a fixed-length sling. The MLP imitates a linear–quadratic controller. Path PD tracks a smooth 4.6 s route without swing feedback.',
  coverCamera:{height:3.55},
  camera:{eye:[2.2,-6.4,3.4],focus:[0,0,1.07],width:4.94,height:3.72},
  interaction:{draggable:info=>info.body==='cargo',surface:'floor',hint:'Drag the crate',goalHint:'Click the floor to move the target'},
  metric:({qpos:q})=>'Swing '+swing(q).toFixed(1)+'°',
  labels:{success:'On station',failed:'Excess swing'},
  style(info){return info.name==='floor'?{...style(info),mat:true,goalRadius:.265}:style(info)},
  policyInfo:{method:'LQR imitation',hz:50,inputs:['Offset X','Offset Y','Swing X','Swing Y','Speed X','Speed Y','Swing rate X','Swing rate Y'],
    output:'Drive X / Y · N',action:y=>[190*clamp(y[0],1),260*clamp(y[1],1)],script:'train_cells.py',
    about:'The network commands both trolley motors. The two suspended axes are passive. Path PD uses trolley position and speed plus a planned acceleration.'},
})
