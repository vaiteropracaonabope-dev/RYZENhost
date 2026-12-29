import {TrafficView} from './traffic-view.mjs';
import {advance,clamp,radians,degrees,wrapLon,splitTile,heightFromRGB,weatherState,weatherUrl,satelliteLayer,satelliteUrl} from './world-policy.mjs';
const C=window.Cesium,$=id=>document.getElementById(id);
const PLACES={rio:[-22.90,-43.19,'Rio de Janeiro'],ny:[40.71,-74.01,'Nova York'],alps:[46.55,12.12,'Alpes'],tokyo:[35.67,139.76,'Tóquio'],cairo:[30.04,31.24,'Cairo'],sydney:[-33.86,151.20,'Sydney'],amazon:[-3.12,-60.02,'Amazônia']};
const PRESETS={low:{ratio:.55,error:8,tiles:70,level:8,clouds:8},medium:{ratio:.75,error:5,tiles:100,level:11,clouds:17},ultra:{ratio:1,error:3,tiles:140,level:13,clouds:28},max:{ratio:1.25,error:2,tiles:180,level:14,clouds:42}};
let prefs={quality:'medium',model:1,warp:1,weather:true,auto:true,traffic:true};
try{const p=JSON.parse(localStorage.skyWorldPrefs||'{}');if(Object.hasOwn(PRESETS,p.quality))prefs.quality=p.quality;if([1,2,3].includes(p.model))prefs.model=p.model;if([1,4,16,64].includes(p.warp))prefs.warp=p.warp;prefs.weather=p.weather!==false;prefs.auto=p.auto!==false;prefs.traffic=p.traffic!==false;}catch{}
function save(){try{localStorage.skyWorldPrefs=JSON.stringify(prefs)}catch{}}
$('quality').value=prefs.quality;$('model').value=String(prefs.model);$('warp').value=String(prefs.warp);$('liveWeather').checked=prefs.weather;$('autoFPS').checked=prefs.auto;$('liveTraffic').checked=prefs.traffic;
let traffic;
let viewer,highLayer,detailLevel=-1,clouds,aircraft,satTimer=0,paused=false,locationName='Rio de Janeiro',weather=null,wxFetched=0,wxAt=null,wxInFlight=false,satInFlight=false,qualityFactor=1,now=0,frameStart=0,frameCount=0,snapshotTime=0;
let cloudAnchor=null;
let flight={lat:-22.90,lon:-43.19,height:1800,heading:35,pitch:0,roll:0,speed:120};
const keys=new Set(),cache=new Map(),pending=new Map(),maxCache=96;let terrainFailures=0,terrainSuccess=0;const terrainRetry=new Map();
const sampleCanvas=document.createElement('canvas');sampleCanvas.width=sampleCanvas.height=256;const ctx=sampleCanvas.getContext('2d',{willReadFrequently:true});
const QUALITY=()=>PRESETS[prefs.quality];
async function fetchTimeout(url,ms=10000){const controller=new AbortController(),t=setTimeout(()=>controller.abort(),ms);try{let r=await fetch(url,{signal:controller.signal,credentials:'omit'});if(r.status===503&&r.headers.get('retry-after')==='2'){await new Promise(r=>setTimeout(r,1250));r=await fetch(url,{signal:controller.signal,credentials:'omit'})}if(!r.ok)throw Error('HTTP '+r.status);return r}finally{clearTimeout(t)}}
function mercatorTile(lat,lon,z){const n=2**z,lr=radians(clamp(lat,-85.0511,85.0511));return {x:clamp(Math.floor((wrapLon(lon)+180)/360*n),0,n-1),y:clamp(Math.floor((1-Math.asinh(Math.tan(lr))/Math.PI)/2*n),0,n-1)}}
function terrainBitmap(z,x,y){
 const key=z+'/'+x+'/'+y;
 if(cache.has(key)){const b=cache.get(key);cache.delete(key);cache.set(key,b);return Promise.resolve(b)}
 if(pending.has(key))return pending.get(key);
 if((terrainRetry.get(key)||0)>Date.now())return Promise.resolve(null);
 if(pending.size>=5)return undefined;
 const promise=(async()=>{let bmp;try{const response=await fetchTimeout('/api/world/terrain/'+key);bmp=await createImageBitmap(await response.blob());ctx.clearRect(0,0,256,256);ctx.drawImage(bmp,0,0,256,256);const rgba=ctx.getImageData(0,0,256,256).data;cache.set(key,rgba);while(cache.size>maxCache)cache.delete(cache.keys().next().value);terrainSuccess++;return rgba}catch(e){terrainFailures++;terrainRetry.set(key,Date.now()+30000);if(terrainRetry.size>200)terrainRetry.delete(terrainRetry.keys().next().value);return null}finally{bmp?.close();pending.delete(key)}})();
 pending.set(key,promise);return promise;
}
function terrainProvider(){
 return new C.CustomHeightmapTerrainProvider({width:33,height:33,tilingScheme:new C.WebMercatorTilingScheme(),credit:'Terrain: Mapzen / AWS Open Data (SRTM, ASTER, GMTED, ETOPO1)',callback(x,y,z){
  const t=splitTile(x,y,z,10),p=terrainBitmap(t.z,t.x,t.y);if(!p)return undefined;
  return p.then(rgba=>{const h=new Float32Array(33*33);if(!rgba)return h;
   for(let j=0;j<33;j++)for(let i=0;i<33;i++){const ix=clamp(Math.round((t.u+t.span*i/32)*255),0,255),iy=clamp(Math.round((t.v+t.span*j/32)*255),0,255),k=4*(iy*256+ix);h[j*33+i]=Math.max(0,heightFromRGB(rgba[k],rgba[k+1],rgba[k+2]));}return h;
  });
 }});
}
function setQuality(reset=true){
 if(reset)qualityFactor=1;
 const p=QUALITY();viewer.resolutionScale=clamp(p.ratio*qualityFactor,.5,1.25);
 viewer.scene.globe.maximumScreenSpaceError=p.error/Math.max(.5,qualityFactor);viewer.scene.globe.tileCacheSize=p.tiles;
 viewer.scene.fxaa=prefs.quality!=='low';viewer.scene.fog.enabled=true;
 if(reset&&detailLevel!==p.level){if(highLayer)viewer.imageryLayers.remove(highLayer,true);detailLevel=p.level;const high=new C.UrlTemplateImageryProvider({url:'/api/world/detail/{z}/{x}/{y}',maximumLevel:p.level,credit:new C.Credit('EOxCloudless 2025 © EOX IT Services GmbH · modified Copernicus Sentinel data · CC BY-NC-SA 4.0')});highLayer=viewer.imageryLayers.addImageryProvider(high);}
 if(highLayer)highLayer.show=prefs.quality!=='low';
 if(clouds)clouds.show=prefs.weather&&qualityFactor>.55;
 save();
}
function setModel(){
 if(aircraft)viewer.entities.remove(aircraft);
 const pos=position();aircraft=viewer.entities.add({position:pos,orientation:C.Transforms.headingPitchRollQuaternion(pos,new C.HeadingPitchRoll(radians(flight.heading-90),0,0)),model:{uri:'/models/aviao_'+prefs.model+'.glb',minimumPixelSize:65,maximumScale:300,scale:1.6,runAnimations:true}});
 save();
}
function position(){return C.Cartesian3.fromDegrees(flight.lon,flight.lat,flight.height)}
function clearKeys(){keys.clear()}
function nameWeather(w){if(w.storm)return 'Trovoada';if(w.snow)return 'Neve';if(w.rain>.05||w.code>=51)return 'Chuva';if(w.cloud>.75)return 'Nublado';if(w.cloud>.25)return 'Parcialmente nublado';return 'Céu limpo'}
function redrawClouds(){
 if(!viewer||!clouds)return;
 clouds.removeAll();cloudAnchor=[flight.lat,flight.lon];if(!weather||!prefs.weather)return;
 const count=Math.round(QUALITY().clouds*weather.cloud);
 for(let i=0;i<count;i++){
  const bearing=i*137.508, distance=750+(i%9)*650;
  const [lat,lon]=advance(flight.lat,flight.lon,bearing,distance);
  const alt=weather.storm?flight.height+250+(i%4)*150:Math.max(1600,flight.height+400)+(i%3)*240;
  const scale=weather.storm?2300:1250;
  clouds.add({position:C.Cartesian3.fromDegrees(lon,lat,alt),scale:new C.Cartesian2(scale+(i%6)*90,scale*.35),maximumSize:new C.Cartesian3(scale*.8,scale*.4,scale*.5),slice:.4,brightness:weather.storm?.48:.88,color:C.Color.WHITE});
 }
}
async function updateWeather(force=false){
 if(!prefs.weather){weather=null;redrawClouds();$('weatherInfo').textContent='Clima atual desligado';return}
 const moved=!wxAt||Math.abs(wxAt[0]-flight.lat)+Math.abs(wrapLon(wxAt[1]-flight.lon))>.45;
 if(wxInFlight||(!force&&Date.now()-wxFetched<600000&&(!moved||Date.now()-wxFetched<90000)))return;
 wxInFlight=true;const requested=[flight.lat,flight.lon];wxFetched=Date.now();
 try{const r=await fetchTimeout('/api/world/weather?lat='+requested[0].toFixed(2)+'&lon='+requested[1].toFixed(2));const j=await r.json();const w=weatherState(j.current);if(!w)throw Error('invalid weather');if(Math.abs(flight.lat-requested[0])+Math.abs(wrapLon(flight.lon-requested[1]))>4)return;
  weather=w;wxAt=requested;if(!prefs.weather)return;
  $('weatherInfo').textContent=nameWeather(w)+' · '+w.temperature+'°C · vento '+Math.round(w.wind)+' km/h\nAtualização do modelo: '+w.time.replace('T',' ')+' UTC';
  redrawClouds();
 }catch(e){$('weatherInfo').textContent=weather?'Clima anterior · atualização indisponível':'Clima indisponível · sem dados simulados como reais';}finally{wxInFlight=false}
}
async function latestSatellite(layer){
 const now=new Date(),earlier=new Date(now.getTime()-(layer.startsWith('IMERG')?24:6)*3600000);
 const iso=d=>d.toISOString().replace(/\.\d{3}Z$/,'Z');
 const url='/api/world/sat-time/'+layer;
 const xml=new DOMParser().parseFromString(await(await fetchTimeout(url,12000)).text(),'text/xml');
 const isoValues=[...xml.querySelectorAll('Domain')].flatMap(n=>n.textContent.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/g)||[]);
 if(!isoValues.length)throw Error('Horário indisponível');return isoValues.sort().at(-1);
}
async function satellite(force=false){
 if($('weatherMap').hidden||satInFlight||(!force&&Date.now()-satTimer<600000))return;
 satInFlight=true;satTimer=Date.now();
 try{
  const layer=satelliteLayer(flight.lon),time=await latestSatellite(layer),z=5,{x,y}=mercatorTile(flight.lat,flight.lon,z);
  const r=await fetchTimeout('/api/world/sat/'+layer+'/'+time+'/'+z+'/'+x+'/'+y,12000),blob=await r.blob();if(!blob.type.startsWith('image/'))throw Error('Imagem inválida');
  $('wxBase').src='/api/world/earth/'+z+'/'+x+'/'+y;const img=$('wxImage');if(img.dataset.object)URL.revokeObjectURL(img.dataset.object);const obj=URL.createObjectURL(blob);img.dataset.object=obj;img.src=obj;
  $('wxLabel').textContent=(layer.startsWith('IMERG')?'NASA IMERG · precipitação':layer.split('_')[0]+' · infravermelho')+' · '+time.replace('T',' ').replace('Z',' UTC');
 }catch(e){$('wxLabel').textContent='Satélite indisponível · atualização pendente';}finally{satInFlight=false}
}
const rain=$('rain'),rainCtx=rain.getContext('2d');const drops=Array.from({length:90},(_,i)=>({x:(i*137%101)/101,y:(i*31%97)/97,v:1.4+(i%6)*.2}));
let lightning=0,nextLightning=0;
function rainDraw(dt,time){
 const w=Math.min(innerWidth,800),h=Math.min(innerHeight,800);if(rain.width!==w||rain.height!==h){rain.width=w;rain.height=h}
 rainCtx.clearRect(0,0,w,h);if(!prefs.weather||!weather)return;
 const n=weather.storm?85:Math.min(65,Math.round(weather.rain*9));if(n){
  rainCtx.lineWidth=1.1;rainCtx.strokeStyle='rgba(185,224,245,.42)';rainCtx.beginPath();
  for(let i=0;i<n;i++){const d=drops[i];d.y+=dt*d.v;d.x+=dt*.25;if(d.y>1)d.y-=1;if(d.x>1)d.x-=1;const x=d.x*w,y=d.y*h;rainCtx.moveTo(x,y);rainCtx.lineTo(x-5,y-17)}rainCtx.stroke();
 }
 if(weather.storm){if(time>nextLightning){lightning=.2;nextLightning=time+5+Math.random()*8}if(lightning>0){rainCtx.fillStyle='rgba(210,233,255,'+(Math.min(.5,lightning*1.7))+')';rainCtx.fillRect(0,0,w,h);lightning-=dt}}
}
function updateCamera(pos){
 if(viewer.scene.light instanceof C.DirectionalLight)viewer.scene.light.direction=C.Cartesian3.negate(C.Cartesian3.normalize(pos,new C.Cartesian3()),new C.Cartesian3());
 const heading=radians(flight.heading);
 viewer.camera.lookAt(pos,new C.HeadingPitchRange(heading+Math.PI,-.15,45));
 viewer.camera.lookAtTransform(C.Matrix4.IDENTITY);
}
function loop(){
 if(!viewer)return;const t=performance.now(),dt=now?Math.min(.10,(t-now)/1000):0;now=t;
 if(!paused&&!document.hidden){
  const axis=(pos,neg)=>Number(keys.has(pos))-Number(keys.has(neg));
  const dir=axis('ArrowRight','ArrowLeft'),pitch=axis('ArrowUp','ArrowDown'),throttle=axis('KeyW','KeyS');
  flight.heading=(flight.heading+dir*dt*45+360)%360;flight.pitch+=(pitch*18-flight.pitch)*Math.min(1,dt*4);flight.roll+=(-dir*28-flight.roll)*Math.min(1,dt*5);
  const Max=[0,125,230,320][prefs.model];flight.speed=clamp(flight.speed+throttle*dt*35,42,Max);
  let meters=flight.speed*dt*prefs.warp;[flight.lat,flight.lon]=advance(flight.lat,flight.lon,flight.heading,meters);
  if(Math.abs(flight.lat)>85.04){flight.lat=clamp(flight.lat,-85.04,85.04);flight.heading=(180-flight.heading+360)%360;}
  if(weather&&prefs.weather){
   [flight.lat,flight.lon]=advance(flight.lat,flight.lon,(weather.direction+180)%360,weather.wind/3.6*dt*prefs.warp*.30);
   if(weather.storm){flight.roll+=Math.sin(t*.012)*dt*5;flight.pitch+=Math.cos(t*.01)*dt*2}
  }
  const ground=viewer.scene.globe.getHeight(C.Cartographic.fromDegrees(flight.lon,flight.lat));flight.height=clamp(flight.height+Math.sin(radians(flight.pitch))*meters,(Number.isFinite(ground)?ground:0)+80,18000);
  const pos=position();aircraft.position=pos;aircraft.orientation=C.Transforms.headingPitchRollQuaternion(pos,new C.HeadingPitchRoll(radians(flight.heading-90),radians(flight.pitch),radians(flight.roll)));updateCamera(pos);
 }
 if(t-snapshotTime>450){snapshotTime=t;
  $('location').textContent=locationName;$('coords').textContent=flight.lat.toFixed(3)+'°, '+flight.lon.toFixed(3)+'°';$('heading').textContent=Math.round(flight.heading)+'°';$('speed').textContent=Math.round(flight.speed*3.6);$('alt').textContent=Math.round(flight.height);
  if(weather&&prefs.weather&&(!cloudAnchor||Math.abs(cloudAnchor[0]-flight.lat)+Math.abs(wrapLon(cloudAnchor[1]-flight.lon))>.055))redrawClouds();
  $('status').textContent='Terreno: '+terrainSuccess+' blocos · '+cache.size+' em cache'+(terrainFailures?' · '+terrainFailures+' falhas de dados':'');
 }
 if(!document.hidden){frameCount++;if(!frameStart)frameStart=t;if(t-frameStart>3000){const fps=frameCount*1000/(t-frameStart);$('fps').textContent=Math.round(fps)+' FPS';frameStart=t;frameCount=0;if(prefs.auto&&fps<35&&qualityFactor>.55){qualityFactor=Math.max(.5,qualityFactor-.15);setQuality(false)}}}
 rainDraw(dt,t/1000);traffic?.update(flight,prefs.quality,Date.now());requestAnimationFrame(loop);
}
function travel(){
 let p=PLACES[$('place').value];if(!p){const lat=Number($('latInput').value),lon=Number($('lonInput').value);if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>85||Math.abs(lon)>180)return alert('Coordenadas inválidas');p=[lat,lon,'Voo livre']}
 traffic?.reset();locationName=p[2];flight={lat:p[0],lon:p[1],height:$('place').value==='alps'?4600:1800,heading:35,pitch:0,roll:0,speed:[0,103,160,210][prefs.model]};weather=null;redrawClouds();wxFetched=0;wxAt=null;paused=false;$('pause').textContent='⏸ Pausar';$('panel').hidden=true;updateWeather(true);satellite(true);
}
async function boot(){
 C.RequestScheduler.maximumRequestsPerServer=8;
 viewer=new C.Viewer('globe',{animation:false,timeline:false,baseLayer:false,baseLayerPicker:false,geocoder:false,sceneModePicker:false,homeButton:false,navigationHelpButton:false,fullscreenButton:false,selectionIndicator:false,infoBox:false,scene3DOnly:true,requestRenderMode:false,shouldAnimate:true,terrainProvider:terrainProvider()});
 viewer.scene.screenSpaceCameraController.enableInputs=false;viewer.scene.globe.showGroundAtmosphere=true;viewer.scene.globe.enableLighting=false;viewer.scene.globe.depthTestAgainstTerrain=true;
 viewer.scene.skyAtmosphere.show=true;viewer.scene.globe.baseColor=C.Color.fromCssColorString('#44738c');viewer.scene.backgroundColor=C.Color.fromCssColorString('#071525');
 const fallback=await C.SingleTileImageryProvider.fromUrl('/world/earth-global.jpg',{credit:new C.Credit('NASA Blue Marble / GIBS')});viewer.imageryLayers.addImageryProvider(fallback);
 const base=new C.UrlTemplateImageryProvider({url:'/api/world/earth/{z}/{x}/{y}',maximumLevel:8,credit:'NASA GIBS Blue Marble'});
 viewer.imageryLayers.addImageryProvider(base);
 viewer.scene.light=new C.DirectionalLight({direction:C.Cartesian3.negate(C.Cartesian3.normalize(position(),new C.Cartesian3()),new C.Cartesian3()),intensity:2});
 traffic=new TrafficView(viewer,C,$('trafficInfo'));traffic.setEnabled(prefs.traffic);clouds=viewer.scene.primitives.add(new C.CloudCollection());setQuality();setModel();updateCamera(position());$('notice').hidden=true;
 updateWeather(true);setInterval(()=>{if(!document.hidden){updateWeather();satellite()}},30000);requestAnimationFrame(loop);
}
$('settings').onclick=()=>{$('panel').hidden=!$('panel').hidden;clearKeys()};$('close').onclick=()=>$('panel').hidden=true;
$('place').onchange=()=>$('custom').hidden=$('place').value!=='custom';
$('pause').onclick=()=>{paused=!paused;$('pause').textContent=paused?'▶ Continuar':'⏸ Pausar';clearKeys()};
$('wxToggle').onclick=()=>{$('weatherMap').hidden=!$('weatherMap').hidden;satellite(true)};
$('quality').onchange=()=>{prefs.quality=$('quality').value;if(viewer){setQuality();redrawClouds()}};
$('model').onchange=()=>{prefs.model=Number($('model').value);if(viewer)setModel()};
$('warp').onchange=()=>{prefs.warp=Number($('warp').value);save()};
$('liveWeather').onchange=()=>{prefs.weather=$('liveWeather').checked;save();updateWeather(true)};
$('autoFPS').onchange=()=>{prefs.auto=$('autoFPS').checked;if(viewer)setQuality()};
$('liveTraffic').onchange=()=>{prefs.traffic=$('liveTraffic').checked;save();traffic?.setEnabled(prefs.traffic)};
$('travel').onclick=()=>{if(viewer)travel()};
addEventListener('keydown',e=>{if(e.target.matches('input,select,button')||!$('panel').hidden)return;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyW','KeyS'].includes(e.code)){e.preventDefault();keys.add(e.code)}if(e.code==='KeyP'&&!e.repeat)$('pause').click();if(e.code==='KeyM'&&!e.repeat)$('wxToggle').click()});
addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',clearKeys);
for(const el of document.querySelectorAll('[data-key]')){el.onpointerdown=e=>{e.preventDefault();el.setPointerCapture(e.pointerId);keys.add(el.dataset.key)};el.onlostpointercapture=()=>keys.delete(el.dataset.key);el.onpointercancel=()=>keys.delete(el.dataset.key)}
boot().catch(e=>{$('notice').textContent='Não foi possível iniciar o globo: '+e.message+' · Abra no Chrome com WebGL 2.';console.error(e)});
