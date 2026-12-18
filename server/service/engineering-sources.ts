import {disabled} from './engineering-settings.ts';
import {z} from 'zod';
import {importFields} from '../../shared/engineering-import.ts';
import {fail} from './security.ts';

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

import {createHmac,timingSafeEqual} from 'node:crypto';
import type {Database} from './database.ts';
import {recordInput,type Entry} from '../../shared/engineering.ts';

type Source=z.infer<typeof sourceSchema>;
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
  entry.updated=Date.now();
  entry.activity=[...(entry.activity??[]),{at:entry.updated,by:'Integration',status:entry.fields.Health||entry.fields['Test result']||entry.fields['File path']||'',version:entry.fields.Deployment||entry.fields.Revision||String(entry.revision)}].slice(-100);
 }
 await db.transaction(async sql=>{
  await sql.run('UPDATE engineering_records SET payload=?,revision=? WHERE space=? AND id=? AND revision=?',[JSON.stringify(entry),entry.revision,space,record,revision]);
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
 const timer=setInterval(()=>{for(const source of sources())if(source.intervalMinutes)void run(source);},60000);
 timer.unref();
 return {run,async close(){clearInterval(timer);await Promise.all(active.values());}};
}
