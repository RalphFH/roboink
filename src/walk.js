// Policy observations and joint order match the sim2sim examples from
// MuJoCo Playground. See tools/vendor/playground for the pinned revisions.
import { compileMLP } from './policy.js'
import { robots } from './walk_assets.js'

const limit=(x,m)=>Math.max(-m,Math.min(m,x))
const yaw=q=>Math.atan2(2*(q[3]*q[6]+q[4]*q[5]),1-2*(q[5]**2+q[6]**2))
const tilt=q=>Math.acos(limit(1-2*(q[4]**2+q[5]**2),1))
const playground='https://github.com/google-deepmind/mujoco_playground/tree/ed49b250021e827ef1bb296e66df6b1e80b2794f/rss2025/mujoco_playground/experimental/sim2sim'
const menagerie='https://github.com/google-deepmind/mujoco_menagerie/tree/c78175e250ba36b0c131b8886bdce64eb77bb22a/unitree_'

function walker(id,{mj,model,data,weights}) {
  const human=id==='stride', soccer=id==='strike'
  const {home}=robots[human?'g1':'go1']
  const policy=compileMLP(weights)
  const n=model.nu, previous=new Float64Array(n)
  if (home.length!==n+7) throw Error('Unexpected actuator count')
  const index=(kind,key)=>{
    const i=mj.mj_name2id(model,mj.mjtObj['mjOBJ_'+kind].value,key)
    if (i<0) throw Error('Missing '+key)
    return i
  }
  const sensor=key=>model.sensor_adr[index('SENSOR',key)]
  const speed=sensor(human?'local_linvel_pelvis':'local_linvel')
  const gyro=sensor(human?'gyro_pelvis':'gyro')
  const up=9*index('SITE',human?'imu_in_pelvis':'imu')
  const body=index('BODY',human?'torso_link':'trunk')
  const ball=soccer?index('BODY','ball'):null
  const decimation=human?10:5
  let tick,phase,sign,pulse,drag,goal,lastCommand,peak,arrived,terminal
  function reset() {
    mj.mj_resetData(model,data)
    data.qpos.set(home)
    data.qpos[0]=soccer?-1.31:-1.53
    data.ctrl.set(home.slice(7))
    previous.fill(0)
    tick=pulse=peak=arrived=0
    terminal=null
    sign=1
    phase='Starting'
    drag=null
    goal=[soccer?1.51:1.54,0]
    lastCommand=[0,0,0]
    mj.mj_forward(model,data)
  }
  function command(q) {
    // The waypoint planner selects a body-frame velocity, never a root pose.
    let dx=goal[0]-q[0],dy=goal[1]-q[1],angle=yaw(q)
    if (soccer) {
      const heading=Math.atan2(-q[20],Math.max(.15,goal[0]-q[19]))
      dx=q[19]-q[0]-.32*Math.cos(heading)
      dy=q[20]-q[1]-.32*Math.sin(heading)
      const desired=limit(heading,.6)
      return [limit(dx*1.9+.68,1.1),limit(dy*3-angle*.6,.6),limit((desired-angle)*3,1.1)]
    }
    const vx=limit(1.55*dx,human?.85:1.05),vy=limit(1.85*dy,human?.42:.6)
    return [vx*Math.cos(angle)+vy*Math.sin(angle),vy*Math.cos(angle)-vx*Math.sin(angle),limit(-angle*2,.9)]
  }
  function infer() {
    mj.mj_forward(model,data)
    const s=data.sensordata,q=data.qpos,v=data.qvel,m=data.site_xmat
    const obs=[...s.subarray(speed,speed+3),...s.subarray(gyro,gyro+3),-m[up+6],-m[up+7],-m[up+8]]
    lastCommand=command(q)
    if (human) obs.push(...lastCommand)
    for(let j=0;j<n;j++) obs.push(q[7+j]-home[7+j])
    obs.push(...v.subarray(6,6+n),...previous)
    if (human) {
      const a=2*Math.PI*1.5*data.time
      obs.push(Math.cos(a),-Math.cos(a),Math.sin(a),-Math.sin(a))
    } else obs.push(...lastCommand)
    previous.set(policy(obs))
    const u=data.ctrl
    for(let i=0;i<n;i++) u[i]=home[7+i]+previous[i]*.5
  }
  function step() {
    // Foot-only locomotion models have no torso–floor collision. Stop a
    // fallen rollout before it can pass through the floor.
    if (terminal) {data.xfrc_applied.fill(0);return}
    if (tick++%decimation===0) infer()
    const f=data.xfrc_applied
    f.fill(0)
    if (drag) {
      const q=data.qpos,v=data.qvel,j=soccer?19:0,k=soccer?18:0
      const gain=soccer?22:human?490:200,damping=soccer?2:human?40:13
      for(let a=0;a<2;a++) f[6*(soccer?ball:body)+a]=limit(
        (drag[a]-q[j+a])*gain-v[k+a]*damping,soccer?8:human?185:70)
    } else if (pulse>0) {
      f[6*(soccer?ball:body)+1]=sign*(soccer?.92:human?105:43)
      --pulse
    }
    mj.mj_step(model,data)
    const q=data.qpos,angle=tilt(q)
    peak=Math.max(peak,angle)
    const distance=Math.hypot(q[0]-goal[0],q[1]-goal[1])
    arrived=distance<.24?arrived+1:0
    if(angle>1.02 || q[2]<(human?.45:.12) || Math.abs(q[1])>1.27) terminal='failed'
    else if(soccer) {
      if (q[19]>1.51) terminal=Math.abs(q[20])<.54 && q[21]<.46?'success':'failed'
      else if (Math.abs(q[20])>1.02 || q[0]>1.68 || data.time>8) terminal='failed'
    } else if(arrived>=12*decimation) terminal='success'
    else if(data.time>10 || Math.abs(q[0])>2.1) terminal='failed'
    phase=terminal ?? (drag?'drag':pulse?'Impulse':soccer?'Dribbling':human?'Walking':'Trotting')
  }
  function perturb() {
    if(terminal) reset()
    pulse=(soccer?4:6)*decimation
    sign*=-1
    drag=null
  }
  reset()
  return {reset,step,perturb,
    dragOrigin:()=>Array.from(data.qpos.slice(soccer?19:0,soccer?22:3)),
    grab(x,y){if(!terminal){drag=[x,y];pulse=0}},
    release(){drag=null},
    setGoal(x,y) {if(!soccer && !terminal) goal=[limit(x,1.65),limit(y,.65)]},
    get goal(){return goal},
    get command(){return lastCommand},
    get terminal(){return !!terminal},
    get phase(){return phase},
    get network(){return true},
    get peak(){return peak*180/Math.PI},
    get readout(){
      const state=phase==='success'?(soccer?'Goal!':'Arrived'):phase==='failed'?(soccer?'Missed':'Off course'):phase==='drag'?'Pulling':phase
      return state+' · '+(soccer?Math.max(0,1.51-data.qpos[19]).toFixed(2)+' m to line':'Peak tilt '+this.peak.toFixed(1)+'°')
    },
  }
}


