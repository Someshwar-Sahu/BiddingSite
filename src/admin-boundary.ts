import http from 'node:http';
import type {Socket} from 'node:net';
import type {Express} from 'express';
import type {Server} from 'socket.io';

export type AdminAccess={port:number;origin:string};

// The public listener never grants staff privileges based on a Host or proxy header.
// For a remote deployment the second listener is reachable only from the local
// Access-protected tunnel. Its external origin must differ from APP_BASE_URL.
export function adminConfig(env:NodeJS.ProcessEnv=process.env):AdminAccess|undefined {
  const base=new URL(env.APP_BASE_URL||'http://localhost:3000');
  const remote=base.protocol==='https:'||!['127.0.0.1','localhost','[::1]'].includes(base.hostname)||
    (!!env.BIND_HOST&&!['127.0.0.1','localhost','::1'].includes(env.BIND_HOST));
  if(!env.ADMIN_LOCAL_PORT&&!env.ADMIN_ORIGIN){
    if(remote || (env.NODE_ENV==='production' && env.NEXTRADE_TUNNEL!=='off'))
      throw Error('Configure the private Admin listener before starting a public installation.');
    return;
  }
  const port=Number(env.ADMIN_LOCAL_PORT);
  if(!Number.isInteger(port)||port<1||port>65535||port===Number(env.PORT||3000))
    throw Error('ADMIN_LOCAL_PORT must be a separate TCP port.');
  const origin=env.ADMIN_ORIGIN||'';
  const admin=new URL(origin);
  if(admin.origin!==origin || admin.host===base.host || (remote && admin.hostname===base.hostname) ||
     (admin.protocol!=='https:' && (remote||origin!=='http://127.0.0.1:'+port)))
    throw Error('Use a separate HTTPS ADMIN_ORIGIN or the exact private loopback address.');
  return {origin,port};
}

export function adminBoundary(app:Express,config:AdminAccess){
  const trusted=new WeakSet<http.IncomingMessage>();
  const staffOrigin=new URL(config.origin);
  const local=staffOrigin.protocol==='http:';
  function accept(req:http.IncomingMessage){
    const expected=local?'127.0.0.1:'+req.socket.localPort:staffOrigin.host;
    if(req.headers.host!==expected || (req.headers.origin && req.headers.origin!==(local?'http://'+expected:config.origin)))return false;
    trusted.add(req);
    return true;
  }
  function publicCookies(req:http.IncomingMessage){
    if(req.headers.cookie)req.headers.cookie=req.headers.cookie.split(';')
      .filter(pair=>pair.split('=',1)[0].trim()!=='nta_admin_session').join(';');
  }
  app.use((req,res,next)=>{
    if(!trusted.has(req))publicCookies(req);
    else res.set('X-Robots-Tag','noindex, nofollow');
    next();
  });
  app.use(['/admin','/api/admin','/help/admin','/api/help/admin'],(req,res,next)=>{
    if(!trusted.has(req))return res.sendStatus(404);
    next();
  });

  return (main:http.Server,io:Server)=>{
    // Keep Engine.IO's random ID and scope it to the accepting listener.
    // Engine.IO still checks the entire ID against its live sessions.
    const prefix=(req:http.IncomingMessage)=>trusted.has(req)?'staff_':'public_';
    const generateId=io.engine.generateId.bind(io.engine);
    io.engine.generateId=async req=>prefix(req)+(await generateId(req));
    io.engine.use((req:http.IncomingMessage,_res:http.ServerResponse,next:(error?:Error)=>void)=>{
      if(!trusted.has(req))publicCookies(req);
      const params=new URL(req.url||'/','http://localhost').searchParams;
      const ids=params.getAll('sid');
      if(ids.length && (ids.length!==1||!ids[0].startsWith(prefix(req))))return next(new Error('Wrong listener'));
      next();
    });
    const staff=http.createServer((req,res)=>{
      if(!accept(req)){res.writeHead(404);res.end();return;}
      main.emit('request',req,res);
    });
    const connections=new Set<Socket>();
    staff.on('connection',socket=>{
      connections.add(socket);
      socket.once('close',()=>connections.delete(socket));
    });
    staff.on('upgrade',(req,socket,head)=>{
      if(!accept(req)||!req.url?.startsWith('/socket.io/')){socket.destroy();return;}
      main.emit('upgrade',req,socket,head);
    });
    main.once('close',()=>{
      if(staff.listening)staff.close();
      for(const socket of connections)socket.destroy();
    });
    return staff;
  };
}
