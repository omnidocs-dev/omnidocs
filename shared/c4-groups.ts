import {z} from 'zod';
import type {View} from './model.ts';

const id=z.string().regex(/^area-[a-f0-9]{16}$/);
export const groupsSchema=z.array(z.object({
 id,name:z.string().trim().min(1).max(120),description:z.string().max(512),
 tone:z.enum(['sage','blue','amber','neutral']),parent:id.optional(),
 nodes:z.array(z.string().min(1)).max(10000),collapsed:z.boolean(),
}).strict()).max(500).refine(groups=>{
 const parents=new Map(groups.map(g=>[g.id,g.parent]));
 const members=groups.flatMap(g=>g.nodes);
 if(parents.size!==groups.length||members.length!==new Set(members).size)return false;
 return groups.every(g=>{
  let p=g.parent;
  for(let depth=1;p;depth++){
   if(!parents.has(p)||depth>=24)return false;
   p=parents.get(p);
  }
  return true;
 });
},'Invalid group hierarchy or duplicate membership');
export type Area=z.infer<typeof groupsSchema>[number];
export function isC4(view:View){return ['context','container','component','code'].includes(view.type);}
export const frameKey=(id:string)=>'@frame:'+id;

export function groupedView(view:View,groups:Area[]):View{
 if(!groups.length||!isC4(view))return view;
 const allowed=new Set(view.nodes);
 const members=new Set(groups.flatMap(g=>g.nodes));
 const boundaries=view.boundaries.map(b=>({...b,nodes:b.nodes.filter(n=>!members.has(n))}));
 for(const g of groups){
  if(view.boundaries.some(b=>b.id===g.id))throw Error('Group conflicts with a document boundary');
  boundaries.push({id:g.id,name:g.name,description:g.description,tone:g.tone,parent:g.parent,
   category:'Group',nodes:g.nodes.filter(n=>allowed.has(n))});
 }
 return {...view,boundaries};
}
export function foldedParents(nodes:{id:string;parentId?:string}[],closed:Set<string>){
 const parents=new Map(nodes.map(n=>[n.id,n.parentId]));
 const hidden=new Map<string,string>();
 for(const n of nodes){
  for(let p=n.parentId;p;p=parents.get(p))if(closed.has(p))hidden.set(n.id,p);
 }
 return hidden;
}
export function foldLinks<T extends {source:string;target:string}>(links:T[],hidden:Map<string,string>){
 const buckets=new Map<string,T[]>();
 return links.flatMap((link,index)=>{
  const source=hidden.get(link.source)??link.source,target=hidden.get(link.target)??link.target;
  const changed=source!==link.source||target!==link.target;
  if(changed&&source===target)return [];
  const key=changed?JSON.stringify([source,target]):String(index);
  const existing=buckets.get(key);
  if(existing){existing.push(link);return [];}
  const originals=[link];buckets.set(key,originals);
  return [{...link,source,target,changed,originals}];
 });
}
