import * as T from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { Water } from 'three/addons/objects/Water.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const PRESETS = Object.freeze({
  low: {label:'BAIXO', shadow:0, far:2500, medium:82, sprite:200, env:0, physical:false, water:false, bloom:false, trails:0, exposure:1.1},
  medium: {label:'MÉDIO', shadow:512, far:6500, medium:220, sprite:600, env:1, physical:true, water:false, bloom:false, trails:1, exposure:1.1},
  ultra: {label:'ULTRA', shadow:2048, far:10000, medium:650, sprite:1500, env:1.5, physical:true, water:true, bloom:true, trails:2, exposure:1.1},
  max: {label:'ULTRA MAX', shadow:4096, far:15000, medium:1300, sprite:3000, env:2, physical:true, water:true, bloom:true, trails:3, exposure:1.1},
});
const RATIOS=[.5,.75,1,1.25];
const KEY='skyGraphicsV2';
export function normalizePrefs(raw={}, fallback='medium'){
  return {preset:Object.hasOwn(PRESETS,raw?.preset)?raw.preset:fallback, ratio:RATIOS.includes(raw?.ratio)?raw.ratio:1, auto:raw?.auto!==false};
}
export function lodLevel(distance,p){return distance<p.medium?0:distance<p.sprite?1:2;}
export function adaptiveStep(current, fps){
  if(fps>=35)return current;
  if(current.ratio>.5)return {...current,ratio:RATIOS[Math.max(0,RATIOS.indexOf(current.ratio)-1)]};
  if(current.bloom)return {...current,bloom:false};
  if(current.shadow)return {...current,shadow:false};
  if(current.water)return {...current,water:false};
  return current;
}
function save(p){try{localStorage.setItem(KEY,JSON.stringify(p));}catch{}}
function load(){try{return normalizePrefs(JSON.parse(localStorage.getItem(KEY)||'null'),localStorage.skyQuality==='low'?'low':'medium')}catch{return normalizePrefs()}}
function waveNormals(){
  const size=128, data=new Uint8Array(size*size*4), tau=Math.PI*2;
  function h(x,y){return .55*Math.sin(tau*(x*3+y*2)/size)+.34*Math.cos(tau*(x*7-y*5)/size)+.19*Math.sin(tau*(x*11+y*13)/size)}
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const n=new T.Vector3((h(x-1,y)-h(x+1,y))*1.4,(h(x,y-1)-h(x,y+1))*1.4,1).normalize();
    const j=(y*size+x)*4;data[j]=(n.x*.5+.5)*255;data[j+1]=(n.y*.5+.5)*255;data[j+2]=(n.z*.5+.5)*255;data[j+3]=255;
  }
  const tex=new T.DataTexture(data,size,size,T.RGBAFormat);
  tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.generateMipmaps=true;tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.needsUpdate=true;return tex;
}
export class Graphics {
  constructor({renderer,scene,camera,sun,hemi,legacySky,sea,sunDir,terrain,detailGroup,clouds,common}){
    Object.assign(this,{renderer,scene,camera,sun,hemi,legacySky,sea,sunDir,terrain,detailGroup,clouds,common});
    this.prefs=load();this.materials=new Set();this.stage=null;this.composer=null;this.reflect=null;this.env=null;
    this.frameCount=0;this.sampleStart=0; this.effective={};
    renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;renderer.outputColorSpace=T.SRGBColorSpace;renderer.shadowMap.type=T.PCFSoftShadowMap;
    this.physicalSky=new Sky(); this.physicalSky.frustumCulled=true;this.physicalSky.renderOrder=-100;
    this.physicalSky.scale.setScalar(10000);const u=this.physicalSky.material.uniforms;
    u.turbidity.value=3.1;u.rayleigh.value=2.5;u.mieCoefficient.value=.0035;u.mieDirectionalG.value=.81;u.sunPosition.value.copy(sunDir);
    this.styleSky(this.physicalSky,true);
    scene.add(this.physicalSky);
    this.lowSea=new T.MeshBasicMaterial({color:0x285e76});
    this.oldSea=sea.material;
    this.sun.target.position.set(0,0,0);scene.add(this.sun.target);
    this.sun.shadow.camera.near=1;this.sun.shadow.camera.far=440;
    Object.assign(this.sun.shadow.camera,{left:-120,right:120,top:120,bottom:-120});this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.bias=-.0003;this.sun.shadow.normalBias=.25;
    this.trails=new WingTrails(scene);
    this.resetEffective();this.apply();
  }
  get preset(){return PRESETS[this.prefs.preset]}
  resetEffective(){const p=this.preset;this.effective={ratio:this.prefs.ratio,bloom:p.bloom,shadow:!!p.shadow,water:p.water}}
  bindStage(stage){this.stage=stage;this.apply()}
  register(root){root.traverse(o=>{if(!o.isMesh)return;o.frustumCulled=true;o.castShadow=true;o.receiveShadow=true;
    for(const m of Array.isArray(o.material)?o.material:[o.material])if(m?.isMeshStandardMaterial){if(!this.materials.has(m)&&m.name?.includes('Pós-combustor')){m.emissive.set(0xff9e47);m.emissiveIntensity=2.6;}this.materials.add(m);m.envMapIntensity=this.preset.env;}})}
  setPrefs(next){this.prefs=normalizePrefs({...this.prefs,...next});save(this.prefs);this.resetEffective();this.sampleStart=0;this.frameCount=0;this.apply()}
  styleSky(sky,clouds){
    const m=sky.material;
    m.uniforms.skyNoise={value:this.common.noiseImg.value};m.uniforms.skyTime=this.common.time;m.uniforms.hasClouds={value:clouds?1:0};
    m.fragmentShader='uniform sampler2D skyNoise;uniform float skyTime;uniform float hasClouds;\n'+m.fragmentShader;
    m.fragmentShader=m.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );',`
      retColor*=mix(0.50,1.0,sundisk);
      if(hasClouds>0.5 && direction.y>0.025){
        vec2 cp=direction.xz/max(0.08,direction.y)*0.036+vec2(skyTime*0.000035,0.12);
        float a=texture2D(skyNoise,cp).r;
        float b=texture2D(skyNoise,cp*2.03+0.17).r;
        float c=texture2D(skyNoise,cp*4.1-0.23).r;
        float coverage=smoothstep(0.55,0.72,a*.56+b*.29+c*.15)*smoothstep(.025,.12,direction.y);
        vec3 cloudColor=mix(vec3(.30,.39,.48),vec3(.95,.79,.60),pow(max(0.,cosTheta),5.0)*.55+.22);
        retColor=mix(retColor,cloudColor,coverage*.78);
      }
      gl_FragColor = vec4( retColor, 1.0 );`);
  }
  ensureEnv(){
    if(this.env)return;const pm=new T.PMREMGenerator(this.renderer), s=new T.Scene(), k=new Sky();
    k.scale.setScalar(10000);for(const name of ['turbidity','rayleigh','mieCoefficient','mieDirectionalG'])k.material.uniforms[name].value=this.physicalSky.material.uniforms[name].value;
    k.material.uniforms.sunPosition.value.copy(this.sunDir);this.styleSky(k,false);s.add(k);this.env=pm.fromScene(s,0.03,.1,20000);pm.dispose();k.geometry.dispose();k.material.dispose();
  }
  ensureWater(){
    if(this.reflect)return;
    this.reflect=new Water(this.sea.geometry,{textureWidth:512,textureHeight:512,waterNormals:waveNormals(),sunDirection:this.sunDir.clone(),sunColor:0xffe4bc,waterColor:0x235e6a,distortionScale:2.7,fog:true});
    this.reflect.rotation.copy(this.sea.rotation);this.reflect.position.copy(this.sea.position);this.reflect.position.y+=.025;this.reflect.frustumCulled=true;this.scene.add(this.reflect);
  }
  ensureComposer(){
    if(this.composer)return;
    const c=new EffectComposer(this.renderer);
    this.renderPass=new RenderPass(this.scene,this.camera);
    this.bloomPass=new UnrealBloomPass(new T.Vector2(1,1),.15,.48,1.05);
    c.addPass(this.renderPass);c.addPass(this.bloomPass);c.addPass(new OutputPass());this.composer=c;
  }
  apply(){
    const p=this.preset,e=this.effective,r=this.renderer,cap=r.capabilities.maxTextureSize;
    if(p.env)this.ensureEnv();
    this.scene.environment=p.env?this.env.texture:null;this.scene.environmentIntensity=.7;
    if(this.stage){this.stage.environment=this.scene.environment;this.stage.environmentIntensity=.65;}
    for(const m of this.materials)m.envMapIntensity=p.env;
    this.physicalSky.visible=p.physical;this.legacySky.visible=!p.physical;
    this.camera.far=p.far;this.camera.updateProjectionMatrix();
    this.scene.fog.density=this.prefs.preset==='low'?.00045:.00010;this.scene.fog.color.set(0x82a6bd);
    this.sun.intensity=p.physical?2.15:1.8;this.sun.color.set(p.physical?0xffd6a2:0xfff4dc);this.hemi.intensity=p.physical?.85:1.45;
    this.clouds.visible=p.physical;for(const g of this.detailGroup)g.visible=this.prefs.preset!=='low';
    this.common.detail.value=p.physical?1:0;
    r.shadowMap.enabled=e.shadow;this.sun.castShadow=e.shadow;
    if(e.shadow){const s=Math.min(cap,p.shadow);if(this.sun.shadow.mapSize.x!==s){this.sun.shadow.map?.dispose();this.sun.shadow.map=null;this.sun.shadow.mapSize.set(s,s)}}
    for(const o of this.terrain){o.material=p.physical?o.userData.pbr:o.userData.legacy;o.receiveShadow=e.shadow;}
    if(e.water)this.ensureWater();
    this.sea.visible=!e.water;this.sea.material=this.prefs.preset==='low'?this.lowSea:this.oldSea;
    if(this.reflect)this.reflect.visible=e.water;
    if(e.bloom)this.ensureComposer();
    this.trails.setQuality(p.trails);
    this.resize();this.syncUI();
  }
  resize(){
    let dpr=(window.devicePixelRatio||1)*this.effective.ratio;if(this.effective.ratio===1.25)dpr=Math.min(dpr,2.5);dpr=Math.min(dpr,this.renderer.capabilities.maxTextureSize/Math.max(innerWidth,innerHeight));
    this.renderer.setPixelRatio(dpr);this.renderer.setSize(innerWidth,innerHeight,false);
    if(this.composer){this.composer.setPixelRatio(dpr);this.composer.setSize(innerWidth,innerHeight)}
  }
  syncUI(){
    const p=this.prefs,e=this.effective;const $=id=>document.getElementById(id);
    if($('quality'))$('quality').value=p.preset;
    if($('renderRatio'))$('renderRatio').value=String(p.ratio);
    if($('autoFPS'))$('autoFPS').checked=p.auto;
    if($('actualQuality'))$('actualQuality').textContent='Ativo: '+Math.round(e.ratio*100)+'% · sombras '+(e.shadow?'on':'off')+' · bloom '+(e.bloom?'on':'off')+' · água '+(e.water?'reflexiva':'leve');
  }
  sample(now, active){
    if(!active||document.hidden){this.sampleStart=0;this.frameCount=0;return}
    if(!this.sampleStart){this.sampleStart=now;this.frameCount=0;return}
    this.frameCount++;const elapsed=now-this.sampleStart;if(elapsed<3000)return;
    const fps=this.frameCount*1000/elapsed;this.sampleStart=now;this.frameCount=0;
    const el=document.getElementById('fpsCounter');if(el){el.textContent=Math.round(fps)+' FPS';el.dataset.low=String(fps<35)}
    if(this.prefs.auto){const next=adaptiveStep(this.effective,fps);if(next!==this.effective){this.effective=next;this.apply();}}
  }
  draw(time,player,dt){
    this.legacySky.position.copy(this.camera.position);this.legacySky.scale.setScalar(this.camera.far*.85/15900);
    this.physicalSky.position.copy(this.camera.position);this.physicalSky.scale.setScalar(this.camera.far*.75);
    this.common.time.value=time;if(this.reflect)this.reflect.material.uniforms.time.value=time*.72;
    const pos=player?.pos||this.camera.position;this.sun.target.position.copy(pos);this.sun.position.copy(pos).addScaledVector(this.sunDir,190);
    this.trails.update(player,dt);
    if(this.effective.bloom&&this.composer){this.composer.render(dt)}else{this.renderer.render(this.scene,this.camera)}
  }
}
class WingTrails{
  constructor(scene){
    this.scene=scene;this.max=112;this.history=[[],[]];this.clock=0;this.quality=0;this.last=null;
    const positions=new Float32Array(this.max*2*3),alpha=new Float32Array(this.max*2);
    this.geometry=new T.BufferGeometry();this.geometry.setAttribute('position',new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage));this.geometry.setAttribute('a',new T.BufferAttribute(alpha,1).setUsage(T.DynamicDrawUsage));
    this.material=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{},vertexShader:'attribute float a; varying float v; void main(){v=a;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying float v;void main(){gl_FragColor=vec4(.88,.94,1.,v);}'});
    this.lines=new T.LineSegments(this.geometry,this.material);this.lines.frustumCulled=true;this.lines.visible=false;this.scene.add(this.lines);
    this.geometry.setDrawRange(0,0);
  }
  setQuality(q){this.quality=q;if(!q)this.clear()}
  clear(){this.history.forEach(a=>a.length=0);this.last=null;this.lines.visible=false}
  update(s,dt){
    if(!s||!this.quality){this.clear();return}
    if(this.last&&(this.last.distanceTo(s.pos)>80||s.snap))this.clear();
    if(!this.last)this.last=s.pos.clone();else this.last.copy(s.pos);this.clock+=dt;
    const active=s.speed>27 && (s.model!==0||s.pos.y>240);
    const life=2+this.quality*.65;
    for(const a of this.history){for(const p of a)p.age+=dt;while(a.length&&a[0].age>life)a.shift()}
    if(active&&this.clock>.082){this.clock=0;
      const offsets=[3.35,3.7,4.3];for(let j=0;j<2;j++){const x=(j?1:-1)*offsets[s.model];this.history[j].push({p:new T.Vector3(x,-.12,.75).applyQuaternion(s.q).add(s.pos),age:0});if(this.history[j].length>this.max/2)this.history[j].shift()}
    }
    let n=0;const ps=this.geometry.attributes.position,as=this.geometry.attributes.a,box=new T.Box3();
    for(const a of this.history)for(let i=1;i<a.length&&n+2<=ps.count;i++){for(const k of [i-1,i]){const v=a[k];ps.setXYZ(n,v.p.x,v.p.y,v.p.z);as.setX(n,.62*Math.max(0,1-v.age/life));box.expandByPoint(v.p);n++}}
    this.geometry.setDrawRange(0,n);ps.needsUpdate=as.needsUpdate=true;this.lines.visible=n>0;if(n)this.geometry.boundingSphere=box.getBoundingSphere(new T.Sphere());
  }
}
