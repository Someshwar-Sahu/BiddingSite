function portNumber(raw:string) {
  if (!/^\d{1,5}$/.test(raw) || Number(raw)>65535) throw new Error('PORT must be a valid TCP port.');
  return Number(raw);
}

function parseBase(raw:string) {
  const url=new URL(raw);
  if (!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname!=='/')
    throw new Error('APP_BASE_URL must be an HTTP or HTTPS origin without credentials or a path.');
  return url;
}

export function readRuntimeConfig(env:NodeJS.ProcessEnv=process.env) {
  const production=env.NODE_ENV==='production';
  const port=portNumber(env.PORT||'3000');
  if (production && (!env.PORT || !port || !env.APP_BASE_URL || !env.DATABASE_PATH))
    throw new Error('Configure PORT, APP_BASE_URL and DATABASE_PATH for production.');
  const url=parseBase(env.APP_BASE_URL||`http://localhost:${port}`);
  const privateOrigin=url.origin==='http://127.0.0.1:'+port&&env.NEXTRADE_TUNNEL==='off';
  if (production && ((!privateOrigin&&url.protocol!=='https:')||env.DATABASE_PATH===':memory:'))
    throw new Error('Use a public HTTPS origin or the configured private loopback port with the tunnel off, and a persistent database.');
  return {production,port,base:url.origin,database:env.DATABASE_PATH||'./auction.db',host:env.BIND_HOST||(production?'127.0.0.1':undefined)};
}

export function publicBaseUrl() {
  return parseBase(process.env.APP_BASE_URL||`http://localhost:${portNumber(process.env.PORT||'3000')}`).origin;
}
