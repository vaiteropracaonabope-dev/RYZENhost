import {separatePlayers} from './colisao.js'
// Um quadro inteiro é compartilhado pelos dois clientes. inteiros de 16 bits em little endian.
const states=['kickoff','play','medical','goal','final']
const keys=['x','z','vx','vz','yaw','phase','stamina','wind','windMax','kick','fall','jump','dive','diveSide','turn','reach','receive']
const ballKeys=['x','y','z','vx','vy','vz']
const scale=[500,500,800,800,9000]
const kinds=['cut','head','leg']
export function pack(g,seq){
 const {players,ball}=g.replay||g
 const b=new ArrayBuffer(2*(16+6+22*(keys.length+1)))
 let view=new DataView(b),i=0
 const put=x=>{view.setInt16(i,Math.round(x),true);i+=2}
 ;[seq%32000,states.indexOf(g.mode),g.clock*5,Math.min(30000,g.timer*100),...g.score,g.user.id,g.rival.id,g.last.id,g.owner?.id??-1,g.patient?.id??-1,kinds.indexOf(g.kind),g.scoring||0,Number(!!g.replay),0,0].forEach(put)
 for(const k of ballKeys)put(ball[k]*500)
 for(const p of players){
  keys.forEach((k,j)=>put(p[k]*(scale[j]||6000)))
  put(p.cap?1:0)
 }
 return b
}
export function apply(g,b,first=false){
 const view=new DataView(b);let i=0
 const read=()=>{let n=view.getInt16(i,true);i+=2;return n}
 g.seq=read();const mode=states[read()]
 g.clock=read()/5;g.timer=read()/100;g.score=[read(),read()]
 for(const k of ['user','rival','last','owner','patient'])g[k]=g.players[read()]||null
 g.kind=kinds[read()];g.scoring=read();const replay=!!read();read();read()
 const snap=first||mode!==g.mode||!!g.replay!==replay
 g.mode=mode;g.replay=replay?{players:g.players,ball:g.ball}:null
 function assign(obj,k,val){
  if(snap||!obj.dest)obj[k]=val
  if(!obj.dest)obj.dest={}
  obj.dest[k]=val
 }
 for(const k of ballKeys)assign(g.ball,k,read()/500)
 for(const p of g.players){
  keys.forEach((k,j)=>assign(p,k,read()/(scale[j]||6000)))
  p.cap=!!read()
 }
}
export function smooth(g,dt,localId=-1){
 for(const p of [...g.players,g.ball]){
  if(!p.dest)continue
  const a=1-Math.exp(-dt*(p.id===localId?53:33))
  for(const k in p.dest){
   let d=p.dest[k]-p[k]
   if(k==='yaw')d=Math.atan2(Math.sin(d),Math.cos(d))
   if(k==='phase')d-=Math.round(d)
   p[k]+=d*((k==='x'||k==='z')&&Math.abs(d)>4||k==='diveSide'?1:a)
   if(k==='phase')p[k]=(p[k]+1)%1
  }
 }
 separatePlayers(g.players,2)
}
