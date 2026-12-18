import { drive,joints,ur5e } from './ur5e.js'
import { style } from './common.js'

const files=['hand.stl','hand_0.obj','hand_1.obj','hand_2.obj','hand_3.obj','hand_4.obj','finger_0.obj','finger_1.obj']
const palette={
  birch:'#c99770',walnut:'#83513e',coffee:'#412f2d',slate:'#35475b',
  cream:'#fff1ca',paper:'#f1e7d4',peach:'#f9b18a',clay:'#ca7652',sun:'#ffbb36',
  leaf:'#81bb72',fern:'#319578',sage:'#9bc2ab',teal:'#29c8ad',foam:'#b5fbe8',
  denim:'#2b516e',ice:'#c8e1ed',sky:'#66b6ea',lavender:'#bc9ced',coral:'#ef7564',
}
export const equipped={
  ...ur5e,assets:[...ur5e.assets,...files.map(name=>'panda/assets/'+name+'.gz')],
  notices:[...ur5e.notices,'licenses/panda.txt'],
  handSource:ur5e.modelSource.replace('universal_robots_ur5e','franka_emika_panda/hand.xml').replace('/tree/','/blob/'),
  style(info) {
    const key=info.name.match(/^[a-z]+/)?.[0]
    if (!palette[key]) return style(info)
    const {name,body,index}=info
    const solid=palette[key]
    if(body==='cup') {
      const ink=({sun_sleeve:'#ffcc22',cream_band:'#ffdf75',coffee_lid:'#323436',
        coffee_top:'#1e2123',cream_mark:'#fff3bc',coffee_bean:'#60460a',walnut_sip:'#151719'})[name] ?? '#ba8612'
      return {solid,ink,region:/sleeve|band/.test(name)?'side':name,stroke:/mark|bean|sip/.test(name)?.36:1}
    }
    if(body==='coaster') return {solid,ink:name==='teal_center'?'#0c2b26':'#62eac5',region:body,stroke:.6}
    if(body.startsWith('book')) return {solid,ink:'#0b0d10',region:body,stroke:.43}
    if(body==='rack') {
      const accent=/cap|liquid/.test(name)
      return {solid,ink:accent?solid:name.includes('grip')?'#53431d':'#141a20',region:index,
        stroke:accent?.64:name.includes('label')?.34:.88}
    }
    if(name.includes('_mat') || name.includes('_edge'))
      return {solid,ink:name.includes('edge')?'#5fe9c5':key==='teal'?'#0a241f':'#0a1017',region:index,stroke:.45}
    if(name.startsWith('sage_rule')) return {solid,ink:'#393f45',region:'lines',stroke:.21}
    return {solid,ink:'#08090b',region:index,stroke:name.endsWith('_desk')?.58:key==='walnut'?.3:.46}
  },
}

// One arm has six revolute drives and two sliding fingers sharing a tendon.
// Panda Hand's control range 0..255 represents the target for 0..40 mm per finger.
export function command(data,side,base,x,y,z,opening,initial=false) {
  const q=side*8,a=side*7
  const target=joints(...base,x,y,z,.1029)
  if (initial) {
    data.qpos.set([...target,.04,.04],q)
    data.ctrl.set(target,a)
  } else drive(data,q,target,a)
  data.ctrl[a+6]=Math.min(255,Math.max(0,255*opening/.04))
}
