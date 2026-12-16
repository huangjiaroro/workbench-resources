// The extension owns background occurrence dispatch. The host owns exact owner
// consent and commits the Agent Task atomically with its occurrence receipt.
export function activate(ctx) {
  const clock=ctx.use('host.plans.occurrences'),jobs=ctx.use('host.jobs.queue');
  ctx.provide('workbench.schedules.owner',{list:input=>clock.listApproved(input?.cursor??'')});
  const kind='dispatch-occurrence',pending=new Map();
  jobs.register(kind,(payload,job)=>{job.signal.throwIfAborted();return clock.dispatch(payload.occurrence);});
  const tick=()=>{
    if(ctx.signal.aborted)return;
    try{
      const due=clock.due();
      for(const occurrence of pending.keys())if(!due.includes(occurrence))pending.delete(occurrence);
      for(const occurrence of due){
        const previous=pending.get(occurrence);
        if(previous){
          try{if(['queued','running'].includes(jobs.get(previous).state))continue;}
          catch{pending.delete(occurrence);}
        }
        // Retry an uncommitted interrupted occurrence at most once per minute.
        // The host atomically removes accepted occurrences, so no task is replayed.
        const requestKey=occurrence+'-'+Math.floor(Date.now()/60000);
        try{const receipt=jobs.submit({kind,requestKey,payload:{occurrence},timeoutMs:30000});pending.set(occurrence,receipt.id);}
        catch(e){console.error('Workspace plan occurrence:',e?.code??'unavailable');}
      }
    }catch(e){console.error('Workspace plan dispatch:',e?.code??'unavailable');}
  };
  const timer=setInterval(tick,15000);timer.unref();ctx.onDispose(()=>clearInterval(timer));
}
