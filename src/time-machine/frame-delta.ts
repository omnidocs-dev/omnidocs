import {diffLines} from 'diff';
import {compileModel} from '../../shared/model';
import {readMachine} from '../../shared/machine';
import {messages} from '../../shared/engineering';
import type {Snapshot} from './sources';

export type Tone='added'|'removed'|'changed';
type Item={key:string;name:string;value:unknown;parent?:string};
export type Cue={key:string;name:string;tone:Tone};
export const columnKey=(id:string,name:string)=>JSON.stringify([id,name]);

function items(data:Snapshot):Item[]{
 const out:Item[]=[];
 if(data.tables)for(const t of data.tables){
  const {Columns,...fields}=t.fields;
  const parent='node:'+t.id;
  out.push({key:parent,name:t.name,value:[t.name,fields,t.links]});
  for(const row of Columns.split('\n').filter(s=>s.trim())){
   const name=row.trim().split(/\s/)[0];
   out.push({key:columnKey(t.id,name),name:t.name+'.'+name,value:row,parent});
  }
 }
 if(data.files){
  const model=compileModel(data.files);
  for(const {raw,relationships,...entity} of model.entities)out.push({key:'node:'+entity.id,name:entity.name,value:entity});
  for(const r of model.relations)out.push({key:'edge:'+r.id,name:r.label,value:r});
  for(const v of model.views)out.push({key:'view:'+v.id,name:v.name,value:v});
 }
 const e=data.entry;
 if(e?.wire)for(const b of e.wire.boxes)out.push({key:'layer:'+b.id,name:b.text||b.type,value:b});
 if(e?.kind==='machine'){
  const m=readMachine(e.fields.Definition);
  for(const s of m?.states??[])out.push({key:'node:'+s.id,name:s.name,value:[s,m?.initial===s.id]});
  for(const t of m?.transitions??[])out.push({key:'edge:'+t.id,name:t.event,value:t});
 }
 if(e?.kind==='sequence')messages(e.fields.Messages).forEach((m,i)=>{
  if(m)out.push({key:'message:'+i,name:m.label,value:m});
 });
 return out;
}

export function frameDelta(before:Snapshot,after:Snapshot){
 const index=(s:Snapshot)=>new Map(items(s).map(item=>[item.key,item]));
 const left=index(before),right=index(after),cues:Cue[]=[];
 for(const [key,item] of left)if(!right.has(key)&&(!item.parent||right.has(item.parent)))
  cues.push({key,name:item.name,tone:'removed'});
 for(const [key,item] of right){
  const old=left.get(key);
  if(!old&&item.parent&&!left.has(item.parent))continue;
  if(!old||JSON.stringify(item.value)!==JSON.stringify(old.value))
   cues.push({key,name:old&&old.name!==item.name?old.name+' → '+item.name:item.name,tone:old?'changed':'added'});
 }
 if(cues.length||before.text===after.text)return {cues};
 const lines=diffLines(before.text,after.text,{maxEditLength:1500,timeout:160});
 if(lines)for(const l of lines){
  if(!l.added&&!l.removed)continue;
  const name=l.value.trim().slice(0,100);
  if(name)cues.push({key:'text:'+cues.length,name,tone:l.added?'added':'removed'});
 }
 return {cues,lines};
}
