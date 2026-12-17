import { compileMLP } from './policy.js'

// A planar two-link arm keeps the bowl level. Catch coordinates come from
// the exported regressor, evaluated independently on X and Y every 20 ms.
function ik(x, y) {
  const dx=x-.50, dy=y-.36
  const half=Math.acos(Math.min(1,Math.hypot(dx,dy)/1.10))
  return [Math.atan2(dy,dx)-half, 2*half]
}
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x))
const shots = [[1.36,-.30,3.04],[.86,.16,3.24],[1.72,.01,2.73],[1.09,-.45,2.8],[1.55,.15,2.98]]

export function createCatch({mj,model,data,weights}) {
  const predict = compileMLP(weights)
  const cup = mj.mj_name2id(model,mj.mjtObj.mjOBJ_BODY.value,'cup')
  let phase, tick, caught, launch, hand, tracking, shot=0, network=true
  function reset(n=0) {
    shot=n
    mj.mj_resetData(model,data)
    data.ctrl.set(ik(.025,-.065))
    data.qpos.set(data.ctrl)
    tick = caught = 0
    hand = null
    launch = shots[shot]
    tracking = true
    phase = 'Ready'
    mj.mj_forward(model,data)
  }
  function step() {
    const q=data.qpos, v=data.qvel
    if (phase==='Ready' && tick===220) {
      phase='Tracking'
      v.set(launch,2)
    }
    if (phase==='Ready' || hand) {
      // The launcher holds a free ball until release. The flight and contact
      // phases have no state overrides or attachment to the catching bowl.
      v.fill(0,2)
      data.qfrc_applied[4]=.07*9.81
      if (hand) q.set(hand,2)
    } else {
      data.qfrc_applied[4]=0
    }
    if (phase==='Tracking' && q[4]<.36 && v[4]<0) tracking=false
    if (network && phase==='Tracking' && tick%10===0 && tracking) {
      const estimate = i => predict([q[i],q[4],v[i],v[4]])[0]
      const target = ik(clamp(estimate(2),-.31,.47),clamp(estimate(3),-.30,.17))
      for(let j=0;j<2;j++) data.ctrl[j]+=clamp(target[j]-data.ctrl[j],-.068,.068)
    }
    mj.mj_step(model,data)
    if (phase==='Tracking') {
      const r=Math.hypot(q[2]-data.xpos[3*cup],q[3]-data.xpos[3*cup+1])
      caught = r<.09 && q[4]>.22 && q[4]<.27 && Math.abs(v[4])<.07 ? caught+1 : 0
      if (caught>=60) phase='success'
      else if (q[4]<.15 || tick>1150) phase='failed'
    }
    tick++
  }
  reset()
  return {
    step, reset, next(){ reset((shot+1)%shots.length) },
    get network(){ return network },
    setNetwork(value){ network=value; reset(shot) },
    get phase(){ return phase },
    dragOrigin(){ return Array.from(data.qpos.slice(2,5)) },
    grab(x,z) {
      hand=[clamp(x,-.41,.40),0,clamp(z,.44,1.02)]
      phase='drag'
    },
    release(){
      if (!hand) return
      data.qpos.set(hand,2)
      hand=null
      tick=caught=0; tracking=true
      data.qvel.fill(0,2)
      phase='Tracking'
    },
  }
}

export const catchProject = {
  id:'catch', title:'Ball catch', method:'MLP + IK',
  description:'A two-link arm predicts where the ball will land and moves its bowl underneath.',
  xml:'catch.xml', weights:'catch.json', live:createCatch,
  camera:{eye:[.39,-2.6,1.69],focus:[0,0,.325],width:1.94,height:1.54},
  lineWidth:2.15, repeat:true, rate:.5, delay:.67,
  action:'Next throw', trail:'ball',
  labels:{ success:'Caught',failed:'Missed' },
  interaction:{draggable:'ball',plane:'xz',hint:'Drag the ball',goalHint:'Release to drop'},
  style({name,body}) {
    if (name==='mat') return {mat:true,stroke:.47,round:.014,ink:'#101419',solid:'#263441'}
    if (name==='ball') return {ink:'#ff8451'}
    if (name==='rim') return {ink:'#a9ffed', region:name,profile:[[.119,-.004],[.134,-.004],[.134,.003],[.119,.003],[.119,-.004]]}
    if (name==='shell') return {ink:'#37c5b1',region:name,profile:[[.12,-.064],[.13,-.052],[.132,.06],[.119,.06],[.119,-.06],[.12,-.064]]}
    if (name==='floor') return {ink:'#145c58',region:name}
    if (name==='lip') return {ink:'#ff8451',region:name}
    if (name.endsWith('Hub') || name==='nozzle') return {ink:'#303942',solid:'#4a525d',region:name,stroke:.58}
    return {ink:body==='link2'?'#1b222c':'#101419',solid:'#bdcadb'}
  }
}
