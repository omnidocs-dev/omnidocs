import type {ReferenceEntry} from './reference.ts';
import {jiraKey} from './jira.ts';
import type {Model} from './model.ts';
import {modelUrl,pageUrl,type PageItem} from './pages.ts';

export type KnowledgeItem={url:string;kind:string;name:string;detail:string;owner?:string;technology?:string};
export type Edge={from:string;to:string;label:string;kind:'dependency'|'reference'|'contains'|'shows'};
export function knowledge(space:string,model:Model,pages:PageItem[],jiraSite?:string,entries:ReferenceEntry[]=[]){
 const items:KnowledgeItem[]=[],edges:Edge[]=[];
 const byPage=new Map(entries.map(e=>[e.id,e]));
 const entity=(id:string)=>modelUrl(space,'entity',id);
 for(const e of model.entities){
  items.push({url:entity(e.id),name:e.name,kind:e.kind,detail:e.kind==='code'?[e.properties['omnidocs.type'],e.description].filter(Boolean).join(' · '):e.description,owner:e.owner,technology:e.technology});
  if(e.parent)edges.push({from:entity(e.parent),to:entity(e.id),kind:'contains',label:'Contains'});
 }
 for(const v of model.views){
  const url=modelUrl(space,'view',v.id);
  items.push({url,name:v.name,kind:'view',detail:v.description,technology:v.type});
  for(const id of new Set([...v.nodes,...Object.values(v.bindings),...(v.scope?[v.scope]:[])]))edges.push({from:url,to:entity(id),kind:'shows',label:v.type});
 }
 const linked=new Set(pages.filter(p=>!p.archived).flatMap(p=>p.refs));
 if(jiraSite){
  const prefix=jiraSite+'/browse/';
  for(const url of linked){
   if(!url.startsWith(prefix))continue;
   const name=url.slice(prefix.length);
   if(jiraKey.test(name))items.push({url,kind:'jira',name,detail:'Linked Jira issue'});
  }
 }
 for(const r of model.relations){
  const url=modelUrl(space,'relation',r.id);
  items.push({url,kind:'connection',name:r.label,detail:[r.protocol,r.description,...r.payload].filter(Boolean).join(' · ')});
  edges.push({from:entity(r.source),to:entity(r.target),label:r.label,kind:'dependency'});
  if(linked.has(url)){
   edges.push({from:url,to:entity(r.source),label:'Source',kind:'shows'},{from:url,to:entity(r.target),label:'Target',kind:'shows'});
  }
 }
 for(const p of pages.filter(p=>!p.archived)){
  const url=pageUrl(space,p.id);
  const entry=byPage.get(p.id);
  items.push({url,name:p.title,kind:'page',detail:[entry?.category,'Version '+p.version].filter(Boolean).join(' · ')});
  if(p.parent)edges.push({from:pageUrl(space,p.parent),to:url,kind:'contains',label:'Child page'});
  for(const to of p.refs){
   const operations=entry?.operations?.filter(op=>op.refs.includes(to)).map(op=>op.heading);
   edges.push({from:url,to,kind:'reference',label:operations?.join(', ')||entry?.category||'References'});
  }
 }
 const index=new Map(items.map(item=>[item.url,item]));
 return {items,index,edges:edges.filter(e=>index.has(e.from)&&index.has(e.to))};
}
export function dependents(edges:Edge[],start:string){
 const distances=new Map([[start,0]]);
 const incoming=new Map<string,string[]>();
 for(const e of edges)if(e.kind==='dependency'){
  if(!incoming.has(e.to))incoming.set(e.to,[]);
  incoming.get(e.to)!.push(e.from);
 }
 for(const [id,distance] of distances)for(const from of incoming.get(id)??[]){
  if(!distances.has(from))distances.set(from,distance+1);
 }
 distances.delete(start);
 return distances;
}
