import {separatePlayers,hitFrame,deflectBody,BALL_RADIUS} from './colisao.js'
export const {sin,cos,abs,PI,hypot,min,max,atan2,sqrt,exp}=Math
export const clamp=(a,l=0,h=1)=>max(l,min(h,a)), angle=a=>atan2(sin(a),cos(a))
export const dist=(a,b)=>hypot(a.x-b.x,a.z-b.z)
const clubs=[['Duarte','César','Muniz','Vidal','Moraes','Lira','Lopes','Natan','Caio','Bento','Gomes'],['Bastos','Gil','Melo','Sales','Reis','Nuno','André','Rocha','Cruz','Mota','Rios']]
const formation=[[-49,0,1],[-28,-22,2],[-32,-8,3],[-32,8,4],[-28,22,6],[-18,-3,5],[-12,13,8],[-9,-15,10],[-3,-24,7],[-1,0,9],[-4,23,11]]
const blank=()=>({vx:0,vz:0,stamina:1,receive:0,wind:0,windMax:1,phase:0,kick:0,jump:0,block:0,fall:0,dive:0,diveSide:1,reach:0,turn:0})
export class Match{
 constructor(signal=()=>{}){
  this.signal=signal; this.arcade=0;this.spare=[0,0]
  this.players=clubs.flatMap((names,team)=>names.map((name,i)=>({id:team*11+i,team,sign:1-2*team,i,name,no:formation[i][2],mass:68+(i*7+team*4)%17,cap:false})))
  this.restart()
 }
 restart(){
  this.opened=false;this.late=false;this.danger=false;this.commentAt=-10;this.passCount=0;this.clock=0;this.score=[0,0];this.elapsed=0;this.spare=[0,0];this.events=0;this.safety=0
  for(const p of this.players){p.cap=false;p.name=clubs[p.team][p.i];p.no=formation[p.i][2]}
  this.start(0)
 }
 start(team){
  for(const p of this.players){
   const [x,z]=formation[p.i],kick=p.team===team
   Object.assign(p,blank(),{x:p.sign*(p.i===9?(kick?-.53:-10):x),z:p.sign*z,yaw:p.sign*PI/2})
   if(p.i===6&&kick){p.x=-4.8*p.sign;p.z=5*p.sign}
   if(p.i===7&&!kick){p.x=-12*p.sign;p.z=-5*p.sign}
  }
  this.ball={x:0,z:0,y:.11,vx:0,vz:0,vy:0,spin:0}
  this.user=this.players[9];this.rival=this.players[20];this.owner=this.players[9+11*team];this.last=this.owner
  this.passCount=0;this.receiver=null;this.commands=[null,null];this.mode='kickoff';this.queue=null;this.timer=0;this.safe=0;this.shot=false;this.trail=[];this.replay=null;this.aiTime=0;this.lock=this.lockB=0
 }
 nearest(team,b=this.ball,skip=null,goalie=false){
  let d=1e6,result
  for(const p of this.players)if(p.team===team&&p!==skip&&(p.i||goalie)){
   const k=dist(p,b)+(p.fall>0?15:0)+p.block*1.5
   if(k<d){d=k;result=p}
  }
  return result
 }
 hold(p,shield=.39){
  const b=this.ball
  if(this.mode==='play'&&shield<.7){
   if(this.last.team!==p.team){this.signal('@steal');this.passCount=0;if(this.elapsed-this.commentAt>7&&p.x*p.sign<5&&hypot(p.vx,p.vz)>2){this.signal('@counter');this.commentAt=this.elapsed}}
   else if(p.no<12){this.signal('@p'+p.id);if(++this.passCount>=4&&this.elapsed-this.commentAt>10){this.signal('@build');this.passCount=0;this.commentAt=this.elapsed}}
  }
  if(this.queue)this.queue.p.wind=0
  this.queue=null
  const impact=hypot(b.vx-p.vx,b.vz-p.vz)
  // O primeiro toque amortece a componente normal da velocidade de chegada.
  if(!this.arcade&&impact>3){
   p.receive=clamp(.075+impact*.007,.13,.28)
   p.vx+=b.vx*.047;p.vz+=b.vz*.047
   p.yaw+=clamp(angle(atan2(-b.vx,-b.vz)-p.yaw),-.53,.53)
  }
  if(dist(b,p)>1.6){b.x=p.x+.53*sin(p.yaw);b.z=p.z+.53*cos(p.yaw)}

  this.ball.vx=this.ball.vy=this.ball.vz=this.ball.spin=0;this.ball.y=.11;this.owner=this.last=p;this.receiver=null;this.shot=false;this.safe=shield
  this.aiTime=0;this.lock=this.lockB=0
  p.wind=0;if(!p.team)this.user=p
  else this.rival=p
 }
 // A tap shortly before the intended player receives the ball is queued once.
 // This runs identically offline and on the authoritative multiplayer server.
 action(key,input={x:0,z:0},side=0,buffer=true){
  if(side&&!this.duel)return 'unavailable'
  if(this.mode==='goal'){if(!this.duel&&this.timer>.62)this.start(1-this.scoring);return 'waiting'}
  if(this.mode==='final'||this.mode==='medical')return 'waiting'
  if(this.mode==='kickoff'&&this.owner.team!==side)return 'waiting'
  if(this.mode==='kickoff'){this.mode='play';this.signal('whistle')}
  if(this.mode!=='play')return 'waiting'
  let p=side?this.rival:this.user
  if(key==='switch'||(key==='pass'&&this.owner?.team!==side&&this.receiver?.team!==side)){
   const q=this.nearest(side,this.ball,p)
   if(q){if(side){this.rival=q;this.lockB=.85}else{this.user=q;this.lock=.85}}
   return 'switch'
  }
  if(this.owner?.team===side){
   p=this.owner
   if(side)this.rival=p;else this.user=p
   if(!this.queue&&p.fall<=0&&p.kick<.13){this.prepare(p,key,input);return 'executed'}
  }else if(this.receiver?.team===side&&!this.owner&&this.receiver===p&&dist(p,this.ball)<11){
   // First-touch passing/shooting survives a short approach to the ball.
  }else if(p.fall<=0&&p.block<=0){
   if(key==='pass')return 'waiting'
   if(key==='cross'||(this.ball.y>1&&dist(this.ball,p)<3)){p.jump=.76;p.block=.68}
   else if(!this.owner&&dist(p,this.ball)<1.7&&this.ball.y<.7)this.kick(p,'shoot',input)
   else {
    const dx=this.ball.x-p.x,dz=this.ball.z-p.z,d=hypot(dx,dz)
    if(d<2.35){p.yaw=atan2(dx,dz);p.reach=.35;p.block=.44;p.vx+=sin(p.yaw)*2.4;p.vz+=cos(p.yaw)*2.4}
    else return 'far'
   }
   return 'executed'
  }
  if(buffer){
   this.commands[side]={key,input:{...input},expires:this.elapsed+.45,player:p.id}
   return 'buffered'
  }
  return 'busy'
 }
 flushCommands(){
  for(let side=0;side<2;side++){
   const c=this.commands[side];if(!c)continue
   if(c.expires<this.elapsed||this.mode!=='play'){this.commands[side]=null;continue}
   const selected=side?this.rival:this.user
   if(this.owner?.team===side||selected.id===c.player){
    const result=this.action(c.key,c.input,side,false)
    if(result!=='busy')this.commands[side]=null
   }else this.commands[side]=null
  }
 }
 passTarget(p,input){
  let best=-1e5,q
  const l=hypot(input.x,input.z),dx=l?input.x/l:p.sign,dz=l?input.z/l:0
  for(const m of this.players)if(m!==p&&p.team===m.team&&m.fall<=0&&m.i){
   const d=dist(m,p)||1,c=((m.x-p.x)*dx+(m.z-p.z)*dz)/d
   let score=c*(l?15:6)-abs(d-12)*.29+min(dist(m,this.nearest(1-p.team,m)),9)*.27
   if(this.clock<.01&&m.i===6)score+=8
   if(score>best){best=score;q=m}
  }
  return q
 }
 prepare(p,type,input={x:0,z:0}){
  if(this.arcade){this.kick(p,type,input);return}
  if(this.queue)return
  const target=type==='shoot'?null:this.passTarget(p,input)
  const aim=atan2((target?.x??(52.6*p.sign))-p.x,(target?.z??0)-p.z)
  const wind=(type==='pass'?.068:type==='cross'?.12:.125)+min(.085,abs(angle(aim-p.yaw))*.029)+p.receive*.33
  this.queue={p,type,input:{...input},target,wind,aim}
  p.wind=p.windMax=wind
 }
 kick(p,type,input={x:0,z:0},recipient=null){
  const b=this.ball,shot=type==='shoot',lob=type==='cross',s=p.sign
  let r=shot?null:recipient||this.passTarget(p,input),d=r?dist(p,r):hypot(52.6*s-p.x,p.z),v=shot?27+2*this.arcade:clamp(9+d*.45,11,24)
  let tx=52.9*s,tz=clamp((input.z||-Math.sign(p.z||1)*.79)*3.1,-3.06,3.06)
  if(r){tx=clamp(r.x+r.vx*d/v*.63,-49,49);tz=clamp(r.z+r.vz*d/v*.68,-31,31)}
  const a=atan2(tx-p.x,tz-p.z)
  if(b.y<.65){b.x=p.x+sin(a)*.67;b.z=p.z+cos(a)*.67;b.y=.16}
  b.vx=v*sin(a);b.vz=v*cos(a)
  b.vy=b.y>1?-.6:shot?clamp(d*.216,2.1,7.6):lob?clamp(d*5.1/v,4.1,10.8):min(1.3,d*.053)
  b.spin=shot?-Math.sign(tz)*.059:0
  this.owner=null;this.receiver=r;this.safe=.14;this.last=p;this.shot=shot;this.strikeTime=this.elapsed
  p.kick=this.arcade?.41:.32;p.wind=0;p.block=.29;p.yaw=a
  if(r&&r.team&&this.duel){this.rival=r;this.lockB=min(2,d/v+.45)}
  if(r&&!r.team){this.user=r;this.lock=min(2,d/v+.45)}
  this.signal('kick')
  if(b.y>1)this.signal('@header')
  else if(shot)this.signal('@shot')
  else if(lob)this.signal('@cross')
  else this.signal('@pass')
 }
 move(p,x,z,speed,dt,face=false){
  const d=hypot(x,z)||1,k=min(speed,d*3.6),sprint=k>6.2
  let vx=x*k/d,vz=z*k/d
  if(!this.arcade){
   const turn=abs(angle(atan2(vx,vz)-p.yaw))
   const traction=1-.25*clamp((turn-.35)/2.2)
   const control=clamp(1-p.receive*1.3-p.wind*.9,.52,1)
   vx*=traction*control;vz*=traction*control
  }
  if(p.fall>0||p.dive>0){vx=0;vz=0}
  const dv=hypot(vx-p.vx,vz-p.vz),f=min(1,(this.arcade?40:hypot(vx,vz)<.15?27:20)*dt/(dv||1))
  p.vx+=(vx-p.vx)*f;p.vz+=(vz-p.vz)*f
  const actual=hypot(p.vx,p.vz)
  let a=atan2(p.vx,p.vz)
  if(face||actual<.24)a=atan2(this.ball.x-p.x,this.ball.z-p.z)
  if(this.queue?.p===p)a=this.queue.aim
  const rotation=this.arcade?12.0:11.8-.32*min(8,actual)
  let rot=clamp(angle(a-p.yaw),-dt*rotation,dt*rotation)
  if(p===this.owner&&actual<.24&&!this.queue)rot=0
  if(p.kick>.26||p.fall>0||p.dive>0||p.jump>.65)rot=0
  p.yaw=angle(p.yaw+rot);p.turn+=(rot/(dt*7)-p.turn)*dt*9
  p.x=clamp(p.x+dt*p.vx,-52,52);p.z=clamp(p.z+dt*p.vz,-33.65,33.65)
  p.phase=(p.phase+dt*actual/(1.18+.20*actual))%1
  p.stamina=clamp(p.stamina+dt*(sprint?-.032:.017),.05,1)
 }
 medical(p,kind){
  if(!p)return
  this.afterGoal=this.mode==='goal';this.replay=null;this.trail=[];this.signal('@med');this.mode='medical';this.queue=null;this.patient=p;this.kind=kind;this.timer=0;this.saved=p.team
  this.commands=[null,null];this.owner=this.receiver=null;this.shot=false;this.signal('whistle')
  this.ball.vx=this.ball.vz=this.ball.vy=0;this.ball.y=.11
  for(const m of this.players){
   if(m===p)continue
   const radius=dist(m,p)
   if(radius<3){m.x=p.x+3.45*(m.x-p.x)/(radius||1);m.z=p.z+3.45*(m.z-p.z)/(radius||1)}
   m.vx=m.vz=m.wind=m.kick=m.jump=m.reach=m.turn=0
   m.yaw=atan2(p.x-m.x,p.z-m.z)
  }
  this.ball.z=clamp(p.z+sin(p.yaw)*2.15,-33.9,33.9);this.ball.x=clamp(p.x-cos(p.yaw)*2.15,-52,52);p.fall=3.5;p.jump=0;p.receive=p.wind=p.kick=p.reach=p.dive=0;p.vx=p.vz=0;this.safety=20
 }
 treatment(dt){
  separatePlayers(this.players)
  const p=this.patient,t=this.timer,serious=this.kind!=='cut'
  p.fall=clamp(3.5-t*.79,1.05,3.5)
  if(t>3.7&&!serious){p.cap=true;p.fall=max(0,4.88-t)}
  if(t>5.6){
   if(serious){
    p.no=12+this.spare[p.team]++;p.name=['Paiva','Ramos','Souto','Alves','Carmo','Castro'][this.spare[p.team]%6]
    p.cap=false;p.stamina=1;this.signal('@sub');this.signal('Substituição  •  '+p.no+'  '+p.name)
   }
   p.fall=0;if(this.afterGoal){this.start(1-this.scoring);return}
   this.ball.x=p.x;this.ball.z=p.z;this.hold(p,1.25);this.mode='play';this.timer=0
  }
 }
 contact(dt){
  for(const p of this.players)for(let j=p.id+1;j<22;j++){
   const q=this.players[j],d=dist(p,q)
   if(d>.7||p.fall>0||q.fall>0||p.dive>0||q.dive>0)continue
   const nx=d?(p.x-q.x)/d:Math.cos((p.id*13+q.id)*2.399963),nz=d?(p.z-q.z)/d:Math.sin((p.id*13+q.id)*2.399963),rel=(q.vx-p.vx)*nx+(q.vz-p.vz)*nz
   const v=max(0,rel)*1.18/(p.mass+q.mass)
   for(const m of [p,q]){
    let sign=m===p?1:-1,imp=v*(m===p?q.mass:p.mass)
    m.vx+=sign*nx*imp;m.vz+=sign*nz*imp
    m.x+=sign*nx*(.7-d)*.51;m.z+=sign*nz*(.7-d)*.51
   }
   if(p.team===q.team||rel<7.5)continue
   const hit=p.mass<q.mass?p:q,head=p.jump>.1&&q.jump>.1
   if(this.safety<=0&&(head||rel>12.1)&&Math.random()<(head?.32:.105)){
    this.medical(hit,head?(rel>11?'head':'cut'):'leg');return
   }
   if(rel>10.6){hit.fall=1.57;if(hit===this.owner){this.owner=null;this.safe=.24;hit.wind=0}}
  }
  separatePlayers(this.players)
 }
 step(dt,u,other={x:0,z:0,fast:false}){
  this.timer+=dt
  if(this.mode==='final')return
  if(this.mode==='medical'){this.treatment(dt);return}
  if(this.mode==='goal'){
   // A corrida continua durante a comemoração, fora da gravação do lance.
   if(this.timer<1.43)for(const p of this.players){
    const star=p===this.last
    p.kick=max(0,p.kick-dt);p.jump=max(0,p.jump-dt);p.dive=max(0,p.dive-dt);p.reach=0
    p.fall=max(0,p.fall-dt)
    if(star){
     const a=p.sign*(p.sign*p.x<48?.82:.01)
     p.yaw+=angle(a-p.yaw)*min(1,dt*4)
     const v=3.8-1.6*this.timer
     p.vx=sin(p.yaw)*v;p.vz=cos(p.yaw)*v
    }else{p.vx*=exp(-dt*4);p.vz*=exp(-dt*4)}
    p.turn*=exp(-dt*6)
    const v=hypot(p.vx,p.vz)
    p.x=clamp(p.x+dt*p.vx,-52,52);p.z=clamp(p.z+dt*p.vz,-33,33)
    p.phase=(p.phase+dt*v/(1.36+.263*v))%1
   }
   separatePlayers(this.players)
   if(this.timer>1.43)this.replay=this.trail[min(this.trail.length-1,Math.floor((this.timer-1.43)*19))]
   if(this.timer>2.05+this.trail.length/19)this.start(1-this.scoring)
   return
  }
  if(this.mode==='kickoff'){
   if(this.owner.team&&!this.duel){if(this.timer>1.25){this.mode='play';this.prepare(this.owner,'pass')}return}
   const serve=this.owner.team?other:u
   if(!serve.x&&!serve.z){if(!this.duel||this.timer<12)return;this.prepare(this.owner,'pass')}
   this.mode='play';this.signal('whistle')
  }
  if(!this.opened){this.opened=true;this.signal('@start')}
  if(!this.late&&this.clock>=5040){this.late=true;this.signal('@late')}
  const dangerous=this.owner&&this.owner.i&&this.owner.x*this.owner.sign>34&&abs(this.owner.z)<18
  if(dangerous&&!this.danger)this.signal('@attack')
  this.danger=!!dangerous
  this.elapsed+=dt;this.flushCommands();this.clock+=dt*20;this.safety-=dt;this.safe-=dt;this.lock-=dt;this.lockB-=dt;this.aiTime+=dt
  if(this.clock>=5400){this.mode='final';this.signal('whistle');this.signal('@end'+(this.score[0]===this.score[1]?2:+(this.score[1]>this.score[0])));return}
  if(this.queue){
   const {p,type,input,target}=this.queue
   if(this.owner!==p){this.queue=null;p.wind=0}
   else if((p.wind-=dt)<=0){this.queue=null;this.kick(p,type,input,target)}
  }
  let b=this.ball,o=this.owner
  const target={x:b.x+b.vx*.29,z:b.z+b.vz*.29},red=this.nearest(0,target),blue=this.nearest(1,target)
  if(!this.duel)this.rival=o?.team?o:blue
  else if(this.lockB<=0&&(!o||!o.team)&&blue!==this.rival&&dist(this.rival,target)>dist(blue,target)+3.4)this.rival=blue
  if(this.lock<=0&&(!o||o.team)&&red!==this.user&&dist(this.user,target)>dist(red,target)+3.4)this.user=red
  for(const p of this.players){
   for(const k of ['jump','kick','fall','dive','reach','block','receive'])p[k]=max(0,p[k]-dt)
   const s=p.sign,dx=b.x-p.x,dz=b.z-p.z,d=hypot(dx,dz),mine=this.last.team===p.team
   const sp=(5.25+p.stamina*1.55)*(this.arcade?1.21:1)
   if(p===this.user||(this.duel&&p===this.rival)){
    const cmd=p.team?other:u
    let assist=(p===this.receiver||(!o&&p===(p.team?blue:red)))&&!cmd.x&&!cmd.z
    if(assist&&p===this.receiver&&b.y>1.28&&b.y<2.53&&d<1.95&&!p.block&&b.vy<0){
     p.jump=.73;p.block=.8
    }
    this.move(p,assist?target.x-p.x:cmd.x*4,assist?target.z-p.z:cmd.z*4,assist?sp:sp*(cmd.fast?1.24:this.arcade?.94:.83),dt)
   }else if(!p.i){
    const goalieX=-s*(50-clamp(1+dx*s*.08,0,4)),goalieZ=clamp(b.z*.33,-3,3)
    let time=(p.x-b.x)/(b.vx||.001),aim=b.z+b.vz*time
    if(!o&&this.shot&&this.elapsed-this.strikeTime>.147&&time>0&&time<.42&&abs(aim)<4.8&&!p.dive){
     p.dive=.9;p.diveSide=Math.sign((aim-p.z)*s)||1;p.vz=clamp((aim-p.z)*3.6,-4.95,4.95)
    }
    this.move(p,goalieX-p.x,goalieZ-p.z,4.8,dt,true)
    if(p===o&&this.aiTime>.63)this.prepare(p,'pass')
   }else if(p===o){
    const opponent=this.nearest(1-p.team,p),danger=dist(opponent,p),goal=hypot(52.5-p.x*s,p.z)
    this.move(p,s*11,-p.z*.5+sin(this.elapsed*1.5)*4,sp*(this.arcade?.96:.73),dt)
    if(this.aiTime>.4&&goal<19&&abs(p.z)<14)this.prepare(p,'shoot',{z:(Math.random()>.5?1:-1)*.94})
    else if(this.aiTime>.67&&((danger<2.8&&goal>19)||this.aiTime>4.35))this.prepare(p,'pass')
   }else{
    const closest=p===(p.team?blue:red)
    let tx,tz,speed=sp*.76
    if((closest&&!mine)||(!this.owner&&(p===this.receiver||closest))){
     tx=target.x;tz=target.z;speed=sp*.99
     if((this.duel||p.team)&&o&&!this.arcade){
      // Contenção antes do bote. O defensor fecha a linha entre a bola e o gol.
      const settle=clamp((1.6-this.aiTime)/1.55)
      tx-=s*1.4*settle;tz-=b.z*.037*settle
      speed=sp*(.82-.34*settle)
     }
     if(this.owner&&d<1.27&&!p.block&&this.safe<=0&&((!this.duel&&!p.team)||this.aiTime>1.14||this.arcade)){p.reach=.28;p.block=1.25}
     if(b.y>1.2&&b.y<2.6&&d<2.1&&!p.block){p.jump=.78;p.block=.94}
    }else{
     const [ax,az]=formation[p.i]
     let travel=mine?(this.arcade?18:12):4
     tx=s*clamp(ax+travel+b.x*s*.65+(mine&&p.i>6?5*sin(p.id+this.elapsed*.7):0),-46,47)
     tz=az*(mine?.94:.79)+b.z*.23
     if(p.i>6&&mine&&b.x*s>28)tz*=.54
     if(o&&dist(p,o)<4.7&&mine){tz+=Math.sign(p.z-o.z||1)*3.8}
    }
    this.move(p,tx-p.x,tz-p.z,speed,dt,hypot(tx-p.x,tz-p.z)<.8)
   }
  }
  this.contact(dt)
  if(this.mode!=='play')return
  o=this.owner
  const prev={x:b.x,y:b.y,z:b.z}
  if(o){
   const gap=.485+(.165+.124*sin(o.phase*4*PI))*min(1,hypot(o.vx,o.vz)*.18)
   const dribble=(.11+.046*sin(2*PI*o.phase))*cos(o.yaw)
   const advance=gap+min(.16,hypot(o.vx,o.vz)**2*.002)
   const aimX=o.x+advance*sin(o.yaw)+dribble,aimZ=o.z+advance*cos(o.yaw)-.12*sin(o.yaw)
   if(this.arcade){b.x=aimX;b.z=aimZ}
   else{
    // Integração criticamente amortecida do toque no pé, preservando a inércia.
    const w=o.receive>0?15:23
    b.vx+=((aimX-b.x)*w*w+2*w*(o.vx-b.vx))*dt
    b.vz+=((aimZ-b.z)*w*w+2*w*(o.vz-b.vz))*dt
    b.x+=b.vx*dt;b.z+=b.vz*dt
   }
   b.y=.112+.021*abs(sin(o.phase*4*PI))
   for(const p of this.players)if(o.team!==p.team&&this.safe<=0&&p.fall<=0){
    let d=dist(p,b)
    if(d<(p.reach>0?1.29:p.i?.58:.99)){this.hold(p,.48);this.signal('touch');break}
   }
   if(this.owner===o){
    for(const p of this.players)if(p!==o&&p.fall<=0){
     const dx=b.x-p.x,dz=b.z-p.z,d=hypot(dx,dz),r=.36+BALL_RADIUS
     if(d<r){
      const nx=d?dx/d:sin(o.yaw),nz=d?dz/d:cos(o.yaw)
      b.x=p.x+nx*r;b.z=p.z+nz*r
      const vn=(b.vx-p.vx)*nx+(b.vz-p.vz)*nz
      if(vn<0){b.vx-=vn*nx;b.vz-=vn*nz}
     }
    }
   }
  }else{
   const drag=exp(-(b.y>.115?.16:.96)*dt)
   b.vx=(b.vx-b.spin*b.vz*dt)*drag;b.vz=(b.vz+b.spin*b.vx*dt)*drag;b.vy-=9.81*dt
   b.x+=b.vx*dt;b.z+=b.vz*dt;b.y+=b.vy*dt
   if(b.y<.11){b.y=.11;b.vy=b.vy<-.95?-b.vy*.55:0}
   for(const p of this.players){
    if(p===this.last&&this.safe>0||p.kick>.27)continue
    if(p.fall>0){if(deflectBody(prev,b,p)){this.last=p;this.shot=false;this.signal('touch');break}continue}
    const d=dist(p,b)
    if(d>2.25)continue
    if(!p.i){
     let reach=p.dive>.14?.89:.66
     if(d<reach&&b.y<2.32&&abs(p.x)>36){
      this.hold(p,.81);this.signal('@save');this.signal('Defesa de '+p.name);break
     }
    }else if(d<.98&&b.y>1.37&&b.y<2.46&&p.jump>.08){
     this.kick(p,p.x*p.sign>26?'shoot':'pass');p.kick=0;break
    }else if(d<(p===this.receiver?1.23:.78)&&b.y<.82&&(!this.shot||d<.39)){
     this.hold(p);this.signal('touch');break
    }
    if(deflectBody(prev,b,p)){const wasShot=this.shot;this.last=p;this.shot=false;this.receiver=null;this.safe=.08;this.signal('touch');if(wasShot)this.signal('@block');break}
   }
  }
  if(hitFrame(prev,b)){
   this.owner=null;this.receiver=null;this.shot=false;this.signal('kick');this.signal('@bar')
  }
  if(abs(b.x)>52.5+BALL_RADIUS&&abs(b.z)<3.66-BALL_RADIUS&&b.y<2.44-BALL_RADIUS){
   b.x=clamp(b.x,-54.38,54.38);b.y=clamp(b.y,BALL_RADIUS,2.44-BALL_RADIUS);b.vx=b.vy=b.vz=0;this.owner=null;this.scoring=+(b.x<0);this.score[this.scoring]++;this.mode='goal';this.timer=0;this.signal('goal')
   const diff=this.score[this.scoring]-this.score[1-this.scoring]
   const call=diff===0?'tie':diff<0?'reduce':diff>1?'extend':this.score[this.scoring]===1?'open':'lead'
   this.signal('@goal'+this.scoring+'/'+call)
  }else if(abs(b.x)>52.6||abs(b.z)>34.1){
   const side=1-this.last.team,end=abs(b.x)>52.6
   b.x=clamp(b.x,-51,51);b.z=clamp(b.z,-33,33)
   let p=this.nearest(side)
   if(end&&((side===1)===(b.x>0)))p=this.players[11*side]
   else{if(end)b.z=Math.sign(b.z||1)*33;p.x=b.x;p.z=b.z;p.yaw=atan2(-b.x,-b.z)}
   separatePlayers(this.players);this.hold(p,1.12);this.signal(end?(p.i?'@corner':'@gk'):'@out');this.signal(end?(p.i?'Escanteio':'Tiro de meta'):'Lateral')
  }
  if(++this.events%3===0){
   this.trail.push({players:this.players.map(p=>({...p})),ball:{...b}})
   if(this.trail.length>93)this.trail.shift()
  }
 }
}
