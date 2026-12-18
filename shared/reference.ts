import type {JSONContent} from '@tiptap/core';
import {parse} from 'yaml';

export const categories=['Proposed','Accepted','Rejected','Superseded','Deprecated','API reference'] as const;
export type ReferenceEntry={id:string;category:string;version?:number;operations?:ApiOperation[]};
export const reference=(category:string):JSONContent=>({type:'reference',attrs:{category}});
type Fields=Record<string,unknown>;
const fields=(value:unknown):Fields=>value&&typeof value==='object'&&!Array.isArray(value)?value as Fields:{};
const string=(v:unknown)=>typeof v==='string'?v:'';
function block(text:string,level?:number):JSONContent{
 return {type:level?'heading':'paragraph',...(level?{attrs:{level}}:{}),content:[{type:'text',text}]};
}
export function importSpec(source:string){
 if(source.length>500000)throw Error('Use an OpenAPI file under 500 KB.');
 let spec:Fields;
 try{spec=fields(JSON.parse(source));}
 catch{spec=fields(parse(source,{maxAliasCount:0}));}
 if(!/^3\./.test(string(spec.openapi))&&spec.swagger!=='2.0')throw Error('Expected OpenAPI 3 or Swagger 2.');
 const info=fields(spec.info);
 const title=string(info.title).trim().slice(0,200)||'API reference';
 const blocks=[reference('API reference')];
 for(const value of [string(info.version),string(info.description)])if(value)blocks.push(block(value));
 let size=JSON.stringify(blocks).length;
 function add(node:JSONContent){
  size+=JSON.stringify(node).length+1;
  if(size>1200000)throw Error('Choose a smaller API definition.');
  blocks.push(node);
 }
 function json(value:unknown){
  if(value===undefined)return;
  add({type:'codeBlock',attrs:{language:'json'},content:[{type:'text',text:JSON.stringify(value,null,2)}]});
 }
 function payload(value:Fields){
  json(value.schema);
  json(value.examples);
  for(const [media,content] of Object.entries(fields(value.content))){
   add(block(media));
   json(content);
  }
 }
 if(Array.isArray(spec.servers)){
  for(const server of spec.servers){
   const url=string(fields(server).url);
   if(url)add(block('Server · '+url));
  }
 }else if(spec.host||spec.basePath){
  const host=string(spec.host),path=string(spec.basePath);
  const schemes=Array.isArray(spec.schemes)&&spec.schemes.length?spec.schemes:[''];
  for(const scheme of schemes)add(block('Server · '+(scheme?string(scheme)+'://':'')+host+path));
 }
 if(spec.security){add(block('Security',3));json(spec.security);}
 let count=0;
 for(const [path,entry] of Object.entries(fields(spec.paths))){
  const item=fields(entry);
  if(!path.startsWith('/'))continue;
  for(const [verb,value] of Object.entries(item)){
   if(!/^(get|post|patch|put|delete|options|head|trace)$/.test(verb))continue;
   if(!value||typeof value!=='object'||Array.isArray(value))continue;
   if(++count>300)throw Error('Import at most 300 operations at a time.');
   const op=fields(value);
   add(block(verb.toUpperCase()+' '+path,2));
   for(const v of [op.operationId,op.summary,op.description])if(string(v))add(block(string(v)));
   if(Array.isArray(op.tags)&&op.tags.length)add(block('Tags · '+op.tags.map(string).join(', ')));
   if(op.security){add(block('Security',3));json(op.security);}
   for(const params of [item.parameters,op.parameters])if(Array.isArray(params)){
    for(const param of params){
     const p=fields(param);
     add(block('Parameter · '+(string(p.$ref)||[string(p.name),string(p.in),string(fields(p.schema).type)||string(p.type),p.required?'required':'optional',string(p.description)].filter(Boolean).join(' · '))));
     if(p.schema!==undefined||p.example!==undefined)json({schema:p.schema,example:p.example});
    }
   }
   const request=fields(op.requestBody);
   const body=[string(request.$ref),string(request.description),request.required?'required':''].filter(Boolean);
   if(body.length||request.content)add(block(['Request',...body].join(' · ')));
   payload(request);
   for(const [status,response] of Object.entries(fields(op.responses))){
    const r=fields(response);
    add(block(['Response '+status,string(r.description)||string(r.$ref)].filter(Boolean).join(' · ')));
    payload(r);
   }
  }
 }
 if(!count)throw Error('No HTTP operations found in paths.');
 // Keep reusable definitions once, including recursive schemas. Never fetch external references.
 const groups=spec.swagger?{definitions:spec.definitions,parameters:spec.parameters,responses:spec.responses,securityDefinitions:spec.securityDefinitions}:fields(spec.components);
 for(const [group,entries] of Object.entries(groups)){
  const models=Object.entries(fields(entries));
  if(!models.length)continue;
  add(block(group==='definitions'||group==='schemas'?'Schemas':group,2));
  for(const [name,model] of models){
   add(block((spec.swagger?'#/':'#/components/')+group+'/'+name,3));
   json(model);
  }
 }
 return {title,blocks};
}

// A section index is valid only for the published page version from which it was read.
export type ApiOperation={heading:string;index:number;row?:number;refs:string[]};
export function apiOperations(doc:JSONContent,space:string){
 const operations:ApiOperation[]=[];
 let current:ApiOperation|undefined;
 function visit(node:JSONContent){
  for(const mark of node.marks??[]){
   const url=mark.attrs?.href;
   if(current&&mark.type==='link'&&typeof url==='string'&&url.startsWith('#/space/'+space+'/')&&!current.refs.includes(url))current.refs.push(url);
  }
  for(const child of node.content??[])visit(child);
 }
 const method=/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE) \/\S+$/;
 const title=(n?:JSONContent)=>n?.content?.map(c=>c.text).join('').trim()??'';
 let level=2;
 for(const [index,node] of (doc.content??[]).entries()){
  if(node.type==='table'){
   const parent=current;
   for(const [row,tr] of (node.content??[]).entries()){
    const heading=title(tr.content?.[0]?.content?.[0]);
    current=parent;
    if(method.test(heading)){
     current={heading,index,row,refs:[]};
     operations.push(current);
    }
    if(current)visit(tr);
   }
   current=parent;
   continue;
  }
  if(node.type==='heading'){
   const depth=node.attrs?.level;
   if(depth<=level)current=undefined;
   const heading=depth===3?title(node).split('·').pop()!.trim():title(node);
   if((depth===2||depth===3)&&method.test(heading)){
    level=depth;
    current={heading,index,refs:[]};
    operations.push(current);
   }
  }
  if(current)visit(node);
 }
 return operations;
}
