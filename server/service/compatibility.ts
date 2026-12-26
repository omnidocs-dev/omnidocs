import {createHash} from 'node:crypto';
import {engineeringAudit} from './engineering-audit.ts';
import {apiOperations} from '../../shared/reference.ts';
import {uniqueOperations,operationKey} from '../../shared/source-identity.ts';
import path from 'node:path';
import {getSchema} from '@tiptap/core';
import {Step} from '@tiptap/pm/transform';
import {pageExtensions} from '../../shared/page-schema.ts';
import {compileModel,type SourceFile} from '../../shared/model.ts';
import {workspaceRevision} from '../../shared/edit-contract.ts';
import {prepareEdits} from '../../shared/edit-model.ts';
import {modelUrl,pageUrl} from '../../shared/pages.ts';
import {readWorkspace} from '../workspace-store.ts';
import {isDeepStrictEqual} from 'node:util';
import {applyMigrations,migrationLevel,type SQL,type Database} from './database.ts';

const schema=getSchema(pageExtensions());
// ProseMirror can accept an old document while silently dropping unknown
// attributes. Added defaults are fine, dropping stored fields is not.
function preservesFields(input:unknown,output:unknown):boolean{
 if(input===output)return true;
 if(!input||!output||typeof input!=='object'||typeof output!=='object')return false;
 if(Array.isArray(input)&&(!Array.isArray(output)||input.length!==output.length))return false;
 return Object.entries(input).every(([key,value])=>Object.hasOwn(output,key)&&preservesFields(value,(output as Record<string,unknown>)[key]));
}
// Keep keys explicit and deterministic. Never include logins, tokens, titles or
// document bodies in the report. Compare fingerprints only on a frozen copy.
const historyTables={revision_events:'event',space_restore_sources:'proposal',history_limits:'plan_id',history_pins:'scope,kind,target,revision',catalog_versions:'space,id,revision'};
const additions={...historyTables,organization_usage:'organization,day_start,member',integration_connections:'id',git_bindings:'repo',engineering_records:'space,id',engineering_snapshots:'space,id',engineering_wire_versions:'space,id,revision',engineering_personal:'space,member,target,action'};
const tables={...additions,git_indexes:'id',git_notices:'id',
 users:'id',suspended_users:'user_id',local_accounts:'user_id',user_plans:'user_id',
 resources:'id',memberships:'id',shares:'id',archived_resources:'resource_id',
 space_versions:'space_id,version',space_proposals:'id',space_history_events:'id',
 space_review_settings:'space_id',space_reviewers:'space_id,email',
 wiki_pages:'id',wiki_versions:'page,version',wiki_comments:'id',wiki_drafts:'space,writer,target',
 wiki_live:'page',wiki_steps:'page,seq',wiki_watch:'page,member',wiki_notices:'id',
};
type Row=Record<string,string>;
export async function inspectStorage(sql:SQL,kind:Database['kind'],root:string){
 const names=new Set((await sql.all<{name:string}>(kind==='postgres'
  ?"SELECT table_name AS name FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE'"
  :"SELECT name FROM sqlite_master WHERE type='table'")).map(t=>t.name));
 const migration=names.has('omnidocs_migrations')?await migrationLevel(sql):0;
 const errors:string[]=[],warnings:string[]=[];
 const counts:Record<string,number>={},hashes:Record<string,string>={};
 const report={migration,counts,hashes,errors,warnings};
 if(!names.size)return report;
 const spaces=new Set<string>(),heads=new Map<string,Set<string>>();
 const pages=new Map<string,{space:string;parent:string|null;version:number;refs:string[]}>();
 const audit=engineeringAudit(errors,warnings),sources=new Set<string>();
 const current=new Set<string>();
 const seedHash=createHash('sha256');
 function inspectFiles(files:SourceFile[],space:string,location:string,head:boolean){
  if(new Set(files.map(f=>f.path)).size!==files.length)errors.push(location+' duplicate file');
  const model=compileModel(files);
  if(model.errors.length)errors.push(location+' invalid model');
  if(model.views.some(v=>v.type==='code'&&!v.omnidocsSchemaVersion&&
    (!v.scope||!model.entities.some(e=>e.id===v.scope&&e.kind==='component')||
     v.nodes.some(id=>!model.entities.some(e=>e.id===id&&e.kind==='code'&&e.parent===v.scope)))))
   warnings.push(location+' legacy code scope retained');
  if(head)heads.set(space,new Set([
   ...model.entities.map(e=>modelUrl(space,'entity',e.id)),...model.views.map(v=>modelUrl(space,'view',v.id)),
   ...model.relations.map(r=>modelUrl(space,'relation',r.id))
  ]));
 }
 for(const [table,order] of Object.entries(tables)){
  if((table==='git_indexes'||table==='git_notices')&&!names.has(table)){hashes[table]=createHash('sha256').digest('hex');counts[table]=0;continue;}
  if(!names.has(table)&&migration<(Object.hasOwn(historyTables,table)?7:table==='organization_usage'?6:table==='integration_connections'||table==='git_bindings'?5:table==='engineering_wire_versions'?4:table==='engineering_snapshots'?3:2)&&Object.hasOwn(additions,table)){
   hashes[table]=createHash('sha256').digest('hex');counts[table]=0;continue;
  }
  if(!names.has(table)){errors.push('Missing baseline table '+table);continue;}
  const hash=createHash('sha256');
  const keys=order.split(',');
  let cursor:unknown[]=[];
  let offset=0;
  while(true){
   const where=cursor.length?`WHERE (${order}) > (${keys.map(()=>'?').join(',')})`:'';
   const rows=await sql.all<Row>(`SELECT * FROM ${table} ${where} ORDER BY ${order} LIMIT 16`,cursor);
   for(const row of rows){
    offset++;
    hash.update(JSON.stringify(Object.keys(row).sort().map(key=>[key,row[key]]))+'\n');
    const location=table+' row '+offset;
    try{
     if(table==='catalog_versions'){
      const v=JSON.parse(row.payload);
      if(v.id!==row.id||v.revision!==Number(row.revision)||!Array.isArray(v.links))throw Error();
     }
     if(table.startsWith('engineering_'))audit.read(table,row);
     if(table==='resources'&&row.kind==='space')spaces.add(row.id);
     if(table==='space_versions'||table==='space_proposals'){
      const files:SourceFile[]=JSON.parse(row.files);
      if(workspaceRevision(files)!==row.revision)errors.push(location+' revision mismatch');
      inspectFiles(files,row.space_id,location,table==='space_versions');
      if(table==='space_proposals'&&row.state==='pending'){
       const [base]=await sql.all<Row>('SELECT files FROM space_versions WHERE id=? AND space_id=?',[row.base_id,row.space_id]);
       const [restore]=names.has('space_restore_sources')?await sql.all<Row>('SELECT v.files FROM space_restore_sources s JOIN space_versions v ON v.id=s.source WHERE s.proposal=? AND v.space_id=?',[row.id,row.space_id]):[];
       const replay=restore?{files:JSON.parse(restore.files)}:prepareEdits(JSON.parse(base.files),JSON.parse(row.commands));
       if(workspaceRevision(replay.files)!==row.revision)errors.push(location+' proposal replay differs');
      }
     }
     if(table==='wiki_pages'){
      const refs=JSON.parse(row.refs);
      if(!Array.isArray(refs)||!refs.every(ref=>typeof ref==='string')||!Array.isArray(JSON.parse(row.policy).rules))throw Error();
      pages.set(row.id,{space:row.space_id,parent:row.parent,version:Number(row.version),refs});
     }
     if(['wiki_versions','wiki_drafts','wiki_live'].includes(table)){
      const input=JSON.parse(row.content);
      const doc=schema.nodeFromJSON(input);
      doc.check();
      if(doc.type!==schema.topNodeType)throw Error();
      if(!preservesFields(input,doc.toJSON()))errors.push(location+' document loses fields on round trip');
      if(table==='wiki_versions'&&pages.get(row.page)?.version===Number(row.version)){
       current.add(row.page);
       const {space}=pages.get(row.page)!;
       sources.add(pageUrl(space,row.page));
       if(input.content?.[1]?.attrs?.category==='API reference')
        for(const op of uniqueOperations(apiOperations(input,space)))sources.add(operationKey(space,row.page,op.heading));
      }
     }
     if(table==='wiki_steps')for(const step of JSON.parse(row.steps))Step.fromJSON(schema,step);
    }catch{errors.push(location+' unreadable or incompatible');}
   }
   if(rows.length<16)break;
   cursor=keys.map(key=>rows[rows.length-1][key]);
  }
  hashes[table]=hash.digest('hex');counts[table]=offset;
 }
 for(const space of spaces){
  if(heads.has(space))continue;
  try{
   if(!/^[a-f0-9-]{36}$/.test(space))throw Error();
   const files=await readWorkspace(path.join(root,'workspaces',space));
   inspectFiles(files,space,'workspace '+space,true);
   seedHash.update(space+workspaceRevision(files));
  }catch{errors.push('Missing or unreadable workspace seed');}
 }
 for(const keys of heads.values())for(const key of keys)sources.add(key);
 audit.finish(sources);
 hashes.seeds=seedHash.digest('hex');
 for(const [id,p] of pages){
  if(!current.has(id))errors.push('Missing current page version '+id);
  const seen=new Set([id]);
  let parent=p.parent;
  while(parent){
   const owner=pages.get(parent);
   if(!owner||owner.space!==p.space||seen.has(parent)){errors.push('Invalid page hierarchy '+id);break;}
   seen.add(parent);parent=owner.parent;
  }
  if(p.refs.some(ref=>/^#\/space\/[^/]+\/(entity|view|relation)\//.test(ref)&&!heads.get(p.space)?.has(ref)||
    ref.startsWith(pageUrl(p.space,''))&&!pages.has(ref.slice(pageUrl(p.space,'').length).split('/')[0])))
   warnings.push('Unresolved reference on page '+id);
 }
 return report;
}

// Called only with writers stopped and a verified backup. A mismatch throws
// inside the same transaction as the DDL, before the new schema is committed.
export async function guardedUpgrade(db:Database,root:string){
 return db.transaction(async sql=>{
  const before=await inspectStorage(sql,db.kind,root);
  if(before.errors.length)throw Error('Upgrade blocked: '+before.errors.slice(0,5).join(', '));
  await applyMigrations(sql,db.kind);
  const after=await inspectStorage(sql,db.kind,root);
  const existing=Object.keys(before.hashes).length>0;
  if(after.errors.length||existing&&(!isDeepStrictEqual(before.hashes,after.hashes)||!isDeepStrictEqual(before.warnings,after.warnings)))
   throw Error('Upgrade rolled back: protected records or compatibility findings changed.');
  return after;
 });
}
