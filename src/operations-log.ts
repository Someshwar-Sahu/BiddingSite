// Closed sets only. Never pass request bodies, credentials or provider messages.
type Event =
  | {event:'mail';provider:'smtp'|'resend'|'unconfigured';status:'accepted'|'failed'}
  | {event:'login';realm:'admin'|'customer'|'vendor';status:'failed'|'throttled'}
  | {event:'auction';status:'started'|'ended'|'cancelled'|'extended';auctionId:string}
  | {event:'application';status:'error';code:number};

export function logOperation(event:Event){
  if(process.env.NODE_ENV!=='production')return;
  const line=JSON.stringify({time:new Date().toISOString(),...event});
  if(event.status==='failed'||event.status==='error'||event.status==='throttled')console.warn(line);
  else console.info(line);
}
