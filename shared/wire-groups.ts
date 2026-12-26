import {createBox,type Box} from './wireframe.ts';

// Older wireframes stored groups as ordinary containers named Group.
export const isGroup=(b:Box)=>b.type==='Container'&&(b.group??b.text==='Group');
export function groupPath(boxes:Box[],layer:Box){
 const path:Box[]=[];
 let parent=layer.parent;
 while(parent&&path.length<=16){
  const next=boxes.find(c=>c.id===parent);
  if(!next)break;
  if(isGroup(next))path.unshift(next);
  parent=next.parent;
 }
 return path;
}
export function hitLayer(boxes:Box[],layer:Box,scope?:string){
 const path=groupPath(boxes,layer);
 const index=path.findIndex(g=>g.id===scope);
 return path[index+1]??layer;
}
export function bounds(layers:Box[]){
 const x=Math.min(...layers.map(c=>c.x)),y=Math.min(...layers.map(c=>c.y));
 return {x,y,w:Math.max(...layers.map(c=>c.x+c.w))-x,h:Math.max(...layers.map(c=>c.y+c.h))-y};
}
export function makeGroup(boxes:Box[],layers:Box[]){
 const parent=layers[0]?.parent;
 if(!parent||layers.length<2||layers.some(c=>c.parent!==parent))return;
 const ids=new Set(layers.map(c=>c.id));
 const g={...createBox('Container',parent),...bounds(layers),text:'Group',group:true};
 const next:Box[]=[];
 for(const c of boxes){
  if(!ids.has(c.id)){next.push(c);continue;}
  if(c.id===layers[0].id)next.push(g);
  next.push({...c,parent:g.id,x:c.x-g.x,y:c.y-g.y,w:layers.find(l=>l.id===c.id)!.w,fill:false});
 }
 return {next,g};
}
export function splitGroup(boxes:Box[],g:Box){
 return boxes.filter(c=>c.id!==g.id).map(c=>({...c,
  ...c.parent===g.id?{parent:g.parent,x:c.x+g.x,y:c.y+g.y}:{},
  events:c.events?.filter(a=>a.do==='Transition'||a.target!==g.id)}));
}
// Recompute from the inside out without changing canvas coordinates.
export function fitGroups(boxes:Box[]){
 const groups=boxes.filter(isGroup).sort((a,b)=>groupPath(boxes,b).length-groupPath(boxes,a).length);
 for(const g of groups){
  const members=boxes.filter(c=>c.parent===g.id);
  if(!members.length||g.layout&&g.layout!=='Free')continue;
  const r=bounds(members);
  if(!r.x&&!r.y&&r.w===g.w&&r.h===g.h)continue;
  boxes=boxes.map(c=>c.id===g.id?{...c,x:c.x+r.x,y:c.y+r.y,w:r.w,h:r.h}:c.parent===g.id?{...c,x:c.x-r.x,y:c.y-r.y}:c);
 }
 return boxes;
}
export function resizeGroup(boxes:Box[],group:Box,w:number,h:number){
 const sx=w/Math.max(1,group.w),sy=h/Math.max(1,group.h);
 const ids=new Set([group.id]);
 for(let depth=0;depth<16;depth++){
  const size=ids.size;
  for(const c of boxes)if(c.parent&&ids.has(c.parent)&&isGroup(c))ids.add(c.id);
  if(size===ids.size)break;
 }
 return boxes.map(c=>c.id===group.id?{...c,w,h}:c.parent&&ids.has(c.parent)?{...c,
  x:Math.round(c.x*sx),y:Math.round(c.y*sy),w:Math.max(16,Math.round(c.w*sx)),h:Math.max(16,Math.round(c.h*sy))}:c);
}
export function arrange(boxes:Box[],layers:Box[],axis:'x'|'y',mode:'start'|'center'|'end'|'space'){
 const size=axis==='x'?'w':'h',r=bounds(layers);
 const sorted=[...layers].sort((a,b)=>a[axis]-b[axis]);
 const gap=(r[size]-layers.reduce((sum,c)=>sum+c[size],0))/Math.max(1,layers.length-1);
 let pos=r[axis];
 const coords=new Map<string,number>();
 for(const c of sorted){
  coords.set(c.id,Math.round(mode==='space'?pos:r[axis]+(r[size]-c[size])*(mode==='center'?.5:mode==='end'?1:0)));
  pos+=c[size]+gap;
 }
 return boxes.map(c=>coords.has(c.id)?{...c,[axis]:coords.get(c.id)!}:c);
}
