import {analyze,extractors} from '../shared/database/analyze';
import {qualified,type Analysis,type Source,type Table} from '../shared/database/domain';
import {fromTable,inspect,matchTable,designShape,type Binding,type Report} from '../shared/database/drift';
import type {Entry} from '../shared/engineering';
import type {RepoReport} from '../shared/code-index';
import {pageRequest} from './page-client';

export type Review=Report&{table?:Table};
export type Scan={reports:Map<string,Review>;extra:string[];added:string[];messages:string[]};
export function localTable(e:Entry):Review|undefined{
 if(e.tracking||e.fields.Source||e.kind!=='table')return;
 return {status:'local',rows:[{key:'Table',design:e.name,status:'local',risk:'Review'}],
  problem:'Created in the design without a source. Compare a schema to check the table name.'};
}
export function scanTables(entries:Entry[],result:Analysis,source:Binding,database:string):Scan{
 const reports=new Map<string,Review>(),messages=[...result.warnings];
 const seen=new Set<string>();
 const inventories:string[][]=[];
 for(const e of entries){
  if((e.fields.Database||'')!==database)continue;
  const prior=e.tracking?.base;
  if(prior&&(prior.source.id!==source.id||prior.source.ref!==source.ref||prior.source.adapter!==source.adapter))continue;
  if(prior?.source.id&&e.tracking?.inventory&&prior.source.paths.length===source.paths.length&&prior.source.paths.every(p=>source.paths.includes(p)))
   inventories.push(e.tracking.inventory);
  const identity=prior?.shape??designShape(e);
  const table=matchTable(result.tables,identity);
  if(!table){
   const complete=prior&&source.id&&prior.source.paths.every(p=>source.paths.includes(p))&&!result.warnings.length;
   if(complete){
    const changed=inspect(e,e.tracking,prior).status!=='sync';
    reports.set(e.id,{status:changed?'conflict':'code',rows:[{key:'Table',base:identity.name,design:e.name,status:changed?'conflict':'code',risk:'Breaking'}],
     problem:'Missing from the checked files. Check for a move or rename before deleting anything.'});
   }else if(localTable(e)){
    const status=result.warnings.length?'local':'design';
    reports.set(e.id,{status,rows:[{key:'Table',design:e.name,status,risk:'Review'}],
     problem:'Only in the design relative to these files. No matching CREATE TABLE or model was found.'});
   }else reports.set(e.id,inspect(e,e.tracking,undefined,'No matching declaration in these files.'));
   continue;
  }
  seen.add(qualified(table));
  const check=fromTable(table,source);
  const report=inspect(e,e.tracking,check);
  if(result.warnings.length&&!(prior?.source.sha&&prior.source.sha===source.sha&&report.status==='sync')){
   report.status='unknown';report.problem='Partial extraction. Use complete declarations before resolving changes.';
   report.rows=[];delete report.check;
  }
  reports.set(e.id,{...report,table});
 }
 const other=result.tables.map(qualified).filter(n=>!seen.has(n));
 const added=source.id&&inventories.length&&!result.warnings.length?other.filter(name=>inventories.every(names=>!names.includes(name))):[];
 return {reports,messages,added,extra:other.filter(n=>!added.includes(n))};
}
export async function checkGit(space:string,csrf:string,entries:Entry[]):Promise<Scan>{
 const base='/api/spaces/'+space+'/code-index';
 const {repos}=await pageRequest<{repos:RepoReport[]}>(base);
 const groups=new Map<string,Entry[]>();
 for(const entry of entries){
  const source=entry.tracking?.base.source;
  if(!source?.id)continue;
  const key=JSON.stringify([source.id,source.ref,source.adapter,[...source.paths].sort(),entry.fields.Database||'']);
  const group=groups.get(key)??[];
  group.push(entry);groups.set(key,group);
 }
 const reports=new Map<string,Review>(),extra:string[]=[],added:string[]=[],messages:string[]=[];
 if(!groups.size)messages.push('No Git baseline. Use Compare source to select a synced repository or paste declarations.');
 const manual=new Map<string,Review[]>();
 for(const group of groups.values()){
  const source=group[0].tracking!.base.source;
  const db=group[0].fields.Database||'';
  const local=entries.filter(e=>(e.fields.Database||'')===db&&localTable(e));
  const repo=repos.find(r=>r.id===source.id&&r.ref===source.ref);
  const adapter=extractors.find(a=>a.id===source.adapter);
  try{
   if(!repo?.current||repo.error||repo.status!=='ready'||!adapter)throw Error('Sync the original repository and branch in Code intelligence first.');
   const sha=repo.current.sha;
   const {files}=await pageRequest<{files:Source[]}>(base+'/preview',csrf,{id:repo.id,paths:source.paths,sha});
   const scan=scanTables([...group,...local],analyze(adapter,files),{...source,sha},db);
   for(const e of local){
    const checks=manual.get(e.id)??[];
    checks.push(scan.reports.get(e.id)!);manual.set(e.id,checks);scan.reports.delete(e.id);
   }
   for(const [id,r] of scan.reports)reports.set(id,r);
   const names=new Set(entries.filter(e=>(e.fields.Database||'')===db).map(e=>qualified(designShape(e))));
   const prefix=repo.project.path+' · ';
   added.push(...scan.added.filter(n=>!names.has(n)).map(n=>prefix+n));
   extra.push(...scan.extra.filter(n=>!names.has(n)).map(n=>prefix+n));messages.push(repo.project.path+' · '+repo.ref+' @ '+sha.slice(0,10)+' · synced '+new Date(repo.current.at).toLocaleString(),...scan.messages);
  }catch(e){
   const problem=(e as Error).message;
   messages.push(problem);
   for(const e of local)manual.set(e.id,[...manual.get(e.id)??[],{status:'unknown',rows:[],problem}]);
   for(const entry of group)reports.set(entry.id,inspect(entry,entry.tracking,undefined,problem));
  }
 }
 for(const [id,checks] of manual){
  const found=checks.filter(c=>c.table);
  const failure=checks.find(c=>c.status==='unknown');
  if(failure)reports.set(id,failure);
  else if(found.length>1)reports.set(id,{status:'unknown',rows:[],problem:'Multiple sources match. Choose Compare source.'});
  else reports.set(id,found[0]??checks.find(c=>c.status==='local')??checks[0]);
 }
 return {reports,extra:[...new Set(extra)],added:[...new Set(added)],messages};
}
