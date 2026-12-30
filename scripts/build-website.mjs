import fs from 'node:fs';
import path from 'node:path';
import {finished} from 'node:stream/promises';
import {createElement} from 'react';
import {renderToString} from 'react-dom/server';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from 'tailwindcss';
import {chromium} from 'playwright';
import {PublicPage} from '../client/src/landing/PublicPage.tsx';
import {pages} from '../client/src/landing/site.ts';
import {writeOverview} from '../src/website-brochure.ts';
import {websiteConfig,discovery} from './website-config.mjs';

const config=websiteConfig(process.env,process.argv.includes('--publish'));
const {origin,portal,publish}=config;
const outDir=path.resolve('dist/website');
const resolve=name=>path.join(outDir,name);
const write=(name,value)=>fs.writeFileSync(resolve(name),value);
const routes={
  '/':{title:'Business auctions for buyers and sellers',intro:'Explore purchase and sale auctions, compare sample bids and see how reserve prices and bidder rankings work.'},
  ...pages,
  '/services':{title:'Auction services',intro:'Compare reverse auctions for purchases and forward auctions for sales and choose the right bidding direction.'},
  '/sign-in':{title:'Sign in',intro:'Choose customer access to organise auctions or bidder access to submit offers by invitation.'},
  '/account-help':{title:'Account help',intro:'Get help with a missing invitation, bidder PIN recovery, customer registration and account access.'},
  '/contact':{title:'Contact and demo requests',intro:'Tell us about your purchase or sale, request a demonstration and discuss fees privately with NexTrade Auctions.'},
  '/bid-example':{title:'Sample bids',intro:'Follow three sample bids on a steel lot and see how the lowest purchase offer and highest sale offer lead.'},
  '/help':{title:'Help Center',intro:'Choose the right sign-in, find your auction guide and get help with an invitation.'},
  '/privacy':{title:'Privacy information',intro:'Learn how NexTrade Auctions handles website enquiries and auction information.'}
};

// Build a single public entry without the portal build, public directory or local env files.
await build({
  configFile:false,root:'client',plugins:[react()],publicDir:false,envDir:false,
  css:{postcss:{plugins:[tailwind({content:['./client/website.html','./client/src/landing/*.tsx','./client/src/components/SearchInput.tsx']})]}},
  build:{outDir,emptyOutDir:true,rollupOptions:{input:path.resolve('client/website.html')}}
});
const shell=fs.readFileSync(resolve('website.html'),'utf8');
if(!shell.includes('<div id="root"></div>'))throw Error('Missing website root');
fs.unlinkSync(resolve('website.html'));
const icon='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#204ed6"/><path d="M10 30V10L30 30V10" stroke="white" fill="none" stroke-width="4.5" stroke-linejoin="round"/><path d="M21 10H30V19" stroke="#71efcf" fill="none" stroke-width="4.5"/></svg>';
write('favicon.svg',icon);
const escape=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
for(const [route,{title,intro}] of Object.entries(routes)){
  const url=origin+route;
  const name=escape(title+' | NexTrade Auctions');
  const org={'@context':'https://schema.org','@type':'Organization',name:'NexTrade Auctions',url:origin+'/',logo:origin+'/favicon.svg'};
  const head=[
    '<title>'+name+'</title>',
    '<meta name="description" content="'+escape(intro)+'">',
    '<meta name="robots" content="'+(publish?'index,follow':'noindex,nofollow')+'">',
    '<link rel="icon" href="/favicon.svg">',
    publish?'<link rel="canonical" href="'+url+'">':'',
    '<meta property="og:title" content="'+name+'">',
    '<meta property="og:type" content="website">',
    publish?'<meta property="og:url" content="'+url+'">':'',
    '<meta property="og:description" content="'+escape(intro)+'">',
    '<meta property="og:image" content="'+origin+'/share.png">',
    '<meta property="og:image:alt" content="NexTrade Auctions — Purchase and Sale auctions">',
    '<meta name="twitter:card" content="summary_large_image">',
    publish&&route==='/'?'<script type="application/ld+json">'+JSON.stringify(org)+'</script>':''
  ].join('\n');
  const body=renderToString(createElement(PublicPage,{path:route,portal}));
  write(route==='/'?'index.html':route.slice(1)+'.html',shell.replace('</head>',()=>head+'\n</head>')
    .replace('<div id="root"></div>',()=>'<div id="root" data-path="'+route+'" data-portal="'+(portal??'')+'">'+body+'</div>'));
}
const {sitemap,robots}=discovery(config,Object.keys(routes));
write('sitemap.xml',sitemap);
write('robots.txt',robots);
write('_redirects','/demo /contact 301\n/demo/ /contact 301\n');
write('404.html','<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Page unavailable | NexTrade Auctions</title></head><body style="font:18px system-ui;color:#102740;margin:10%"><main><strong>NexTrade Auctions</strong><h1>Page unavailable</h1><p>Check the address or ask the organiser for a current invitation.</p><a href="/">Return home</a> · <a href="/help">Get help</a></main></body></html>');
const pdf=fs.createWriteStream(resolve('brochure.pdf'));
writeOverview(pdf);
await finished(pdf);

// Render the branded link preview locally. No external fonts or network requests.
const browser=await chromium.launch().catch(error=>{
  if(!/executable doesn't exist/i.test(error.message))throw error;
  return chromium.launch({channel:'msedge'});
});
try{
  const page=await browser.newPage({viewport:{width:1200,height:630},offline:true});
  await page.setContent('<style>body{margin:80px;background:#102740;color:white;font:600 46px Arial,sans-serif}svg{width:90px;vertical-align:middle;margin-right:24px}h1{font-size:94px;letter-spacing:-4px;margin:84px 0 0}span{color:#71efcf}</style>'+icon+'NexTrade Auctions<h1>Purchase and Sale<br><span>auctions</span></h1>');
  await page.screenshot({path:resolve('share.png')});
}finally{await browser.close();}
console.log(Object.keys(routes).length,'public pages in dist/website',publish?'for '+origin:'(preview only)');
