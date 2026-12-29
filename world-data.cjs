'use strict';
// Fixed-source cache for world mode. No client-supplied URLs or credentials.
const cache=new Map(), pending=new Map(), quotas=new Map();
const MAX_BYTES=48*1024*1024,MAX_ENTRIES=400,MAX_INFLIGHT=12;
let cacheBytes=0;
const gibs='https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/';
const layers=new Set(['GOES-East_ABI_Band13_Clean_Infrared','GOES-West_ABI_Band13_Clean_Infrared','Himawari_AHI_Band13_Clean_Infrared','IMERG_Precipitation_Rate_30min']);
function coordinate(s,a,b){const n=Number(s);return typeof s==='string'&&s.length<=12&&Number.isFinite(n)&&n>=a&&n<=b?n:null}
function tile(z,x,y,max){if(!/^\d{1,2}$/.test(z)||!/^\d{1,5}$/.test(x)||!/^\d{1,5}$/.test(y))return null;[z,x,y]=[z,x,y].map(Number);if(z>max||x>=2**z||y>=2**z)return null;return {z,x,y}}
function spec(raw) {
 let u;try{u=new URL(raw,'http://localhost')}catch{return null}
 const seg=u.pathname.split('/').slice(3),[kind,z,x,y]=seg;
 if(['earth','detail','terrain'].includes(kind)&&seg.length===4){
  const t=tile(z,x,y,{earth:8,detail:14,terrain:10}[kind]);if(!t)return null;
  const {z:l,x:a,y:b}=t;let url,mime;
  if(kind==='earth'){url=gibs+'BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/'+l+'/'+b+'/'+a+'.jpeg';mime='image/jpeg'}
  if(kind==='detail'){url='https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/'+l+'/'+b+'/'+a+'.jpg';mime='image/jpeg'}
  if(kind==='terrain'){url='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'+l+'/'+a+'/'+b+'.png';mime='image/png'}
  return {url,mime,ttl:86400000,max:1024*1024};
 }
 if(kind==='weather'&&seg.length===1){
  const lat=coordinate(u.searchParams.get('lat'),-85,85),lon=coordinate(u.searchParams.get('lon'),-180,180);if(lat===null||lon===null)return null;
  const q=new URLSearchParams({latitude:lat.toFixed(1),longitude:lon.toFixed(1),current:'temperature_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m',timezone:'UTC'});
  return {url:'https://api.open-meteo.com/v1/forecast?'+q,mime:'application/json',ttl:600000,max:32000};
 }
 if(kind==='sat-time'&&seg.length===2&&layers.has(z)){
  const t=new Date(Math.floor(Date.now()/600000)*600000),from=new Date(t.getTime()-(z.startsWith('IMERG')?30:8)*3600000);
  const iso=d=>d.toISOString().replace(/\.\d{3}Z$/,'Z');
  return {url:gibs+'1.0.0/'+z+'/default/GoogleMapsCompatible_Level6/all/'+iso(from)+'--'+iso(t)+'.xml',mime:'text/xml',ttl:600000,max:128000};
 }
 if(kind==='sat'&&seg.length===6&&layers.has(z)){
  const [,,stamp,l,a,b]=seg;if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(stamp)||!Number.isFinite(Date.parse(stamp))||Math.abs(Date.now()-Date.parse(stamp))>3*86400000)return null;
  const t=tile(l,a,b,6);if(!t)return null;return {url:gibs+z+'/default/'+stamp+'/GoogleMapsCompatible_Level6/'+t.z+'/'+t.y+'/'+t.x+'.png',mime:'image/png',ttl:1800000,max:1024*1024}
 }
 return null;
}
function permitted(ip){
 const now=Date.now(),r=quotas.get(ip)||{start:now,count:0};if(now-r.start>60000){r.start=now;r.count=0}r.count++;quotas.set(ip,r);
 if(quotas.size>5000){for(const [k,v] of quotas)if(now-v.start>120000)quotas.delete(k);if(quotas.size>5000)quotas.delete(quotas.keys().next().value)}
 return r.count<=240;
}
async function download(s){
 const r=await fetch(s.url,{signal:AbortSignal.timeout(15000),redirect:'error',headers:{Accept:s.mime}});
 if(!r.ok)throw Error('provider '+r.status);
 const mime=r.headers.get('content-type')||'';if(!mime.toLowerCase().includes(s.mime)&&!(s.mime==='text/xml'&&mime.includes('xml')))throw Error('unexpected content type');
 const reader=r.body.getReader();let n=0,chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>s.max)throw Error('oversize');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{})}
 const body=Buffer.concat(chunks);if(!body.length)throw Error('empty');
 const entry={body,mime:s.mime,expires:Date.now()+s.ttl};
 cache.set(s.url,entry);cacheBytes+=body.length;
 while(cache.size>MAX_ENTRIES||cacheBytes>MAX_BYTES){const k=cache.keys().next().value,e=cache.get(k);cache.delete(k);cacheBytes-=e.body.length}
 return entry;
}
function reply(res,status,body,headers={}){if(!res.destroyed)res.writeHead(status,headers).end(body)}
async function handler(req,res) {
 if(!['GET','HEAD'].includes(req.method))return reply(res,405,'');
 if(!permitted(req.socket.remoteAddress||'unknown'))return reply(res,429,'',{ 'Retry-After':'60'});
 const s=spec(req.url);if(!s)return reply(res,400,'Invalid world request');
 let e=cache.get(s.url);if(e&&e.expires<=Date.now()){cacheBytes-=e.body.length;cache.delete(s.url);e=null}
 try {
  if(!e){
   let job=pending.get(s.url);
   if(!job){if(pending.size>=MAX_INFLIGHT)return reply(res,503,'Busy',{ 'Retry-After':'2'});job=download(s).finally(()=>pending.delete(s.url));pending.set(s.url,job)}
   e=await job;
  }else{cache.delete(s.url);cache.set(s.url,e)}
  return reply(res,200,req.method==='HEAD'?undefined:e.body,{'Content-Type':e.mime,'Content-Length':String(e.body.length),'Cache-Control':'public, max-age='+Math.floor(s.ttl/1000),'X-Content-Type-Options':'nosniff'});
 }catch{return reply(res,503,'Source temporarily unavailable',{'Cache-Control':'no-store','Retry-After':'30'})}
}
module.exports={handler,spec};
