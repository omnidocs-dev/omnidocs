import {z} from 'zod';
import type {SQL} from './database.ts';
import {pin,pins,jsonField} from './retention.ts';
import {fail} from './security.ts';
import type {Entry} from '../../shared/engineering.ts';
import {sourceKey} from '../../shared/source-identity.ts';

const rev=z.number().int().positive();
const mutation=z.discriminatedUnion('action',[
 z.object({action:z.literal('pin'),revision:rev,pinned:z.boolean()}).strict(),
 z.object({action:z.literal('restore'),revision:rev,head:rev}).strict()
]);
export async function catalogHistory(sql:SQL,scope:string,current:Entry,owner:boolean,allowed:(link:string)=>boolean,
 save:(record:Entry)=>Promise<unknown>,query:unknown,body?:unknown){
 if(current.kind==='release')fail(409,'Release snapshots are immutable.');
 const input=body===undefined?undefined:mutation.parse(body);
 const selected=input?.revision??z.coerce.number().int().positive().optional().parse(query);
 const table=current.wire?'engineering_wire_versions':'catalog_versions';
 const fields=['author','updated','links','pageGuards'].map(k=>jsonField(sql,k as Parameters<typeof jsonField>[1])+' AS '+(k==='pageGuards'?'guards':k)).join(',');
 const history=await sql.all<{revision:number;author:string;updated:string;links:string;guards:string|null}>(
  'SELECT revision,'+fields+' FROM '+table+' WHERE space=? AND id=? AND revision<? ORDER BY revision DESC',[scope,current.id,current.revision]);
 const kept=await pins(sql,scope,'catalog',current.id);
 const info=(revision:number,author:string,updated:number)=>({revision,author,updated,pinned:kept.has(revision)});
 const visible=(links:string[])=>links.every(link=>allowed(sourceKey(link)));
 const versions=[info(current.revision,current.author,current.updated),...history.filter(v=>
  visible(JSON.parse(v.links))&&visible(JSON.parse(v.guards||'[]'))).map(v=>info(v.revision,v.author,Number(v.updated)))];
 if(!selected)return {body:{versions,owner}};
 if(!versions.some(v=>v.revision===selected))fail(404,'Version unavailable.');
 if(input?.action==='pin'){
  if(!owner)fail(403,'Only owners can pin versions.');
  await pin(sql,scope,'catalog',current.id,selected,input.pinned);
  return {};
 }
 const [row]=await sql.all<{payload:string}>('SELECT payload FROM '+table+' WHERE space=? AND id=? AND revision=?',[scope,current.id,selected]);
 if(!row&&selected!==current.revision)fail(404,'Version unavailable.');
 const entry:Entry=selected===current.revision?current:JSON.parse(row.payload);
 const {name,fields:values,links,wire,kind}=entry;
 const content={name,fields:values,links:links.map(sourceKey),wire};
 if(input?.action==='restore'){
  if(current.revision!==input.head||current.revision===selected)fail(409,'Refresh history and choose a previous revision.');
  // Re-run the normal validators and ACL checks. Never replay a past approval.
  if(kind==='review')content.fields={...values,Status:'Draft'};
  await save({...entry,...content,id:current.id,kind:current.kind,revision:current.revision});
  return {};
 }
 return {body:kind==='table'?{...content,tracking:entry.tracking}:content};
}
