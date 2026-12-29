import {advance,clamp,wrapLon,radians} from './world-policy.mjs';
export const RADIUS_METERS=100000,MAX_AGE=90000,MAX_EXTRAPOLATION=30;
const rad=radians;
// Approximate family lengths (meters); neutral generic geometry, no claim of exact replicas.
const LENGTHS={A318:31,A319:34,A320:38,A321:45,A19N:34,A20N:38,A21N:45,B733:33,B734:37,B735:31,B736:31,B737:34,B738:40,B739:42,B37M:36,B38M:40,B39M:42,B3XM:44,B752:47,B753:54,E170:30,E175:31,E190:36,E195:39,E290:36,E295:42,CRJ2:27,CRJ7:33,CRJ9:36,CRJX:39,A332:59,A333:64,A338:59,A339:64,A359:67,A35K:74,A388:73,B744:71,B748:76,B762:48,B763:55,B764:61,B772:64,B773:74,B77L:64,B77W:74,B788:57,B789:63,B78X:68,AT43:23,AT45:23,AT46:23,AT72:27,AT73:27,AT75:27,AT76:27,DH8A:22,DH8B:22,DH8C:26,DH8D:33};

// Distinct, individually lofted assets. Unmodelled types keep previous family fallback.
const VISUAL_ASSETS={
 a320:['A318','A319','A320','A321','A19N','A20N','A21N'],
 b738:['B731','B732','B733','B734','B735','B736','B737','B738','B739','B37M','B38M','B39M','B3XM'],
 a350:['A359','A35K'],
 b789:['B788','B789','B78X'],
 a388:['A388'],
 b748:['B741','B742','B743','B744','B748'],
 crj9:['CRJ1','CRJ2','CRJ5','CRJ7','CRJ9','CRJX'],
 at76:['AT43','AT45','AT46','AT72','AT73','AT75','AT76'],
};
const ASSET_LENGTH={a320:37.57,b738:39.5,a350:66.8,b789:62.8,a388:72.72,b748:76.3,crj9:36.4,at76:27.17,narrow:37,wide:58,turbo:27};
const EXACT_LENGTH={A320:37.57,A20N:37.57,B738:39.5,B38M:39.5,A359:66.8,B789:62.8,A388:72.72,B748:76.3,CRJ9:36.4,AT76:27.17};
export function visualAsset(type,model){const key=Object.keys(VISUAL_ASSETS).find(k=>VISUAL_ASSETS[k].includes(type));return key||(['narrow','wide','turbo'].includes(model)?model:'narrow');}
export function visualScale(type,model){const asset=visualAsset(type,model),base=ASSET_LENGTH[asset];return clamp((EXACT_LENGTH[type]||LENGTHS[type]||base)/base,.65,1.5)}

export function sizeScale(type,model){const base={narrow:37,wide:58,turbo:27}[model]||37;return clamp((LENGTHS[type]||base)/base,.65,1.5);}

