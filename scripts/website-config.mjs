export function websiteConfig(env,publish){
  if(!publish)return {origin:'https://website.invalid',portal:'https://portal.invalid',publish:false};
  function origin(value){
    if(!/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(value||'') ||
        new URL(value).origin!==value || /\.(invalid|test|example|localhost)$/.test(value))
      throw Error('Supply a verified HTTPS origin without a path or trailing slash.');
    return value;
  }
  const website=origin(env.WEB_PUBLIC_ORIGIN);
  const portal=origin(env.WEB_PORTAL_ORIGIN);
  if(website===portal)throw Error('Use a separate portal host.');
  return {origin:website,portal,publish:true};
}

export function discovery({origin,publish},paths){
  const sitemap='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
    paths.map(path=>'  <url><loc>'+origin+path+'</loc></url>').join('\n')+'\n</urlset>\n';
  const robots=publish?'User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: '+origin+'/sitemap.xml\n':'User-agent: *\nDisallow: /\n';
  return {sitemap,robots};
}
