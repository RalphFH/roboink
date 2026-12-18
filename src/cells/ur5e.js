// UR5e mesh triangles in binary MSH, gzip-compressed for transport. Source and
// reproducible assembly are in tools/vendor/ur5e and tools/build_cells.py.
const pieces={base:2,shoulder:3,upperarm:4,forearm:4,wrist1:3,wrist2:3}
const meshes=Object.entries(pieces).flatMap(([stem,n])=>Array.from({length:n},(_,i)=>stem+'_'+i))
export const ur5e={
  assets:[...meshes,'wrist3'].map(stem=>'ur5e/assets/'+stem+'.msh.gz'),
  notices:['licenses/ur5e.txt'],
  modelSource:'https://github.com/google-deepmind/mujoco_menagerie/tree/c78175e250ba36b0c131b8886bdce64eb77bb22a/universal_robots_ur5e',
}

// Closed-form IK for the elbow-up, vertical-tool branch of this MJCF.
// Both mounts use the exact same arm. The left base is yawed by pi.
// The tip is 170 mm beyond attachment_site, which is 100 mm past wrist 3.
export function joints(baseX,baseY,x,y,z,toolLength=.17) {
  const sign=baseX<0?-1:1
  const dx=(baseX-x)*sign, dy=(baseY-y)*sign
  const radius=Math.hypot(dx,dy)
  const lateral=.138-.131+.127
  const pan=Math.atan2(dy,dx)-Math.asin(lateral/radius)
  const r=Math.sqrt(radius**2-lateral**2)-.1
  const h=.163-(z+.1+toolLength)
  const reach=(r*r+h*h-.425**2-.392**2)/(2*.425*.392)
  if (!(Math.abs(reach)<=1)) throw RangeError('Outside UR5e vertical-tool workspace')
  const elbow=Math.acos(reach)
  const lift=Math.atan2(h,r)-Math.atan2(.392*Math.sin(elbow),.425+.392*Math.cos(elbow))
  return [pan,lift,elbow,-Math.PI/2-lift-elbow,-Math.PI/2,pan+Math.PI/2]
}

// Outer tracking loop. Supply position references to the original affine
// servos. MuJoCo enforces the source model's per-joint torque limits.
export function drive(data,index,target,actuator=index) {
  const gains=[14500,19000,13000,4000,4000,4000]
  for(let j=0;j<6;j++) {
    const i=index+j
    const q=data.qpos[i]
    data.ctrl[actuator+j]=q+(data.qfrc_bias[i]+gains[j]*(target[j]-q))/(j<3?2000:500)
  }
}
