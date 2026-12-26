import {asOf,type Moment,type Point} from '../../shared/time-machine/timeline.ts';
import {sourceKey} from '../../shared/source-identity.ts';
import type {Entry} from '../../shared/engineering.ts';
import type {PageItem} from '../../shared/pages.ts';
import type {SQL} from './database.ts';
import {jsonField} from './retention.ts';
import {disabled} from './engineering-settings.ts';
import {fail} from './security.ts';

type Archived={id:string;revision:number;updated:string;author:string;links:string;guards:string|null};
export async function timeline(sql:SQL,space:string,pages:Map<string,PageItem>,entries:Entry[],allowed:(url:string)=>boolean,at?:number){
 const events:Moment[]=[],points:Point[]=[];
 const current=new Map(entries.filter(e=>!disabled(e.kind)&&(at===undefined||e.kind==='table')).map(e=>[e.id,e]));
 const pins=at===undefined?await sql.all<{kind:string;target:string;revision:number}>('SELECT kind,target,revision FROM history_pins WHERE scope=?',[space]):[];
 const kept=new Set(pins.map(p=>p.kind+'/'+p.target+'/'+p.revision));
 if(at===undefined){
  const rows=await sql.all<{id:string;version:number;author:string;title:string;created:number}>(`SELECT p.id,v.version,v.title,v.author,v.created FROM wiki_versions v JOIN wiki_pages p ON p.id=v.page WHERE p.space_id=?`,[space]);
  for(const v of rows){
   const page=pages.get(v.id);
   if(page&&!page.archived)events.push({source:'page',kind:'page',id:v.id,title:v.title,at:Number(v.created),author:v.author,revision:v.version,label:'v'+v.version,pinned:kept.has('page/'+v.id+'/'+v.version)});
  }
 }
 function add(e:Entry,revision:number,author:string,updated:number,visible:boolean){
  if(e.kind==='table')points.push({id:e.id,revision,updated,visible});
  if(visible&&at===undefined)events.push({source:'catalog',kind:e.kind,id:e.id,title:e.name,at:updated,revision,author,label:'r'+revision,pinned:kept.has('catalog/'+e.id+'/'+revision)});
 }
 for(const e of current.values())add(e,e.revision,e.author,e.updated,true);
 const fields=`id,revision,${jsonField(sql,'updated')} AS updated,${jsonField(sql,'author')} AS author,${jsonField(sql,'links')} AS links,${jsonField(sql,'pageGuards')} AS guards`;
 for(const table of at===undefined?['catalog_versions','engineering_wire_versions']:['catalog_versions']){
  const rows=await sql.all<Archived>('SELECT '+fields+' FROM '+table+' WHERE space=?',[space]);
  for(const row of rows){
   const e=current.get(row.id);
   if(!e||row.revision>=e.revision||e.kind==='release')continue;
   const visible=[...JSON.parse(row.links),...JSON.parse(row.guards||'[]')].every(link=>allowed(sourceKey(link)));
   add(e,row.revision,row.author,Number(row.updated),visible);
  }
 }
 if(at===undefined)return {events};
 const {selected,incomplete}=asOf(points,at);
 const tables:Pick<Entry,'name'|'id'|'revision'|'fields'|'kind'|'links'|'tableMeta'>[]=[];
 function append(e:Entry){
  const {name,id,revision,fields,kind,links,tableMeta}=e;
  if(kind==='table')tables.push({name,id,revision,fields,kind,links,tableMeta});
 }
 const past=selected.filter(p=>{
  const e=current.get(p.id)!;
  if(p.revision!==e.revision)return true;
  append(e);return false;
 });
 for(let i=0;i<past.length;i+=100){
  const group=past.slice(i,i+100);
  const rows=await sql.all<{payload:string}>('SELECT payload FROM catalog_versions WHERE space=? AND ('+group.map(()=>'(id=? AND revision=?)').join(' OR ')+')',[space,...group.flatMap(p=>[p.id,p.revision])]);
  for(const row of rows)append(JSON.parse(row.payload));
 }
 if(!tables.length&&!incomplete)fail(404,'No tables available at this time.');
 return {tables:tables.sort((a,b)=>a.name.localeCompare(b.name)),incomplete};
}
