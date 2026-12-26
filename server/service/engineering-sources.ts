import {archiveRecord,trim} from './retention.ts';
import {disabled} from './engineering-settings.ts';
import {z} from 'zod';
import {importFields} from '../../shared/engineering-import.ts';
import {ancestors,requireAccess,fail} from './security.ts';

const sourceSchema=z.object({space:z.string().uuid(),name:z.string().min(1).max(100),kind:z.enum(['repo','environment','requirement']),record:z.string().uuid().optional(),intervalMinutes:z.number().int().min(1).max(1440).optional(),hook:z.string().min(24).optional(),
 url:z.string().refine(value=>{
  const u=URL.parse(value);
  return u?.protocol==='https:'&&!u.username&&!u.password;
 }),token:z.string().optional()});
export function sources(space?:string){
 const config=process.env.OMNIDOCS_ENGINEERING_SOURCES;
 if(!config)return [];
 try{return z.array(sourceSchema).parse(JSON.parse(config)).filter(s=>!disabled(s.kind)&&(!space||s.space===space));}
 catch{return [];}
}
// Only administrator-defined URLs and credentials. Do not proxy raw responses.
export async function preview(source:z.infer<typeof sourceSchema>,fields:Record<string,string>){
 try{
  const result=await fetch(source.url,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{
   Accept:'application/json',...(source.token?{Authorization:'Bearer '+source.token}:{})}});
  if(!result.ok||!result.body)throw Error();
  const reader=result.body.getReader(),chunks:Uint8Array[]=[];
  let size=0;
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.length;
   if(size>2000000){await reader.cancel();throw Error();}
   chunks.push(value);
  }
  return importFields(source.kind,JSON.parse(Buffer.concat(chunks).toString('utf8')),fields);
 }catch{fail(502,'Cannot read this source. Check its format and configuration.');}
}

import {randomUUID,createHmac,timingSafeEqual} from 'node:crypto';
import type {Database,SQL} from './database.ts';
import {recordInput,type Entry} from '../../shared/engineering.ts';

type Source=z.infer<typeof sourceSchema>&{connectionId?:string};
export function hookMatches(source:Source,body:Buffer,signature?:string,token?:string){
 if(!source.hook||!source.record)return false;
 const equal=(a:string,b:string)=>Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
 return !!signature&&equal(signature,'sha256='+createHmac('sha256',source.hook).update(body).digest('hex'))||!!token&&equal(token,source.hook);
}
export async function refreshSource(db:Database,source:Source,force=false){
 const {space,record,kind}=source;
 if(disabled(kind)||!record||(!force&&!source.intervalMinutes))return;
 const [row]=await db.transaction(sql=>sql.all<{payload:string}>('SELECT payload FROM engineering_records WHERE space=? AND id=?',[space,record]),'read');
 if(!row)return;
 const entry:Entry=JSON.parse(row.payload);
 if(entry.kind!==kind||Date.now()-(entry.sync?.checked??0)<(force?10000:source.intervalMinutes!*60000))return;
 const before=JSON.stringify(entry.fields),revision=entry.revision;
 try{
  const fields=await preview(source,entry.fields);
  entry.fields=recordInput.parse({...entry,fields}).fields;
  entry.sync={checked:Date.now(),failed:false};
 }catch{entry.sync={checked:Date.now(),failed:true};}
 if(before!==JSON.stringify(entry.fields)){
  entry.revision++;
  entry.author='Integration';
  entry.updated=Date.now();
  entry.activity=[...(entry.activity??[]),{at:entry.updated,by:'Integration',status:entry.fields.Health||entry.fields['Test result']||entry.fields['File path']||'',version:entry.fields.Deployment||entry.fields.Revision||String(entry.revision)}].slice(-100);
 }
 await db.transaction(async sql=>{
  if(source.connectionId&&!(await sql.all('SELECT 1 FROM integration_connections WHERE id=?',[source.connectionId])).length)return;
  if(entry.revision!==revision)await archiveRecord(sql,space,record,revision);
  await sql.run('UPDATE engineering_records SET payload=?,revision=? WHERE space=? AND id=? AND revision=?',[JSON.stringify(entry),entry.revision,space,record,revision]);
  if(entry.revision!==revision)await trim(sql,space,'catalog',record);
 },{space});
}
export function sourceWorker(db:Database){
 const active=new Map<string,Promise<void>>();
 function run(source:Source,force=false){
  const key=source.space+'/'+source.record;
  if(active.has(key))return active.get(key)!;
  const job=refreshSource(db,source,force).catch(()=>console.warn('Engineering source update failed')).finally(()=>active.delete(key));
  active.set(key,job);
  return job;
 }
 const timer=setInterval(()=>{void db.transaction(sql=>availableSources(sql),'read').then(list=>{
  for(const source of list)if(source.intervalMinutes)void run(source);
 }).catch(()=>console.warn('Unable to load scheduled sources'));},60000);
 timer.unref();
 return {run,async close(){clearInterval(timer);await Promise.all(active.values());}};
}

