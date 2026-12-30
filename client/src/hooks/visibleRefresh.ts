// Merge event bursts without postponing a refresh indefinitely. A change
// during a request requires one follow-up, even if the tab was backgrounded.
export function visibleRefresh(load:()=>Promise<void>, fallbackMs=0){
  let stopped=false, busy=false, pending=false;
  let timer:number|undefined;
  function schedule(){
    if(stopped) return;
    pending=true;
    if(!busy && timer===undefined && !document.hidden) timer=window.setTimeout(run,100);
  }
  async function run(){
    timer=undefined;
    if(stopped || document.hidden) return;
    pending=false;
    busy=true;
    try { await load(); }
    finally {
      busy=false;
      if(pending) schedule();
    }
  }
  function resume(){
    if(!document.hidden && (pending || fallbackMs)) schedule();
  }
  const interval=fallbackMs ? window.setInterval(()=>{if(!busy) schedule();},fallbackMs) : undefined;
  document.addEventListener('visibilitychange',resume);
  return {schedule,stop(){
    stopped=true;
    window.clearTimeout(timer);
    window.clearInterval(interval);
    document.removeEventListener('visibilitychange',resume);
  }};
}
