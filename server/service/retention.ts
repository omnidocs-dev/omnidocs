import {z} from 'zod';
import {defaultHistory,type HistoryLimits} from '../../shared/plans.ts';
import {fail} from './security.ts';
import type {Database,SQL} from './database.ts';
import {recordEvent} from './activity.ts';

type Kind='page'|'architecture'|'catalog';
const day=86400000;
export async function policy(sql:SQL,scope:string){
 const [p]=await sql.all<{plan:string;plan_id:string|null;versions:number|null;days:number|null;installed:number}>(`
 SELECT COALESCE(u.plan_id,'free') AS plan,h.plan_id,h.versions,h.days,m.applied_at AS installed
 FROM resources r LEFT JOIN resources p ON p.id=r.parent_id LEFT JOIN resources g ON g.id=p.parent_id
 LEFT JOIN user_plans u ON u.user_id=COALESCE(g.owner_id,p.owner_id,r.owner_id)
 LEFT JOIN history_limits h ON h.plan_id=u.plan_id OR (u.plan_id IS NULL AND h.plan_id='free')
 JOIN omnidocs_migrations m ON m.id=7 WHERE r.id=?`,[scope]);
 if(!p)fail(404,'History unavailable.');
 return {...(p.plan_id?{versions:p.versions,days:p.days}:defaultHistory(p.plan)),installed:Number(p.installed)};
}
export async function pins(sql:SQL,scope:string,kind:Kind,target:string){
 return new Set((await sql.all<{revision:number}>('SELECT revision FROM history_pins WHERE scope=? AND kind=? AND target=?',[scope,kind,target])).map(r=>r.revision));
}
export const pinInput=z.object({revision:z.number().int().positive(),pinned:z.boolean()}).strict();
export async function pin(sql:SQL,scope:string,kind:Kind,target:string,revision:number,pinned:boolean){
 const values=[scope,kind,target,revision];
 await sql.run(pinned?'INSERT INTO history_pins(scope,kind,target,revision) VALUES(?,?,?,?) ON CONFLICT DO NOTHING':
  'DELETE FROM history_pins WHERE scope=? AND kind=? AND target=? AND revision=?',values);
}

// Archive the stored record before mutation. Never persist a viewer-specific projection.
export async function archiveRecord(sql:SQL,scope:string,target:string,revision:number){
 await sql.run(`INSERT INTO catalog_versions(space,id,revision,payload)
 SELECT space,id,revision,payload FROM engineering_records WHERE space=? AND id=? AND revision=?
 ON CONFLICT DO NOTHING`,[scope,target,revision]);
}
export function jsonField(sql:SQL,key:'updated'|'author'|'links'|'pageGuards'|'kind'){
 return sql.postgres?`(payload::json->>'${key}')`:`json_extract(payload,'$.${key}')`;
}
type Row={revision:number;at:number;protected?:number;id?:string;author_id?:string;presentation?:number;title?:string;wire?:number};
export async function trim(sql:SQL,scope:string,kind:Kind,target:string,now=Date.now(),limits?:HistoryLimits&{installed:number}){
 const {versions,days,installed}=limits??await policy(sql,scope);
 if(versions===null&&days===null)return;
 let rows:Row[];
 if(kind==='page'){
  rows=await sql.all(`SELECT version AS revision,created AS at,CASE WHEN EXISTS
   (SELECT 1 FROM wiki_comments c WHERE c.page=v.page AND c.version=v.version) THEN 1 ELSE 0 END AS protected
   FROM wiki_versions v WHERE page=? ORDER BY version DESC`,[target]);
 }else if(kind==='architecture'){
  rows=await sql.all(`SELECT version AS revision,created_at AS at,id,author_id,presentation,title,
   CASE WHEN EXISTS(SELECT 1 FROM space_proposals p WHERE p.base_id=v.id) OR EXISTS(SELECT 1 FROM space_restore_sources h WHERE h.source=v.id) THEN 1 ELSE 0 END AS protected
   FROM space_versions v WHERE space_id=? ORDER BY version DESC`,[scope]);
 }else{
  const time=jsonField(sql,'updated');
  rows=await sql.all(`SELECT revision,${time} AS at,0 AS wire FROM catalog_versions WHERE space=? AND id=?
   UNION ALL SELECT revision,${time},1 FROM engineering_wire_versions WHERE space=? AND id=?
   UNION ALL SELECT revision,${time},0 FROM engineering_records r WHERE space=? AND id=?
    AND NOT EXISTS (SELECT 1 FROM engineering_wire_versions w WHERE w.space=r.space AND w.id=r.id AND w.revision=r.revision)
   ORDER BY revision DESC`,[scope,target,scope,target,scope,target]);
 }
 if(rows.length<2)return;
 const kept=await pins(sql,scope,kind,target);
 let count=0;
 for(const row of rows){
  const at=Number(row.at);
  if(row!==rows[0]&&(kept.has(row.revision)||row.protected))continue;
  count++;
  if(row===rows[0]||!Number.isFinite(at)||at<=installed&&now<installed+30*day)continue;
  if((versions===null||count<=versions)&&(days===null||at>=now-days*day))continue;
  if(kind==='page'){
   await sql.run('DELETE FROM wiki_versions WHERE page=? AND version=?',[target,row.revision]);
  }else if(kind==='architecture'){
   // Keep attribution for reports after removing the full snapshot.
   if(row.author_id)await recordEvent(sql,row.author_id,row.presentation?'architecture.layout':'architecture.publish',scope,at,
    {target:'',revision:row.revision,title:row.title!});
   await sql.run('UPDATE space_versions SET parent_id=NULL WHERE space_id=? AND parent_id=?',[scope,row.id]);
   await sql.run('DELETE FROM space_versions WHERE space_id=? AND id=?',[scope,row.id]);
  }else{
   await sql.run('DELETE FROM '+(row.wire?'engineering_wire_versions':'catalog_versions')+' WHERE space=? AND id=? AND revision=?',[scope,target,row.revision]);
  }
 }
}

// Sweep independently of edits so a quiet Space also respects age and plan changes.
export async function sweepHistory(db:Database,stopped=()=>false){
 const scopes=await db.transaction(sql=>sql.all<{id:string}>("SELECT id FROM resources WHERE kind IN ('space','organization')"),'read');
 for(const {id} of scopes){
  if(stopped())return;
  const items=await db.transaction(sql=>sql.all<{target:string;kind:Kind}>(`
   SELECT id AS target,'page' AS kind FROM wiki_pages WHERE space_id=?
   UNION ALL SELECT DISTINCT space_id,'architecture' FROM space_versions WHERE space_id=?
   UNION ALL SELECT DISTINCT id,'catalog' FROM catalog_versions WHERE space=?
   UNION SELECT DISTINCT id,'catalog' FROM engineering_wire_versions WHERE space=?`,[id,id,id,id]),'read');
  for(let i=0;i<items.length&&!stopped();i+=25){
   await db.transaction(async sql=>{
    const limits=await policy(sql,id);
    for(const item of items.slice(i,i+25))await trim(sql,id,item.kind,item.target,Date.now(),limits);
   },{space:id});
  }
 }
}
