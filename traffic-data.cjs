'use strict';
const {createHmac,randomBytes}=require('node:crypto');const fs=require('node:fs');const path=require('node:path');
const DAY=86400000,TTL=45000,MAX_RADIUS=100000,MAX=64,MAX_QUOTA=480,MAX_PARALLEL=3;
const secret=randomBytes(32),cache=new Map(),inflight=new Map(),clients=new Map();
const quotaPath=path.join(__dirname,'.traffic-quota.json');let quota={day:Math.floor(Date.now()/DAY),count:0},blockedUntil=0;
try{const q=JSON.parse(fs.readFileSync(quotaPath,'utf8'));if(q.day===quota.day&&Number.isInteger(q.count)&&q.count>=0)quota.count=q.count}catch{}
const rad=d=>d*Math.PI/180,wrap=x=>((x+180)%360+360)%360-180;
function distance(lat,lon,a,b){const x=rad(a-lat),y=rad(wrap(b-lon)),p=rad(lat),q=rad(a);const h=Math.sin(x/2)**2+Math.cos(p)*Math.cos(q)*Math.sin(y/2)**2;return 6371008.8*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))))}
const groups={
 narrow:new Set('A318 A319 A320 A321 A19N A20N A21N B731 B732 B733 B734 B735 B736 B737 B738 B739 B37M B38M B39M B3XM B752 B753 B712 E170 E175 E190 E195 E290 E295 E75L E75S CRJ1 CRJ2 CRJ5 CRJ7 CRJ9 CRJX F70 F100 BCS1 BCS3 MD80 MD81 MD82 MD83 MD87 MD88 MD90 SU95'.split(' ')),
 wide:new Set('A306 A30B A310 A332 A333 A338 A339 A342 A343 A345 A346 A359 A35K A388 B741 B742 B743 B744 B748 B762 B763 B764 B772 B773 B77L B77W B778 B779 B788 B789 B78X DC10 MD11'.split(' ')),
 turbo:new Set('AT43 AT45 AT46 AT72 AT73 AT75 AT76 DH8A DH8B DH8C DH8D SF34 SB20 F27 F50'.split(' '))
};
const group=t=>Object.keys(groups).find(k=>groups[k].has(t))||null;
function sanitize(d,now=Date.now()){
 const list=Array.isArray(d?.ac)?d.ac:[];const timestamp=typeof d?.now==='number'?(d.now<1e11?d.now*1000:d.now):now;
 if(!Number.isFinite(timestamp)||Math.abs(timestamp-now)>120000)return [];
 const out=[];
 for(const a of list.slice(0,2000)){
  if(!a||typeof a!=='object')continue;
  const type=String(a.t??'').trim().toUpperCase(),model=group(type);if(!model)continue;
  // Only known commercial passenger/cargo airframe classes with airline-style radio callsigns.
  // No personal/registration identifiers, military/government/privacy-flagged aircraft or identity search.
  if((Number(a.dbFlags)||0)&15)continue;
  if(!/^[A-Z]{3}[0-9][A-Z0-9]{0,4}$/.test(String(a.flight||'').trim().toUpperCase())||! /^[0-9a-f]{6}$/i.test(String(a.hex||'')))continue;
  if(!Number.isFinite(a.lat)||!Number.isFinite(a.lon)||Math.abs(a.lat)>90||Math.abs(a.lon)>180||!Number.isFinite(a.seen_pos)||a.seen_pos<0||a.seen_pos>25)continue;
  const feet=Number.isFinite(a.alt_geom)?a.alt_geom:a.alt_baro;if(!Number.isFinite(feet)||feet<450||feet>65000||!Number.isFinite(a.gs)||a.gs<50||a.gs>720||!Number.isFinite(a.track))continue;
  const heading=((a.track%360)+360)%360;
  const vertical=Number.isFinite(a.geom_rate)?a.geom_rate:Number.isFinite(a.baro_rate)?a.baro_rate:0;
  const id=createHmac('sha256',secret).update(String(a.hex).toLowerCase()).digest('hex').slice(0,16);
  out.push({id,model,type,lat:a.lat,lon:a.lon,height:feet*.3048,heading,speed:a.gs*.514444,vertical:Math.max(-50,Math.min(50,vertical*.00508)),observedAt:Math.min(now,timestamp-a.seen_pos*1000)});
 }
 return out;
}
function nearby(aircraft,lat,lon){return aircraft.filter(a=>distance(lat,lon,a.lat,a.lon)<=MAX_RADIUS).map(a=>({...a,distance:Math.round(distance(lat,lon,a.lat,a.lon))})).sort((a,b)=>a.distance-b.distance).slice(0,MAX)}
function region(lat,lon){const a=Math.round(lat*4)/4,b=wrap(Math.round(lon*4)/4);return {key:a.toFixed(2)+':'+b.toFixed(2),lat:a,lon:b}}
function reserve(now){const day=Math.floor(now/DAY);if(day!==quota.day)quota={day,count:0};if(quota.count>=MAX_QUOTA)return false;
 quota.count++;
 // Best effort on read-only hosting; provider 429 is authoritative.
 try{fs.writeFileSync(quotaPath,JSON.stringify(quota),{mode:0o600})}catch{}
 return true;
}
function retryAfter(v){const n=Number(v);if(Number.isFinite(n)&&n>=0)return Math.min(DAY,Math.max(60000,n*1000));const t=Date.parse(v);return Number.isFinite(t)?Math.min(DAY,Math.max(60000,t-Date.now())):300000}
async function pull(r){
 const now=Date.now();if(now<blockedUntil)return {status:'rate_limited',nextMs:blockedUntil-now};
 if(!reserve(now))return {status:'quota',nextMs:(quota.day+1)*DAY-now};
 try{
  const url='https://api.adsb.lol/v2/point/'+r.lat+'/'+r.lon+'/65';
  const response=await fetch(url,{headers:{'Accept':'application/json','User-Agent':'SkyArenaWorld/4.0 (noncommercial civil flight simulation)'},signal:AbortSignal.timeout(10000),redirect:'error'});
  if(response.status===429){blockedUntil=Date.now()+retryAfter(response.headers.get('Retry-After'));return {status:'rate_limited',nextMs:blockedUntil-Date.now()}}
  if(!response.ok){blockedUntil=Date.now()+60000;return {status:'unavailable',nextMs:60000}}
  const reader=response.body.getReader();let chunks=[],n=0;
  try{for(;;){const x=await reader.read();if(x.done)break;n+=x.value.length;if(n>1024*1024)throw Error('oversize');chunks.push(Buffer.from(x.value))}}finally{await reader.cancel().catch(()=>{})}
  const d=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!Array.isArray(d.ac))throw Error('invalid data');
  const result={status:'ok',aircraft:sanitize(d,Date.now()),fetchedAt:Date.now(),nextMs:TTL};
  cache.set(r.key,result);while(cache.size>64)cache.delete(cache.keys().next().value);return result;
 }catch{blockedUntil=Date.now()+60000;return {status:'unavailable',nextMs:60000}}
}
async function get(lat,lon){
 const r=region(lat,lon),old=cache.get(r.key),now=Date.now();
 let val=old;if(!val||now-val.fetchedAt>=TTL){
  let job=inflight.get(r.key);
  if(!job){if(inflight.size>=MAX_PARALLEL)return {status:'busy',nextMs:45000,aircraft:[]};job=pull(r).finally(()=>inflight.delete(r.key));inflight.set(r.key,job)}
  val=await job;
 }
 if(val.status!=='ok'){if(old&&now-old.fetchedAt<90000)return {status:'stale',fetchedAt:old.fetchedAt,nextMs:Math.max(45000,val.nextMs||45000),aircraft:nearby(old.aircraft,lat,lon)};return {...val,aircraft:[]}}
 return {...val,aircraft:nearby(val.aircraft,lat,lon),nextMs:Math.max(45000,TTL-(now-val.fetchedAt))};
}
function allowance(ip){const now=Date.now(),r=clients.get(ip)||{at:now,n:0};if(now-r.at>60000){r.at=now;r.n=0}r.n++;clients.set(ip,r);if(clients.size>1000)clients.delete(clients.keys().next().value);return r.n<=8}
async function handler(req,res){
 function send(code,body,more={}){if(!res.destroyed)res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...more}).end(JSON.stringify(body))}
 if(req.method!=='GET')return send(405,{status:'method'});
 if(!allowance(req.socket.remoteAddress||'unknown'))return send(429,{status:'rate_limited',nextMs:60000,aircraft:[]},{'Retry-After':'60'});
 try{
  const u=new URL(req.url,'http://localhost'),a=u.searchParams.get('lat'),b=u.searchParams.get('lon'),lat=Number(a),lon=Number(b);
  if(a===null||b===null||!a.trim()||!b.trim()||a.length>16||b.length>16||!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>85||Math.abs(lon)>180)return send(400,{status:'invalid_coordinates'});
  const data=await get(lat,lon);send(200,{...data,radiusKm:100,source:'adsb.lol · ODbL 1.0'});
 }catch{return send(503,{status:'unavailable',nextMs:60000,aircraft:[]})}
}
module.exports={handler,sanitize,nearby,distance,region,group};
