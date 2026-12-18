import { cell,controller,clamp,ease } from './common.js'
import { command,equipped } from './panda.js'

const start=[-.183,.034],nominal=[.065,-.17],base=[.348,.153]
const coaster=q=>[nominal[0]+q[15],nominal[1]+q[16]]
const distance=q=>Math.hypot(q[8]-coaster(q)[0],q[9]-coaster(q)[1])
const metric=({qpos:q})=>Math.round(distance(q)*1000)+' mm from center'

function createCoffee(ctx) {
  const {mj,model,data}=ctx
  return controller(ctx,act=>{
    let tracking=true
    let tick,phase,target,x,y,vx,vy,drag,next,lower,release,lift,landed
    function reset() {
      mj.mj_resetData(model,data)
      tick=next=vx=vy=landed=0
      phase='Reaching'
      drag=false
      target=[...nominal]
      lower=release=null
      lift=.15
      x=start[0]
      y=start[1]
      command(data,0,base,x,y,.238,.04,true)
      mj.mj_forward(model,data)
    }
    function move(a,b) {
      target=[Math.min(.16,Math.max(-.264,a)),Math.min(.003,Math.max(-.269,b))]
    }
    function step() {
      const t=data.time,q=data.qpos,v=data.qvel
      const [gx,gy]=coaster(q)
      const dx=gx-q[8],dy=gy-q[9]
      let off=Math.hypot(dx,dy)
      if (tick++%10===0) {
        const u=act([dx,dy,v[8],v[9]])
        tracking=!!u
        // Both controllers share pickup, acceleration bounds and release.
        // Only the learned transfer tracks a disturbed coaster.
        if(t>=1.94 && release==null) {
          const a=u?clamp(u[0],1):Math.tanh((nominal[0]-q[8]-.065*v[8])/.083)
          const b=u?clamp(u[1],1):Math.tanh((nominal[1]-q[9]-.065*v[9])/.083)
          vx+=clamp(.36*a-vx,.042)
          vy+=clamp(.36*b-vy,.042)
        }
      }
      if (!tracking) off=Math.hypot(nominal[0]-q[8],nominal[1]-q[9])
      if (t<1.94) lift=.15*(1-ease(t/.68)+ease((t-1.18)/.76))
      else if (release==null) {
        if (off>.019 || drag) lower=null
        if (off<.006 && !drag && Math.hypot(v[8],v[9])<.037) lower??=t
        const desired=lower==null ? .15 : .15-.143*ease((t-lower)/.67)
        lift+=clamp(desired-lift,.00054)
        // Lift clear before moving laterally if the target changes on descent.
        if(lift>.09 || lower!=null) {
          x=Math.max(-.29,Math.min(.18,x+.002*vx))
          y=Math.max(-.285,Math.min(.08,y+.002*vy))
        }
        if (lower!=null && t-lower>.78) release=t
      } else lift=.007+.134*ease((t-release-.28)/.63)
      const opening=t<.735 || release!=null ? .04 : .005
      command(data,0,base,x,y,.088+lift,opening)
      data.ctrl[7]=target[0]-nominal[0]
      data.ctrl[8]=target[1]-nominal[1]
      mj.mj_step(model,data)
      const onMat=distance(q)<.023 && Math.abs(q[10]-.0651)<.003 &&
        Math.hypot(...v.subarray(8,11))<.024 && Math.hypot(q[12],q[13])<.08
      landed=onMat && release!=null ? landed+1 : 0
      phase=drag?'drag':t<.735?'Reaching':t<1.18?'Grasping':t<1.94?'Lifting':
        release!=null?(t-release<.65?'Releasing':landed>=100?'success':'failed'):
        q[10]<.08 && lift>.095?'failed':lower!=null?'Setting down':'Tracking'
    }
    return {
      reset,step,
      perturb() {
        if (release!=null) reset()
        const [a,b]=[[-.173,-.202],[.108,-.108],[-.088,-.083]][next++%3]
        move(a,b)
      },
      grab(a,b){drag=true;move(a,b)},release(){drag=false},
      dragOrigin:()=>coaster(data.qpos),
      get phase(){return phase},
      get error(){return 1000*distance(data.qpos)},
      get readout(){return (phase==='success'?'Served':phase==='failed'?'Missed':phase==='drag'?'Moving coaster':phase)+' · '+metric(data)},
    }
  })
}
export const coffee=cell({
  ...equipped,id:'coffee',robot:'UR5e + Panda Hand',configuration:'Single arm',title:'Coffee break',short:'Coffee',pin:1,motion:'previews/serve.webp',
  methods:['MLP','Target tracking','IK'],method:'MLP · Target tracking',baseline:'Fixed target',
  unit:'mm/s',traceLabel:'Offset',traceUnit:'mm',
  action:'Slide coaster',interveneAt:2.41,coverTime:2.44,live:createCoffee,metric,delay:1.25,
  prompt:'Slide the coaster while the cup is in the air. Can the arm still land the cup in the center?',
  description:'A UR5e uses a Panda Hand to serve a cup of coffee on a sliding coaster.',
  detail:'The network steers the cup in XY. A shared sequence closes the fingers, lifts, lowers and releases. Fixed target always aims for the original spot.',
  camera:{eye:[-.79,-2.47,1.37],focus:[0,0,.213],width:1.45,height:1.33},coverCamera:{height:1.21},
  interaction:{draggable:info=>info.body==='coaster',hint:'Drag the mint coaster',goalHint:'Let go to set the cup down'},
  labels:{success:'Served',failed:'Missed'},
  policyInfo:{method:'Tracking imitation',hz:50,inputs:['Offset X','Offset Y','Cup speed X','Cup speed Y'],
    output:'Requested XY · mm/s',action:y=>[360*clamp(y[0],1),360*clamp(y[1],1)],script:'train_cells.py',
    about:'Target error and cup velocity steer the transfer. The output is gated outside transfer and limited in acceleration. The fingers hold the free cup by friction.'},
})