export function separation(lat,lon,a,b){const x=rad(a-lat),y=rad(wrapLon(b-lon)),p=rad(lat),q=rad(a),h=Math.sin(x/2)**2+Math.cos(p)*Math.cos(q)*Math.sin(y/2)**2;return 12742017.6*Math.asin(Math.sqrt(clamp(h,0,1)))}
export function extrapolate(a,now){
 const age=clamp((now-a.observedAt)/1000,0,MAX_EXTRAPOLATION);
 const [lat,lon]=advance(a.lat,a.lon,a.heading,a.speed*age);
 return {lat,lon,alt:Math.max(100,a.height+a.vertical*age),heading:a.heading};
}
export function smoothPose(prev,target,weight){
 return {lat:prev.lat+(target.lat-prev.lat)*weight,lon:wrapLon(prev.lon+wrapLon(target.lon-prev.lon)*weight),alt:prev.alt+(target.alt-prev.alt)*weight,heading:(prev.heading+wrapLon(target.heading-prev.heading)*weight+360)%360}
}
export const TRAFFIC_PRESETS={low:{near:3000,cap:5,total:28,interval:150},medium:{near:6500,cap:10,total:40,interval:100},ultra:{near:12000,cap:16,total:56,interval:70},max:{near:18000,cap:24,total:64,interval:50}};
function icon(){
 const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d');
 g.fillStyle='#a3ecff';g.strokeStyle='#16344c';g.lineWidth=3;
 g.beginPath();g.moveTo(32,3);g.lineTo(36,10);g.lineTo(36,25);g.lineTo(59,40);g.lineTo(59,45);g.lineTo(36,39);g.lineTo(36,51);g.lineTo(46,58);g.lineTo(46,61);g.lineTo(32,56);g.lineTo(18,61);g.lineTo(18,58);g.lineTo(28,51);g.lineTo(28,39);g.lineTo(5,45);g.lineTo(5,40);g.lineTo(28,25);g.lineTo(28,10);g.closePath();g.fill();g.stroke();return c.toDataURL();
}
export class TrafficView{
 constructor(viewer,C,info){
  this.viewer=viewer;this.C=C;this.info=info;this.tracks=new Map();this.entities=viewer.dataSources.add(new C.CustomDataSource('civil-air-traffic'));this.source=null;this.enabled=true;this.next=0;this.fetching=false;this.lastDraw=0;this.gen=0;this.status='loading';this.snapshot=0;this.icon=icon();
  this.entities.then(s=>this.source=s);
 }
 setEnabled(on){if(this.enabled===on)return;this.enabled=on;this.reset();if(!on)this.info.textContent='Tráfego ADS-B: desligado'}
 reset(){this.gen++;this.tracks.clear();this.source?.entities.removeAll();this.next=0;this.snapshot=0;this.status='loading';}
 async refresh(flight,now){
  if(!this.enabled||this.fetching||now<this.next||document.hidden)return;
  this.fetching=true;this.next=now+45000;const generation=this.gen,c=new AbortController(),timer=setTimeout(()=>c.abort(),14000);
  try{
   const q=new URLSearchParams({lat:flight.lat.toFixed(4),lon:flight.lon.toFixed(4)});const r=await fetch('/api/world/traffic?'+q,{signal:c.signal,cache:'no-store'});
   const d=await r.json();if(generation!==this.gen)return;
   this.status=d.status||'unavailable';this.snapshot=d.fetchedAt||this.snapshot;
   this.next=Date.now()+Math.max(45000,Math.min(86400000,Number(d.nextMs)||45000));
   if(this.status!=='ok'&&this.status!=='stale')return;
   const received=new Set();
   for(const a of (Array.isArray(d.aircraft)?d.aircraft:[]).slice(0,64)){
    if(!a||!/^[a-f0-9]{16}$/.test(a.id)||!['narrow','wide','turbo'].includes(a.model)||!Number.isFinite(a.observedAt)||Date.now()-a.observedAt>MAX_AGE||
       ![a.lat,a.lon,a.height,a.heading,a.speed,a.vertical].every(Number.isFinite))continue;
    if(separation(flight.lat,flight.lon,a.lat,a.lon)>RADIUS_METERS)continue;
    received.add(a.id);let track=this.tracks.get(a.id);
    if(!track){track={data:a,pose:extrapolate(a,Date.now()),entity:null};this.tracks.set(a.id,track)}else if(a.observedAt>=track.data.observedAt)track.data=a;
   }
   if(this.status==='ok')for(const id of [...this.tracks.keys()])if(!received.has(id))this.remove(id);
  }catch{if(generation===this.gen){this.status='unavailable';this.next=Date.now()+60000}}finally{clearTimeout(timer);this.fetching=false}
 }
 remove(id){const track=this.tracks.get(id);if(track?.entity)this.source?.entities.remove(track.entity);this.tracks.delete(id)}
 entityFor(track){
  const C=this.C,a=track.data,asset=visualAsset(a.type,a.model),entity=this.source.entities.add({id:a.id,position:C.Cartesian3.fromDegrees(a.lon,a.lat,a.height),
   model:{uri:'/models/traffic_'+asset+'.glb',scale:visualScale(a.type,a.model),minimumPixelSize:14,maximumScale:3,runAnimations:asset==='at76',show:false},
   billboard:{image:this.icon,width:19,height:19,show:true,verticalOrigin:C.VerticalOrigin.CENTER,disableDepthTestDistance:0}});
  track.entity=entity;return entity;
 }
 update(flight,preset,now){
  if(!this.enabled||!this.source)return;
  if(now>=this.next)this.refresh(flight,now);
  const settings=TRAFFIC_PRESETS[preset]||TRAFFIC_PRESETS.medium;
  const dt=Math.min(.5,(now-this.lastDraw)/1000);if(now-this.lastDraw<settings.interval)return;this.lastDraw=now;
  const C=this.C,visible=[];
  for(const [id,track] of this.tracks){
   if(now-track.data.observedAt>MAX_AGE){this.remove(id);continue}
   const target=extrapolate(track.data,now);const delta=wrapLon(target.heading-track.pose.heading);track.bank=(track.bank||0)+(clamp(delta*.5,-22,22)-(track.bank||0))*Math.min(1,dt*3);track.pose=smoothPose(track.pose,target,1-Math.exp(-2.8*dt));
   const d=separation(flight.lat,flight.lon,track.pose.lat,track.pose.lon);
   if(d>RADIUS_METERS){if(track.entity)track.entity.show=false;continue}
   visible.push({track,d});
  }
  visible.sort((a,b)=>a.d-b.d);let models=0,sprites=0;
  const chosen=visible.slice(0,settings.total),selected=new Set(chosen.map(x=>x.track));
  for(const track of this.tracks.values())if(track.entity&&!selected.has(track))track.entity.show=false;
  for(const {track,d} of chosen){
   const a=track.pose,entity=track.entity||this.entityFor(track);const p=C.Cartesian3.fromDegrees(a.lon,a.lat,a.alt);
   entity.position=p;entity.show=true;
   const pitch=Math.atan2(track.data.vertical,Math.max(25,track.data.speed));const heading=rad(a.heading-90);
   entity.orientation=C.Transforms.headingPitchRollQuaternion(p,new C.HeadingPitchRoll(heading,pitch,radians(track.bank||0)));
   const close=d<settings.near&&models<settings.cap;
   if(close){entity.model.show=true;entity.billboard.show=false;models++}
   else{entity.model.show=false;entity.billboard.show=true;entity.billboard.rotation=-rad(a.heading);sprites++}
  }
  const age=this.snapshot?Math.max(0,Math.floor((now-this.snapshot)/1000)):null;
  const status={loading:'aguardando fonte',unavailable:'fonte indisponível',stale:'dados anteriores',quota:'cota diária esgotada',rate_limited:'limite da API',busy:'aguardando fila',ok:'recebido'}[this.status]||'indisponível';
  this.info.textContent='ADS-B '+status+(age!==null?' · '+age+' s':'')+' · '+visible.length+' civis em 100 km · '+models+' 3D / '+sprites+' ícones · posição estimada';
 }
}
