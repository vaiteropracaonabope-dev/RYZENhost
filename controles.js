// Shared input math. A circular dead zone prevents drifting and diagonal advantage.
export function stick(dx,dz,radius){
 const x=dx/Math.max(1,radius),z=dz/Math.max(1,radius),m=Math.hypot(x,z);
 if(m<.10)return {x:0,z:0};
 const power=Math.min(1,(m-.10)/.90);
 return {x:x/m*power,z:z/m*power};
}
export function normalizeInput(x,z,fast=false){
 const norm=Math.max(1,Math.hypot(x,z));
 return {x:x/norm,z:z/norm,fast:!!fast};
}
export const ACTIONS=new Set(['pass','shoot','cross','switch']);
