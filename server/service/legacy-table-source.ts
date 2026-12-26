import {designShape,initialTracking,type Binding} from '../../shared/database/drift.ts';
import type {Entry} from '../../shared/engineering.ts';
import type {SQL} from './database.ts';

// The old importer recorded the commit and file in Source. Only revision one
// can stand in for the imported design without reading historical user data.
export async function recoverSources(sql:SQL,space:string,entries:Entry[]){
 const candidates=entries.filter(e=>e.kind==='table'&&!e.tracking&&e.revision===1&&e.fields.Source);
 if(!candidates.length)return;
 const rows=await sql.all<{id:string;project:string;revision:string;latest:string;baseline:string|null}>(
  'SELECT id,project,revision,latest,baseline FROM git_indexes WHERE space=? AND latest IS NOT NULL',[space]);
 const repos=rows.map(row=>({id:row.id,ref:row.revision,name:JSON.parse(row.project).path,
  snapshots:[row.latest,row.baseline].filter(Boolean).map(s=>{
   const snapshot=JSON.parse(s!);
   return {sha:snapshot.sha,paths:new Set([...Object.keys(snapshot.files),...snapshot.pathsOnly??[]])};
  })}));
 const groups=new Map<string,Binding[]>();
 for(const e of candidates){
  const m=/^(.+) @ ([a-f0-9]{40,64}) · (.+):(\d+) · (sql|prisma)$/.exec(e.fields.Source);
  if(!m)continue;
  const [,repository,sha,path,line,adapter]=m;
  const matches=repos.filter(r=>r.name===repository&&r.snapshots.some(s=>s.sha===sha&&s.paths.has(path)));
  if(matches.length!==1)continue;
  const {id,ref}=matches[0];
  const source:Binding={repository,sha,path,line:Number(line),adapter,id,ref,paths:[path]};
  const key=JSON.stringify([id,ref,sha,adapter,e.fields.Database||'']);
  const list=groups.get(key)??[];
  list.push(source);groups.set(key,list);
  e.tracking={...initialTracking({source,shape:designShape(e)},e.updated),recovered:true};
 }
 for(const list of groups.values()){
  const paths=[...new Set(list.map(s=>s.path!))].sort();
  for(const s of list){
   const start=Math.floor(paths.indexOf(s.path!)/20)*20;
   s.paths=paths.slice(start,start+20);
  }
 }
}
