import {initialTracking,fromTable,type Tracking} from '../../shared/database/drift.ts';
import {batch,plan} from '../../shared/database/plan.ts';
import {qualified} from '../../shared/database/domain.ts';
import type {Entry,Input} from '../../shared/engineering.ts';
import {fail} from './security.ts';

// The calling request owns the transaction and supplies its authorized record writer.
export async function importTables(payload:unknown,entries:Entry[],saveRecord:(input:Input,tracking:Tracking)=>Promise<string>){
  const data=batch.parse(payload);
  const names=new Set(entries.filter(e=>e.kind==='table'&&(e.fields.Database||'')===data.database)
   .map(e=>qualified({name:e.name,schema:e.fields.Schema})));
  for(const table of data.tables){
   if(names.has(qualified(table)))fail(409,'Duplicate table. Refresh and review your selection.');
   names.add(qualified(table));
  }
  const urls=new Map<string,string>();
  for(const step of plan(data).steps){
   const table=data.tables.find(t=>qualified(t)===qualified({name:step.name,schema:step.fields.Schema}))!;
   const tracking=initialTracking(fromTable(table,{adapter:table.source.adapter,paths:[table.source.path],...data.origin}));
   if(data.inventory)tracking.inventory=data.inventory;
   const url=await saveRecord({kind:'table',name:step.name,fields:step.fields,revision:0,links:step.targets.map(k=>urls.get(k)!)},tracking);
   urls.set(qualified({schema:step.fields.Schema,name:step.name}),url);
  }
}
