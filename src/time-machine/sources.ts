import type {JSONContent} from '@tiptap/core';
import type {Entry} from '../../shared/engineering';
import type {SourceFile} from '../../shared/model';
import type {RepoReport} from '../../shared/code-index';
import {snapshotPaths} from '../../shared/code-index';
import {chronological,type Moment} from '../../shared/time-machine/timeline';
import {pageRequest} from '../page-client';

export type Snapshot={text:string;files?:SourceFile[];tables?:Entry[];entry?:Entry;notice?:string;names?:string[]};
type Adapter={list:(base:string)=>Promise<Moment[]>;read:(base:string,e:Moment)=>Promise<Snapshot>};
type Version={id:string;title:string;author:string;created_at:string|number;version:number;pinned?:boolean;presentation:number;state?:string};
const architecture:Adapter={
 async list(base){
  const h=await pageRequest<{versions:Version[];proposals:Version[]}>(base+'/history');
  return [...h.versions,...h.proposals].map(v=>({source:v.state?'proposal':'architecture',kind:v.state?'proposal':'architecture',
   id:v.id,title:v.title,author:v.author,at:Number(v.created_at),revision:v.version??0,pinned:v.pinned,
   label:v.state||'v'+v.version,detail:v.presentation?'Layout':'Architecture'}));
 },
 async read(base,e){
  const {after,events}=await pageRequest<{after:SourceFile[];events?:{actor:string;action:string;note:string}[]}>(base+'/history/'+(e.source==='proposal'?'proposals':'versions')+'/'+e.id);
  return {files:after,text:after.map(f=>f.path+'\n'+f.content).join('\n'),notice:events?.map(v=>v.actor+' · '+v.action+' '+v.note).join(' · ')};
 }
};
function pageText(node:JSONContent):string{
 if(node.text)return node.text;
 const body=node.content?.map(pageText).join('')||'';
 if(!body&&node.attrs)return node.type+' '+JSON.stringify(node.attrs)+'\n';
 return body+(['heading','paragraph','hardBreak','listItem','tableRow','codeBlock'].includes(node.type||'')?'\n':'');
}
const records:Adapter={
 async list(base){return (await pageRequest<{events:Moment[]}>(base+'/timeline')).events;},
 async read(base,e){
  if(e.source==='page'){
   const {content}=await pageRequest<{content:JSONContent}>(base+'/pages/'+e.id+'/versions/'+e.revision);
   return {text:e.title+'\n\n'+pageText(content)};
  }
  if(e.kind==='table'){
   const {tables,incomplete}=await pageRequest<{tables:Entry[];incomplete:boolean}>(base+'/timeline?at='+e.at);
   return {tables,notice:incomplete?'Partial reconstruction · Some revisions are unavailable.':undefined,
    text:tables.map(t=>[t.fields.Database,t.fields.Schema,t.name].filter(Boolean).join('.')+'\n'+[t.fields.Columns,t.fields.Constraints,t.fields['Foreign keys']].filter(Boolean).join('\n')).join('\n\n')};
  }
  let entry:Entry;
  if(e.kind==='release'){
   const found=(await pageRequest<{entries:Entry[]}>(base+'/engineering')).entries.find(r=>r.id===e.id);
   if(!found)throw Error('Release unavailable.');
   entry=found;
  }else{
   const data=await pageRequest<Entry>(base+'/engineering/'+e.id+'/history?revision='+e.revision);
   entry={...data,kind:e.kind as Entry['kind'],id:e.id,revision:e.revision,author:e.author,updated:e.at,versions:[]};
  }
  return {entry,text:[entry.name,...Object.entries(entry.fields).filter(([,v])=>v).map(([k,v])=>k+'\n'+v),
   ...entry.wire?[JSON.stringify(entry.wire,null,2)]:[],...entry.links].join('\n\n')};
 }
};
function gitAdapter():Adapter{
 const available=new Map<string,string[]>();
 return {
  async list(base){
   const {repos}=await pageRequest<{repos:RepoReport[]}>(base+'/code-index');
   return repos.flatMap(repo=>{
    for(const s of [repo.current,repo.baseline])if(s)available.set(repo.id+'/'+s.sha,snapshotPaths(s).sort());
    return repo.history.map((h,i):Moment=>({source:'git',kind:'git',id:repo.id,title:repo.project.path,at:h.at,author:repo.ref,
     label:h.sha?.slice(0,10)??'Failed',revision:repo.history.length-i,detail:h.error||h.changes+' changes',commit:h.sha}));
   });
  },
  async read(_,e){
   const paths=available.get(e.id+'/'+e.commit);
   return {text:[e.title,e.commit,e.detail,...paths??[]].join('\n'),notice:paths?'Indexed file paths · '+paths.length+' files':'Sync summary only · File index unavailable for this commit.'};
  }
 };
}
export function machine(space:string){
 const base='/api/spaces/'+encodeURIComponent(space),git=gitAdapter();
 const registry:Record<Moment['source'],Adapter>={architecture,proposal:architecture,catalog:records,page:records,git};
 return {
  async list(){
   const adapters=[...new Set(Object.values(registry))];
   const results=await Promise.allSettled(adapters.map(a=>a.list(base)));
   const errors:string[]=[];
   const events=chronological(results.flatMap((r,i)=>{
    if(r.status==='fulfilled')return r.value;
    errors.push(Object.keys(registry).filter(k=>registry[k as Moment['source']]===adapters[i]).join(' / ')+' unavailable');
    return [];
   }));
   return {events,errors};
  },
  read:(event:Moment)=>registry[event.source].read(base,event)
 };
}
