export type ClockSample = {remainingMs?:number;remainingSeconds?:number};

// Anchor once on receipt. Never accumulate drift by counting timer callbacks.
export function localDeadline(sample?:ClockSample,now=performance.now()){
  const ms=sample?.remainingMs ?? (sample?.remainingSeconds ?? NaN)*1000;
  return Number.isFinite(ms) && ms>=0 ? now+ms : null;
}

export function secondsLeft(deadline:number|null,now=performance.now()){
  return deadline===null ? null : Math.max(0,Math.ceil((deadline-now)/1000));
}
