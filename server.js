import {ACTIONS,normalizeInput} from './controles.js'
import http from 'node:http'
import {readFileSync} from 'node:fs'
import {randomBytes,randomInt} from 'node:crypto'
import {WebSocketServer,WebSocket} from 'ws'
import {Match} from './partida.js'
import {pack} from './protocolo.js'
const html=readFileSync(new URL('./ONZE.html',import.meta.url))
const httpd=http.createServer((req,res)=>{
 const path=req.url.split('?')[0]
 if(path==='/health'||path==='/healthz'){res.end('OK');return}
 if(!['/','/ONZE.html','/index.html'].includes(path)){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'})
 res.end(html)
})
const wsServer=new WebSocketServer({noServer:true,maxPayload:512,perMessageDeflate:false})
httpd.on('upgrade',(req,socket,head)=>{
 try{
  if(req.url!=='/ws'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)||wsServer.clients.size>=500)return socket.destroy()
  wsServer.handleUpgrade(req,socket,head,ws=>wsServer.emit('connection',ws))
 }catch{socket.destroy()}
})
const rooms=new Map(),alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function code(){
 let id
 do{id=Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('')}while(rooms.has(id))
 return id
}
const idle=()=>({x:0,z:0,fast:false})
const send=(s,msg)=>{if(s?.readyState===WebSocket.OPEN)s.send(JSON.stringify(msg))}
function both(r,msg){for(const seat of r.seats)send(seat.ws,msg)}
function active(r){return r.seats.length===2&&r.seats.every(s=>s.ws?.readyState===1)}
function roster(r){return r.game.players.map(p=>[p.name,p.no])}
function create(quick){
 const r={id:code(),quick,seats:[],seq:0,events:[],end:Date.now()+300000}
 r.game=new Match(s=>r.events.push(s));r.game.duel=true;rooms.set(r.id,r);return r
}
function seatIn(r,ws,seat){
 if(!seat){
  seat={team:r.seats.length,token:randomBytes(18).toString('hex'),again:false}
  r.seats.push(seat)
 }
 ws.room=r;ws.seat=seat;seat.ws=ws;seat.input=idle();seat.last=0;seat.action=0;seat.actionSeq=0;seat.pendingAction=null
 send(ws,{type:'seat',code:r.id,side:seat.team,token:seat.token,quick:r.quick})
 if(active(r)){
  r.end=0
  both(r,{type:'ready',roster:roster(r)})
  frame(r)
 }else if(r.seats.length===2)send(ws,{type:'hold'})
}
function closeRoom(r,message){
 if(!rooms.delete(r.id))return
 for(const s of r.seats){
  if(s.ws){send(s.ws,{type:'end',message});s.ws.room=null;s.ws.close()}
 }
}
function frame(r){
 const b=pack(r.game,++r.seq)
 if(r.events.length){
  both(r,{type:'events',sounds:r.events.splice(0),roster:roster(r)})
 }
 for(const seat of r.seats)if(seat.ws?.readyState===1&&seat.ws.bufferedAmount<16000)seat.ws.send(b)
}
wsServer.on('connection',ws=>{
 ws.lastPong=Date.now();ws.on('pong',()=>ws.lastPong=Date.now());ws.on('error',()=>ws.terminate())
 const timeout=setTimeout(()=>{if(!ws.room)ws.close()},10000)
 let budget=100,last=Date.now()
 ws.on('message',(data,binary)=>{
  const now=Date.now()
  budget=Math.min(100,budget+(now-last)*.055)-1;last=now
  if(budget<0||binary)return ws.close(1008)
  let m
  try{m=JSON.parse(data)}catch{return ws.close(1007)}
  if(!m||typeof m.type!=='string')return
  if(!ws.room){
   let r=rooms.get(m.code)
   if(m.type==='resume'){
    let seat=r?.seats.find(s=>s.token===m.token)
    if(seat){
     if(seat.ws){seat.ws.room=null;seat.ws.terminate()}
     return seatIn(r,ws,seat)
    }
   }else{
    if(m.type==='quick')r=[...rooms.values()].find(r=>r.quick&&r.seats.length===1&&r.seats[0].ws?.readyState===1)||create(true)
    else if(m.type==='create')r=create(false)
    else if(m.type!=='join'||r?.quick)r=null
    if(r&&r.seats.length<2&&(!r.seats.length||r.seats[0].ws))return seatIn(r,ws)
   }
   send(ws,{type:'end',message:'Sala indisponível, cheia ou expirada.'});ws.close();return
  }
  const r=ws.room,s=ws.seat
  if(m.type==='leave')return closeRoom(r,'O adversário saiu da sala.')
  if(m.type==='ping'){send(ws,{type:'pong',t:Number(m.t)});return}
  if(!active(r))return
  if(m.type==='again'&&r.game.mode==='final'){
   s.again=true
   if(r.seats.every(a=>a.again)){
    r.end=0;r.game.restart()
    for(const a of r.seats){a.again=false;a.input=idle()}
    both(r,{type:'ready',roster:roster(r)})
    frame(r)
   }else both(r,{type:'vote',side:s.team})
  }
  if(m.type!=='input'||!Number.isFinite(m.x)||!Number.isFinite(m.z))return
  s.input=normalizeInput(m.x,m.z,m.fast===true);s.last=now
  if(ACTIONS.has(m.key)){
   const id=Number.isSafeInteger(m.aid)&&m.aid>0?m.aid:0
   if(id&&id<=s.actionSeq){send(ws,{type:'action_ack',aid:id,status:'duplicate'});return}
   if(id)s.actionSeq=id
   if(now-s.action<55){
    // Preserve the newest legitimate tap, but keep only one pending action.
    s.pendingAction={key:m.key,input:s.input,id,expires:now+200}
    if(id)send(ws,{type:'action_ack',aid:id,status:'buffered'})
   }else{
    s.action=now
    const status=r.game.action(m.key,s.input,s.team)
    if(id)send(ws,{type:'action_ack',aid:id,status})
   }
  }
 })
 ws.on('close',()=>{
  clearTimeout(timeout)
  const r=ws.room
  if(!r)return
  ws.seat.ws=null;r.end=Date.now()+25000
  for(const a of r.seats){a.input=idle();a.pendingAction=null}
  both(r,{type:'hold'})
 })
})
let then=performance.now(),bank=0,step=0
setInterval(()=>{
 const now=performance.now(),wall=Date.now()
 bank+=Math.min(.125,(now-then)/1000);then=now
 while(bank>=1/90){
  bank-=1/90;step++
  for(const r of rooms.values()){
   if(r.end&&wall>r.end){closeRoom(r,'Tempo de espera encerrado.');continue}
   if(!active(r)||r.game.mode==='final')continue
   const [a,b]=r.seats
   for(const s of r.seats){
    if(wall-s.last>320)s.input=idle()
    if(s.pendingAction&&wall-s.action>=55){
     const c=s.pendingAction;s.pendingAction=null
     if(c.expires>=wall){s.action=wall;const status=r.game.action(c.key,c.input,s.team);if(c.id)send(s.ws,{type:'action_ack',aid:c.id,status})}
    }
   }
   r.game.step(1/90,a.input,b.input)
   if(step%3===0||r.game.mode==='final')frame(r)
   if(r.game.mode==='final')r.end=wall+120000
  }
 }
},10)
setInterval(()=>{
 for(const s of wsServer.clients){
  if(Date.now()-s.lastPong>30000)s.terminate()
  else if(s.readyState===1)s.ping()
 }
},10000)
httpd.listen(Number(process.env.PORT||3000),process.env.HOST||'0.0.0.0',()=>console.log('ONZE online • http://localhost:'+httpd.address().port))

