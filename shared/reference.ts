import type {JSONContent} from '@tiptap/core';
import {parse} from 'yaml';

export const categories=['Proposed','Accepted','Rejected','Superseded','Deprecated','API reference'] as const;
export type ReferenceEntry={id:string;category:string};
export const reference=(category:string):JSONContent=>({type:'reference',attrs:{category}});
type Fields=Record<string,unknown>;
const fields=(value:unknown):Fields=>value&&typeof value==='object'&&!Array.isArray(value)?value as Fields:{};
const string=(v:unknown)=>typeof v==='string'?v:'';
function block(text:string,level?:number):JSONContent{
 return {type:level?'heading':'paragraph',...(level?{attrs:{level}}:{}),content:[{type:'text',text}]};
}
export function importSpec(source:string){
 if(source.length>500000)throw Error('Use an OpenAPI file under 500 KB.');
 const spec=fields(parse(source,{maxAliasCount:0}));
 if(!/^3\./.test(string(spec.openapi))&&spec.swagger!=='2.0')throw Error('Expected OpenAPI 3 or Swagger 2.');
 const info=fields(spec.info);
 const title=string(info.title).trim().slice(0,200)||'API reference';
 const blocks=[reference('API reference')];
 for(const value of [string(info.version),string(info.description)])if(value)blocks.push(block(value));
 let count=0;
 for(const [path,entry] of Object.entries(fields(spec.paths))){
  const item=fields(entry);
  if(!path.startsWith('/'))continue;
  for(const [verb,value] of Object.entries(item)){
   if(!/^(get|post|patch|put|delete|options|head|trace)$/.test(verb))continue;
   if(++count>300)throw Error('Import at most 300 operations at a time.');
   const op=fields(value);
   blocks.push(block(verb.toUpperCase()+' '+path,2));
   for(const v of [op.operationId,op.summary,op.description])if(string(v))blocks.push(block(string(v)));
   for(const params of [item.parameters,op.parameters])if(Array.isArray(params)){
    for(const param of params){
     const p=fields(param);
     blocks.push(block('Parameter · '+(string(p.$ref)||[string(p.name),string(p.in),string(fields(p.schema).type)||string(p.type),p.required?'required':'optional',string(p.description)].filter(Boolean).join(' · '))));
    }
   }
   const request=fields(op.requestBody);
   const body=[string(request.$ref),string(request.description),...Object.keys(fields(request.content))].filter(Boolean);
   if(body.length)blocks.push(block('Request · '+body.join(' · ')));
   for(const [status,response] of Object.entries(fields(op.responses))){
    const r=fields(response);
    blocks.push(block(['Response '+status,string(r.description)||string(r.$ref),...Object.keys(fields(r.content))].filter(Boolean).join(' · ')));
   }
  }
 }
 if(!count)throw Error('No HTTP operations found in paths.');
 if(JSON.stringify(blocks).length>1200000)throw Error('Choose a smaller API definition.');
 return {title,blocks};
}
