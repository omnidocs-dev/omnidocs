import {z} from 'zod';
import {entryUrl,type Entry,type Input} from '../../shared/engineering.ts';
import {tableSchema,qualified} from '../../shared/database/domain.ts';
import {originSchema} from '../../shared/database/plan.ts';
import {compare,decision,designShape,fromTable,initialTracking,properties,shapeOf,type Tracking} from '../../shared/database/drift.ts';
import {fail} from './security.ts';

const request=z.object({id:z.uuid(),revision:z.number().int().positive(),table:tableSchema,origin:originSchema.optional(),
 establish:z.boolean().default(false),choices:z.array(decision).max(520)}).strict();

// A review is an editor-submitted snapshot, never a request to modify Git.
export function reconcile(payload:unknown,entries:Entry[],space:string):{input:Input;tracking:Tracking}{
 const {id,revision,table,origin,establish,choices}=request.parse(payload);
 const old=entries.find(e=>e.id===id&&e.kind==='table');
 if(!old)fail(404,'Table unavailable.');
 if(old.revision!==revision)fail(409,'Design changed. Reload and compare again.');
 const check=fromTable(table,{adapter:table.source.adapter,paths:[table.source.path],...origin});
 const previous=old.tracking;
 const source=previous?.base.source;
 const design=designShape(old);
 if(qualified(check.shape)!==qualified(previous?.base.shape??design)||source&&(source.id!==origin?.id||source.ref!==origin?.ref||source.adapter!==table.source.adapter))
  fail(409,'Compare the same table, repository and branch.');
 const input:Input={kind:'table',id,revision,name:old.name,fields:{...old.fields},links:[...old.links]};
 if(!previous){
  if(!establish||choices.length||compare(check.shape,design,check.shape).status!=='sync')
   fail(409,'A first baseline requires matching design and source.');
  return {input,tracking:initialTracking(check)};
 }
 const report=compare(previous.base.shape,design,check.shape);
 const baseline=properties(previous.base.shape),next=properties(design);
 const tracking:Tracking={...previous,recovered:false,checked:Date.now(),review:check,notes:previous.notes.filter(n=>
  report.rows.some(r=>r.key===n.key&&r.design===n.design&&r.code===n.code&&!choices.some(c=>c.key===n.key)))};
 if(new Set(choices.map(c=>c.key)).size!==choices.length)fail(422,'Choose one action per difference.');
 let advance=false;
 for(const choice of choices){
  const {key,action}=choice;
  const row=report.rows.find(r=>r.key===key);
  if(!row)fail(409,'Difference unavailable.');
  if(action==='code'||action==='accept'){
   if(action==='accept'&&row.status!=='sync')fail(409,'Both sides must agree before accepting.');
   if(action==='code'){
    if(row.code===undefined)next.delete(key);else next.set(key,row.code);
   }
   if(row.code===undefined)baseline.delete(key);else baseline.set(key,row.code);
   advance=true;
  }else tracking.notes.push({...choice,design:row.design,code:row.code});
 }
 if(advance){
  tracking.version++;
  tracking.accepted=tracking.checked;
  tracking.base={shape:shapeOf(baseline),source:check.source};
 }
 if(choices.some(c=>c.action==='code')){
  const result=shapeOf(next);
  input.name=result.name;
  if(entries.some(e=>e.kind==='table'&&e.id!==id&&e.name===result.name&&(e.fields.Schema||'')===result.schema&&(e.fields.Database||'')===(old.fields.Database||'')))
   fail(409,'Another table already has this name.');
  const f=input.fields;
  f.Schema=result.schema;
  f.Columns=result.columns;
  if(choices.some(c=>c.action==='code'&&c.key==='Constraints'))f.Constraints=result.constraints;
  if(choices.some(c=>c.action==='code'&&c.key==='Foreign keys')){
   f['Foreign keys']=result.keys;
   for(const r of table.references){
    const matches=entries.filter(e=>e.kind==='table'&&e.id!==id&&e.name===r.target&&(e.fields.Schema||'')===(r.schema??result.schema)&&(e.fields.Database||'')===(f.Database||''));
    if(matches.length===1){
     const url=entryUrl(space,matches[0].id);
     if(!input.links.includes(url))input.links.push(url);
    }
   }
  }
  for(const line of result.keys.split('\n').filter(Boolean))
   if(!next.has('Column '+line.split(/\s/)[0]))fail(409,'Review foreign keys before removing a referenced column.');
 }
 return {input,tracking};
}

// Validate identity and freshness inside the same transaction as the design write.
export async function verifyRevision(sql:import('./database.ts').SQL,space:string,source:Tracking['review']['source']){
 if(!source.id)return;
 const [row]=await sql.all<{revision:string;latest:string|null;project:string;failure:string|null}>(
  'SELECT revision,latest,project,failure FROM git_indexes WHERE id=? AND space=?',[source.id,space]);
 if(!row?.latest||row.failure||row.revision!==source.ref||JSON.parse(row.project).path!==source.repository)
  fail(409,'Repository or branch changed. Sync and compare again.');
 const snapshot=JSON.parse(row.latest);
 const paths=new Set([...Object.keys(snapshot.files),...snapshot.pathsOnly??[]]);
 if(snapshot.sha!==source.sha||!source.paths.includes(source.path??'')||source.paths.some(p=>!paths.has(p)))
  fail(409,'Source revision changed. Refresh the comparison.');
}
