import type {JSONContent} from '@tiptap/core';
import {parse} from 'yaml';
import {apiOperations} from './reference.ts';
import {operationContent,uniqueOperations} from './source-identity.ts';
import {accepts,type Variable} from './machine-variables.ts';

type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj=>x&&typeof x==='object'&&!Array.isArray(x)?x as Obj:{};
export type Field={path:string;variable:Variable};
function field(path:string,name:string,type:string,required:boolean,schema:Obj={}):Field{
 const options=Array.isArray(schema.enum)&&schema.enum.length&&schema.enum.every(x=>typeof x==='string')?schema.enum as string[]:undefined;
 const variable:Variable={name:name.replace(/\W/g,'_').replace(/^(?=\d)/,'_'),required,
  type:options?'Enum':/^(bool|boolean)$/i.test(type)?'Boolean':
   /^(integer|int\d*|smallint|bigint|tinyint|serial|bigserial)$/i.test(type)?'Integer':
   /^(number|decimal|numeric|float\d*|real|double|money)$/i.test(type)?'Number':'String',options};
 if(accepts(variable,schema.default))variable.default=schema.default as Variable['default'];
 return {path,variable};
}
export function tableFields(columns:string){
 return columns.split('\n').filter(line=>line.trim()).map(line=>{
  const [name,type='']=line.trim().split(/\s+/);
  return field(name,name,type.split('(')[0],/\b(PK|NOT NULL|PRIMARY KEY)\b/i.test(line));
 });
}

function reader(refs:Map<string,unknown>){
 const result:Field[]=[];
 let budget=5000;
 function walk(raw:unknown,path:string,name='',required=false,depth=0){
  if(depth>20||--budget<0)return;
  const s=obj(raw);
  const visit=(x:unknown,p=path,n=name,r=required)=>walk(x,p,n,r,depth+1);
  if(typeof s.$ref==='string'){
   if(refs.has(s.$ref))visit(refs.get(s.$ref));
   return;
  }
  for(const key of ['schema','payload','message','publish','subscribe'])if(s[key])visit(s[key]);
  for(const group of ['messages','content'])for(const [k,v] of Object.entries(obj(s[group])))visit(v,path+'.'+k);
  for(const key of ['allOf','oneOf','anyOf'])if(Array.isArray(s[key]))for(const part of s[key])visit(part);
  for(const [k,v] of Object.entries(obj(s.properties)))visit(v,path+'.'+k,k,Array.isArray(s.required)&&s.required.includes(k));
  if(s.items)visit(s.items,path+'[]');
  const type=Array.isArray(s.type)?s.type.find(t=>t!=='null'):s.type;
  if(name&&(Array.isArray(s.enum)||['number','integer','string','boolean'].includes(String(type))))
   result.push(field(path,name,String(type),required,s));
 }
 return {walk,result};
}
export function eventFields(raw:string){
 const schema=obj(parse(raw,{maxAliasCount:0}));
 const refs=new Map<string,unknown>();
 for(const group of ['messages','schemas'])for(const [name,v] of Object.entries(obj(schema[group]??obj(schema.components)[group])))refs.set('#/components/'+group+'/'+name,v);
 for(const [k,v] of Object.entries(obj(schema.$defs)))refs.set('#/$defs/'+k,v);
 const {walk,result}=reader(refs);
 walk(schema.channel??schema,'payload');
 return result;
}
export function apiFields(doc:JSONContent,space:string,heading:string){
 const ops=apiOperations(doc,space);
 const op=uniqueOperations(ops).find(o=>o.heading===heading);
 if(!op)return [];
 const blocks=doc.content??[];
 const text=(node?:JSONContent)=>node?.content?.map(c=>c.text).join('').trim()??'';
 const refs=new Map<string,unknown>();
 for(const [i,n] of blocks.entries())if(n.type==='heading'&&text(n).startsWith('#/')&&blocks[i+1]?.type==='codeBlock'){
  try{refs.set(text(n),JSON.parse(text(blocks[i+1])));}catch{/* Incomplete example */}
 }
 const {walk,result}=reader(refs);
 const content=operationContent(doc,op,ops);
 let scope='Request',parameter='',required=false;
 for(const n of Array.isArray(content)?content:content.content??[]){
  const label=text(n);
  if(n.type==='paragraph'){
   const [key,name,location,type,flag]=label.split(' · ');
   if(key==='Parameter'){
    parameter=name;required=flag==='required';scope='Parameter.'+location+'.'+name;
    if(name?.startsWith('#/')){
     const p=obj(refs.get(name));
     if(typeof p.name==='string')walk(p,'Parameter.'+p.in+'.'+p.name,p.name,p.required===true);
    }else if(name&&type&&!['object','array','optional','required'].includes(type))result.push(field(scope,name,type,required));
   }else if(key==='Request'||key.startsWith('Response ')){scope=key;parameter='';required=false;}
  }
  if(n.type==='codeBlock'){
   try{walk(JSON.parse(label),scope,parameter,required);}catch{/* Non-schema code */}
   parameter='';
  }
 }
 return [...new Map(result.map(f=>[f.path,f])).values()];
}