function style({group,name,body,index,rgba}) {
  if (group===3) return {hidden:true}
  if (group===2) {
    const head=name==='head_link_visual'
    const tip=body.includes('ankle_roll')||body.includes('calf')
    return {ink:head?'#19222b':tip?'#111820':'#080a0c',solid:rgba.slice(0,3),
      machined:true,stroke:1,region:head?name:body}
  }
  const region='field-'+index
  if (name==='floor') return {ink:'#06080a',solid:'#222934',mat:true,goalRadius:.21,stroke:.25,region}
  if (name==='football') return {football:true,ink:'#ffcb32',solid:'#ffcb32',stroke:1,region}
  if (name.startsWith('step')) return {ink:'#101419',solid:'#414d5e',stroke:.51,region}
  const target=/^(post|bar|line|gate)/.test(name)
  const ink=target?'#5ae5bf':name.startsWith('edge')?'#ffc542':'#687085'
  return {ink,solid:ink,region,stroke:target?.84:.37}
}

function legged(id,settings) {
  const human=id==='stride', ball=id==='strike', robot=human?'g1':'go1'
  const n=human?29:12
  const xyz=label=>['X','Y','Z'].map(axis=>label+' '+axis)
  const joints=label=>Array.from({length:n},(_,i)=>label+' '+(i+1))
  const cmd=['Forward','Side step','Turn']
  const inputs=[...xyz('Speed'),...xyz('Gyro'),...xyz('Gravity'),...(human?cmd:[]),
    ...joints('Angle'),...joints('Rate'),...joints('Last action'),...(human?['Cos L','Cos R','Sin L','Sin R']:cmd)]
  return {
    id,configuration:human?'Humanoid':'Quadruped',robot:human?'Unitree G1':'Unitree Go1',
    xml:'walk/'+id+'.xml',assets:robots[robot].assets,weights:'walk/'+robot+'.json',
    modelSource:menagerie+robot,notices:['licenses/'+robot+'.txt','licenses/playground.txt'],
    cover:'previews/'+id+'.webp',motion:'previews/'+id+'-loop.webp',
    methods:['RL','Velocity tracking'],method:'Pretrained RL · 50 Hz',
    policyInfo:{method:'Locomotion policy',hz:50,inputs,
      summary:[0,1,2,3,4,5,6,7,8,...(human?[9,10,11]:[45,46,47])],
      output:'Joint offsets · rad',action:y=>Array.from(y,x=>x*.5),source:playground,
      about:'MuJoCo Playground actor. A waypoint controller supplies desired velocity. The network reads the IMU, joint state, prior action'+(human?', gait phase':'')+' and velocity command, then offsets '+n+' actuator targets. Only selected inputs are shown.'},
    autoPerturb:false,repeat:true,delay:1.35,style,lineWidth:2,
    camera:human?{eye:[2.1,-3.5,1.61],focus:[0,0,.638],height:1.96,width:2.3,follow:.78}
      :{eye:[1.05,-3.6,1.67],focus:[0,0,.21],height:1.52,width:ball?3.16:2.7,follow:ball?.64:.76},
    coverCamera:human?{height:1.68,width:2.4}:{height:ball?1.37:1.21,width:ball?2.33:2.1},
    steps:ball?null:human?['left_foot','right_foot']:['FL','FR','RL','RR'],
    forceTarget:ball?'ball':human?'torso_link':'trunk',
    interaction:{draggable:g=>ball?g.body==='ball':g.group===2,surface:ball?null:'floor',
      hint:ball?'Drag the ball':human?'Pull the torso':'Pull the dog',
      goalHint:ball?'Release to let it roll':'Click the floor to steer'},
    labels:{success:ball?'Goal!':'Arrived',failed:ball?'Missed':'Off course'},
    metric:({qpos:q})=>ball?Math.max(0,1.51-q[19]).toFixed(2)+' m to goal':'Tilt '+(tilt(q)*180/Math.PI).toFixed(1)+'°',
    trial:{label:settings.action,start:settings.interveneAt,create:({live})=>({
      trigger:()=>live.perturb(),read:()=>live.readout,
    })},
    live:ctx=>walker(id,ctx),...settings,
  }
}
export const stride=legged('stride',{
  pin:2,title:'Crosswind',short:'Walk',action:'Push torso',interveneAt:1.2,coverTime:1.5,
  prompt:'Push the G1 sideways mid-stride. Watch its next few steps bring it back on course.',
  description:'Knock the humanoid off its line, or click the track to steer.',
  detail:'The G1 walks on two free feet. A 120 ms side force acts on its torso. The policy coordinates 29 joints to keep moving toward the mint ring.',
})
export const ridge=legged('ridge',{
  pin:5,title:'Ridge run',short:'Ridge',action:'Side gust',interveneAt:1.8,coverTime:1.76,
  prompt:'Give the Go1 a sideways push on the steps. Follow the footfalls as it regains its line.',
  description:'Cross five steps without a terrain map. Drag the trunk to test balance.',
  detail:'The Go1 gets proprioception and a velocity command. It has no terrain height input. Footprints mark ground contacts on the stepped path.',
})
export const strike=legged('strike',{
  pin:3,title:'First touch',short:'Football',action:'Deflect ball',interveneAt:.52,coverTime:1.33,
  prompt:'Knock the ball off course. Can the Go1 line up another touch before it rolls out?',
  description:'A loose ball, a moving target and a quadruped with a walking policy.',
  detail:'A steering rule uses ball position to command the Go1 walking policy. The ball moves through contact and applied forces. A shot can miss.',
  trail:[{name:'football',color:'#ffcb38',radius:.024,duration:.43}],
})
