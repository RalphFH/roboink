// Small interventions in the real live controller. Observe every physics
// step, so render speed and a slow display cannot hide peak excursions.
function poleTrial(label,start,angle) {
  return {label,start,create({live,data}) {
    const trace=[]
    let released,peak,steadySince,recovered
    function measure() {
      trace.length=0
      peak=Math.abs(angle(data.qpos))*180/Math.PI
      released=steadySince=recovered=null
    }
    return {
      trace,
      trigger() { live.perturb(); measure() },
      edit:measure,
      sample() {
        const tilt=angle(data.qpos)*180/Math.PI
        if (!live.disturbed) {
          released ??= data.time
          // Signed angle, 100 Hz over two simulated seconds after release.
          if (trace.length<=200 && data.time-released>=trace.length*.01-1e-9) trace.push(tilt)
        }
        if (recovered!=null) return
        peak=Math.max(peak,Math.abs(tilt))
        if (live.disturbed || Math.abs(tilt)>3) steadySince=null
        else {
          steadySince ??= data.time
          if (data.time-steadySince>=.30-1e-9) recovered=data.time-released
        }
      },
      read() {
        const status=live.phase==='failed'?'Fell':live.disturbed?'Disturbed':recovered==null?'Recovering':
          peak<=3?'Within 3°':'Steady in '+recovered.toFixed(2)+' s'
        return status+' · Peak '+peak.toFixed(1)+'°'
      },
    }
  }, note:'Time after release until the pole stays within 3° for 0.30 s. Peak includes the disturbance up to recovery.'}
}
export const bridgeTrial=poleTrial('Rock bridge',2.1,q=>q[3]+q[12]+q[13])
export const balanceTrial=poleTrial('Nudge pole',1.5,q=>q[1])

export const pushTrial={
  label:'Move target',start:1.25,
  create({live,project}) {
    let index=1
    return {
      trigger() {
        const goals=project.interaction.goals
        live.setGoal(...goals[index++ % goals.length])
      },
      read() {
        const [x,y]=live.puck, [gx,gy]=live.goal
        const state={drag:'Dragging',approach:'Aligning',push:'Pushing',success:'On target'}
        return state[live.phase]+' · '+Math.round(Math.hypot(x-gx,y-gy)*1000)+' mm from goal'
      },
    }
  },
}

export const cascadeTrial={
  label:'Nudge ball',start:.83,
  create({live}) {
    let at
    return {
      trigger() { at=live.passes; live.perturb() },
      read() {
        const n=live.passes-at
        return (live.phase==='failed'?'Dropped · ':'')+n+(n===1?' pass':' passes')+' since nudge'
      },
    }
  },
}

export const handTrial={
  label:'Nudge cube',start:.39,
  create:({live})=>({trigger:()=>live.perturb()}),
}
export const throwTrial={
  label:'Next throw',
  create:({live})=>({trigger:()=>live.next()}),
}
export const stackTrial={
  label:'Stack bowls',
  create:({live})=>({trigger:()=>live.reset()}),
}

export function createTrial(project,ctx) {
  const {live,data}=ctx
  const trial=project.trial.create({...ctx,project})
  let first=true
  function trigger() {
    if (first || live.phase==='failed' || (project.repeat && live.phase==='success' && !live.next)) {
      if (!first) live.reset()
      first=false
      while (data.time<(project.trial.start ?? 0)-1e-8) {
        const before=data.time
        live.step()
        if (!(data.time>before)) throw Error('Trial warm-up must advance simulation time')
      }
    }
    trial.trigger()
  }
  function read() {
    if (trial.read) return trial.read()
    const phase=project.labels?.[live.phase] ?? live.phase
    return [phase,project.metric?.(data)].filter(Boolean).join(' · ')
  }
  return {trigger,read,edit:trial.edit,trace:trial.trace,step() {live.step();trial.sample?.()}}
}
