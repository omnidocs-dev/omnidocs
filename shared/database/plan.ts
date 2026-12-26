import {z} from 'zod';
import {qualified,tableSchema,type Table} from './domain.ts';

export const originSchema=z.object({repository:z.string().trim().max(512),sha:z.string().regex(/^[0-9a-f]{40,64}$/i),
 id:z.uuid().optional(),ref:z.string().max(512).optional(),paths:z.array(z.string().min(1).max(1024)).min(1).max(20).optional()});
export const batch=z.object({
 inventory:z.array(z.string().min(1).max(257)).max(256).optional(),
 tables:z.array(tableSchema).min(1).max(25),
 database:z.string().trim().max(120),
 origin:originSchema.optional()
}).strict();
type Batch=z.infer<typeof batch>;

export function fields(table:Table){
 return {
  Columns:table.columns.map(c=>c.name+' '+c.definition).join('\n'),
  Constraints:table.constraints.join('\n'),
  'Foreign keys':table.references.map(r=>r.column+' → '+qualified({name:r.target,schema:r.schema})+'.'+r.key).join('\n')
 };
}

// Only selected, unambiguous tables participate. Existing records are never implicitly linked.
export function plan(input:Batch){
 const selected=new Map(input.tables.map(t=>[qualified(t),t]));
 if(selected.size!==input.tables.length)throw Error('Choose unique table names.');
 const visiting=new Set<string>(),done=new Set<string>(),warnings:string[]=[];
 const steps:{name:string;targets:string[];fields:Record<string,string>}[]=[];
 function visit(t:Table){
  const name=qualified(t);
  if(done.has(name))return;
  visiting.add(name);
  const targets=new Set<string>();
  for(const r of t.references){
   const key=qualified({schema:r.schema??t.schema,name:r.target});
   const target=selected.get(key);
   if(!target||visiting.has(key)||!target.columns.some(c=>c.name===r.key)){
    warnings.push(name+'.'+r.column+' → '+key+'.'+r.key+' · '+(visiting.has(key)?'cyclic':'unresolved'));
    continue;
   }
   visit(target);
   targets.add(key);
  }
  visiting.delete(name);
  done.add(name);
  const origin=input.origin;
  const source=(origin?origin.repository+' @ '+origin.sha+' · ':'')+t.source.path+':'+t.source.line+' · '+t.source.adapter;
  steps.push({name:t.name,targets:[...targets],fields:{...fields(t),Database:input.database,Schema:t.schema??'',Source:source}});
 }
 input.tables.forEach(visit);
 return {steps,warnings};
}
