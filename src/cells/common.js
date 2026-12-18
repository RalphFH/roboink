import { compileMLP } from '../policy.js'

export const clamp=(v,max)=>Math.min(max,Math.max(-max,v))
export const ease=u=>{ u=Math.max(0,Math.min(1,u)); return u*u*(3-2*u) }

// The generated MJCF uses name prefixes for the same materials on each cell.
export function style({name,body,index,group,rgba}) {
  if (group===2 && /^(L|R)_/.test(body)) {
    return {ink:'#090a0b',solid:rgba.slice(0,3),region:body,stroke:1,machined:true}
  }
  const key=name.match(/^[a-z]+/)?.[0]
  const color={
    gold:'#ffc739',amber:'#da9221',flute:'#e8a623',stamp:'#fff0bb',
    mint:'#56e2be',rim:'#fdb739',blue:'#439bee',orange:'#ff7348',
    rail:'#364254',steel:'#718497',post:'#263342',beam:'#343d4a',drum:'#596777',
    brace:'#465668',base:'#23313d',cable:'#dfeaf3',tick:'#556777',floor:'#10161d',
    skin:'#becbd9',housing:'#8194a6',pad:'#33414c',dark:'#10151d',white:'#e1ebf0',
  }[key] ?? '#253240'
  const matte=['floor','tick','stamp','flute','gold','mint','orange','blue','rim'].includes(key)
  const ink=['gold','rim','stamp','flute'].includes(key) ? color :
    key==='cable' ? '#a5b6c4' : key==='floor' ? '#07090b' : '#0b0d10'
  return {ink,solid:color,region:body+'-'+index,hidden:group===3,
    stroke:['tick','flute'].includes(key) ? .19 : key==='floor' ? .38 : key==='cable' ? .71 : .88,
    machined:!matte,round:matte?0:.003}
}

// Use one policy instance per scene. Switching control preserves the exact
// mechanical state and any disturbance already applied to it.
export function controller(ctx,make) {
  const opt=ctx.model.opt
  const dt=opt.timestep
  opt.delete()
  if (Math.abs(dt-.002)>1e-8) throw Error('Expected 500 Hz physics')
  const predict=compileMLP(ctx.weights)
  let enabled=true
  const live=make(obs=>enabled ? predict(obs) : null)
  live.reset()
  return Object.defineProperties(live,{
    network:{get:()=>enabled},
    setNetwork:{value:value=>{enabled=!!value}},
  })
}

export function cell(config) {
  const {id,interveneAt,action}=config
  return {
    xml:'cells/'+id+'.xml',weights:'cells/'+id+'.json',cover:'previews/'+id+'.webp',
    autoPerturb:false,repeat:true,delay:1.8,style,lineWidth:2.15,
    trial:{label:action,start:interveneAt,create:({live})=>({
      trigger:()=>live.perturb(),read:()=>live.readout,
    })},
    ...config,
  }
}
