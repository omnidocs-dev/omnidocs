import {frameKey,groupedView,type Area} from '../shared/c4-groups';
import {ownershipView} from '../shared/ownership-frames';
import type {Model,View} from '../shared/model';
import type {LayoutSnapshot} from '../shared/layout-state';
import type {Rect} from './Area';

export function enclosing(rects:Rect[]):Rect{
 const x=Math.min(...rects.map(r=>r.x))-40,y=Math.min(...rects.map(r=>r.y))-112;
 return {x,y,width:Math.max(310,Math.max(...rects.map(r=>r.x+r.width))+48-x),
  height:Math.max(160,Math.max(...rects.map(r=>r.y+r.height))+72-y)};
}
// Convert through world coordinates so a membership change does not move unrelated cards.
export function reparent(model:Model,view:View,layout:LayoutSnapshot,groups:Area[],bounds:Map<string,Rect>){
 const owners=ownershipView(model,groupedView(view,groups)).boundaries;
 const parents={...layout.parents},positions={...layout.positions},dimensions={...layout.dimensions};
 const membership=new Map(owners.flatMap(b=>b.nodes.map(n=>[n,frameKey(b.id)] as const)));
 for(const old of layout.groups??[])if(!groups.some(g=>g.id===old.id)){
  const key=frameKey(old.id);delete parents[key];delete positions[key];delete dimensions[key];
 }
 function move(id:string,parent?:string){
  const r=bounds.get(id);if(!r)return;
  const p=parent?bounds.get(parent):undefined;
  positions[id]={x:r.x-(p?.x??0),y:r.y-(p?.y??0)};
  if(parent)parents[id]=parent;else delete parents[id];
 }
 for(const b of owners)move(frameKey(b.id),b.parent?frameKey(b.parent):undefined);
 for(const id of view.nodes)move(encodeURIComponent(id),membership.get(id));
 for(const g of groups){
  const key=frameKey(g.id),r=bounds.get(key);
  if(r)dimensions[key]={width:r.width,height:r.height};
 }
 return {...layout,groups,parents,positions,dimensions};
}