import {approved,credential,owner,saveConnection,type Connection,type IntegrationRoute} from './connections.ts';

const scopedInput=sourceSchema.omit({space:true}).extend({
 spaces:z.array(z.string().uuid()).min(1).max(100),
 token:z.string().max(4096).regex(/^[!-~]*$/).optional(),hook:z.string().min(24).max(512).optional(),
 url:z.string().max(2048).refine(v=>{const u=URL.parse(v);return u?.protocol==='https:'&&!u.username&&!u.password&&!u.hash;})
}).strict();
export async function availableSources(sql:SQL,space?:string){
 const result:Source[]=sources(space);
 const rows=await sql.all<Connection>("SELECT * FROM integration_connections WHERE kind='source'"+(space?" AND scope=(SELECT parent_id FROM resources WHERE id=?)":''),space?[space]:[]);
 for(const row of rows){
  const settings=JSON.parse(row.settings);
  if(disabled(settings.kind)||!approved(row.scope,settings.url))continue;
  for(const id of settings.spaces){
   if(space&&space!==id)continue;
   const chain=await ancestors(sql,id);
   if(chain[1]?.id!==row.scope||chain.some(r=>r.archived))continue;
   const secrets=JSON.parse(credential(sql,row));
   result.push({...sourceSchema.parse({...settings,...secrets,space:id}),connectionId:row.id});
  }
 }
 return result;
}
export function registerProjectSources(route:IntegrationRoute){
 const path='/api/projects/:id/sources';
 route('get',path,async({sql,req,user})=>{
  const scope=String(req.params.id);
  await owner(sql,user,scope,'project');
  const rows=await sql.all<Connection>("SELECT * FROM integration_connections WHERE kind='source' AND scope=?",[scope]);
  const records=await sql.all<{id:string;space:string;payload:string}>('SELECT e.id,e.space,e.payload FROM engineering_records e JOIN resources r ON r.id=e.space WHERE r.parent_id=? AND NOT EXISTS (SELECT 1 FROM archived_resources a WHERE a.resource_id=r.id)',[scope]);
  return {body:{items:rows.map(r=>({id:r.id,...JSON.parse(r.settings)})),records:records.flatMap(r=>{
   const {kind,name}=JSON.parse(r.payload);
   return ['environment','repo','requirement'].includes(kind)?[{kind,name,id:r.id,space:r.space}]:[];
  })}};
 });
 route('post',path,async({sql,req,user})=>{
  const scope=String(req.params.id);
  await owner(sql,user,scope,'project');
  if(req.body?.remove){
   await sql.run("DELETE FROM integration_connections WHERE id=? AND scope=? AND kind='source'",[z.string().uuid().parse(req.body.remove),scope]);
   return {};
  }
  const {token,hook,...settings}=scopedInput.parse(req.body);
  if(!approved(scope,settings.url))fail(403,'Ask the operator to approve this exact URL for project '+scope+'.');
  if(settings.record&&(settings.spaces.length!==1||!hook&&!settings.intervalMinutes)||!settings.record&&(hook||settings.intervalMinutes))fail(422,'Choose one Space and record for automated updates.');
  for(const id of settings.spaces){
   await requireAccess(sql,user,id,'owner');
   const [space]=await ancestors(sql,id);
   if(space.parent_id!==scope||space.kind!=='space')fail(404,'Unknown project Space.');
   if((await availableSources(sql,id)).some(s=>settings.record?s.record===settings.record:s.name===settings.name&&s.kind===settings.kind&&!s.record))fail(409,'Source already assigned.');
   if(settings.record){
    const [target]=await sql.all<{payload:string}>('SELECT payload FROM engineering_records WHERE space=? AND id=?',[id,settings.record]);
    if(!target||JSON.parse(target.payload).kind!==settings.kind)fail(404,'Unknown target.');
   }
  }
  await saveConnection(sql,scope,randomUUID(),'source',settings,JSON.stringify({token,hook}));
  return {};
 });
}
