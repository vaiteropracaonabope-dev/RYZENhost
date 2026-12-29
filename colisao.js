// Physics uses metre-scale collision volumes shared by CPU and authoritative server.
export const BALL_RADIUS=.11, BODY_DIAMETER=.80;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function separatePlayers(players,iterations=5){
 for(let it=0;it<iterations;it++)for(let i=0;i<players.length;i++)for(let j=i+1;j<players.length;j++){
  const a=players[i],b=players[j];
  let dx=a.x-b.x,dz=a.z-b.z,d=Math.hypot(dx,dz);
  const diameter=BODY_DIAMETER+(a.fall>0||b.fall>0?.12:0);
  if(d>=diameter)continue;
  if(d<1e-8){dx=Math.cos((i*13+j)*2.399963);dz=Math.sin((i*13+j)*2.399963);d=0;}
  const nx=d?dx/d:dx,nz=d?dz/d:dz;
  const total=a.mass+b.mass,wa=b.mass/total,wb=a.mass/total;
  const depth=diameter-d+.0001;
  a.x=clamp(a.x+nx*depth*wa,-52,52);a.z=clamp(a.z+nz*depth*wa,-33.65,33.65);
  b.x=clamp(b.x-nx*depth*wb,-52,52);b.z=clamp(b.z-nz*depth*wb,-33.65,33.65);
  const approaching=(b.vx-a.vx)*nx+(b.vz-a.vz)*nz;
  if(approaching>0){
   a.vx+=nx*approaching*wa;a.vz+=nz*approaching*wa;
   b.vx-=nx*approaching*wb;b.vz-=nz*approaching*wb;
  }
 }
}
// Sweep the sphere against a finite capsule; subdivide adaptively within the
// fixed simulation step, including posts and crossbars. Return the earliest hit.
export function hitFrame(prev,b){
 const dx=b.x-prev.x,dy=b.y-prev.y,dz=b.z-prev.z;
 const samples=Math.min(128,Math.max(1,Math.ceil(Math.hypot(dx,dy,dz)/.035)));
 const R=BALL_RADIUS+.064;
 for(let i=0;i<=samples;i++){
  const t=i/samples,x=prev.x+dx*t,y=prev.y+dy*t,z=prev.z+dz*t;
  if(Math.abs(Math.abs(x)-52.5)>R)continue;
  const gx=Math.sign(x)*52.5;
  for(const axis of ['post-','post+','bar']){
   const cy=axis==='bar'?2.44:clamp(y,0,2.44);
   const cz=axis==='bar'?clamp(z,-3.66,3.66):axis==='post-'?-3.66:3.66;
   let nx=x-gx,ny=y-cy,nz=z-cz,d=Math.hypot(nx,ny,nz);
   if(d>R)continue;
   if(d<1e-8){nx=-Math.sign(dx||x);ny=0;nz=0;d=1;}
   nx/=d;ny/=d;nz/=d;
   const vn=b.vx*nx+b.vy*ny+b.vz*nz;
   if(vn<0){b.vx-=1.67*vn*nx;b.vy-=1.67*vn*ny;b.vz-=1.67*vn*nz;}
   b.x=gx+nx*(R+.003);b.y=Math.max(BALL_RADIUS,cy+ny*(R+.003));b.z=cz+nz*(R+.003);
   return true;
  }
 }
 return false;
}
export function deflectBody(prev,b,p){
 // Only free, fast balls are bounced. Slow balls retain trapping logic.
 const dx=b.x-prev.x,dz=b.z-prev.z,len=dx*dx+dz*dz;
 const t=len?clamp(((p.x-prev.x)*dx+(p.z-prev.z)*dz)/len,0,1):0;
 const x=prev.x+dx*t,z=prev.z+dz*t,y=prev.y+(b.y-prev.y)*t;
 const top=p.fall>0?.48:p.dive>0?1.05:1.84+Math.max(0,Math.sin(Math.PI*p.jump/.79))*.58;
 if(y>top+BALL_RADIUS||y<BALL_RADIUS*.5)return false;
 const r=p.fall>0?.49:.36+BALL_RADIUS;
 let nx=x-p.x,nz=z-p.z,d=Math.hypot(nx,nz);
 if(d>=r)return false;
 if(d<1e-8){const l=Math.hypot(dx,dz)||1;nx=-dx/l;nz=-dz/l;d=1;if(!nx&&!nz)nx=1;}
 nx/=d;nz/=d;
 const vn=(b.vx-p.vx)*nx+(b.vz-p.vz)*nz;
 if(vn>=0)return false;
 b.vx-=1.4*vn*nx;b.vz-=1.4*vn*nz;
 b.x=p.x+(r+.003)*nx;b.z=p.z+(r+.003)*nz;b.y=Math.max(BALL_RADIUS,y);
 return true;
}
