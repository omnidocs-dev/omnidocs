import {apiOperations,reference,type ApiOperation} from '../shared/reference.ts';
import type {JSONContent} from '@tiptap/core';
import {modelUrl,pageUrl,type PageData,type PageItem} from '../shared/pages';
import {pageRequest} from './page-client';

export type CanvasTarget={kind:'entity'|'relation'|'view';id:string;label:string};
export type PageAction='create'|'link'|'api'|'createApi';
export function linkedContent(space:string,target:CanvasTarget,existing?:JSONContent,operation?:ApiOperation,api=false):JSONContent{
 const label=target.label.trim()||target.id;
 const link={type:'paragraph',content:[{type:'text',text:label,marks:[{type:'link',attrs:{href:modelUrl(space,target.kind,target.id)}}]}]};
 if(operation){
  const section=existing&&apiOperations(existing,space).find(o=>o.index===operation.index&&o.row===operation.row&&o.heading===operation.heading);
  if(!section||!existing||section.refs.includes(modelUrl(space,target.kind,target.id)))throw Error('Operation changed or already linked. Reopen the list.');
  const content=[...existing.content??[]];
  if(section.row===undefined)content.splice(section.index+1,0,link);
  else{
   const table=structuredClone(content[section.index]);
   const cell=table.content?.[section.row]?.content?.[0];
   if(!cell?.content)throw Error('Operation row unavailable.');
   cell.content.push(link);
   content[section.index]=table;
  }
  return {...existing,content};
 }
 if(existing?.content?.[1]?.attrs?.category==='API reference'){
  const content=[...existing.content];
  content.splice(2,0,link);
  return {...existing,content};
 }
 if(existing)return {...existing,content:[...existing.content??[],link]};
 return {type:'doc',content:[
  {type:'heading',attrs:{level:1},content:[{type:'text',text:label.slice(0,200).trim()}]},
  ...(api?[reference('API reference')]:[]),link,{type:'paragraph'},
 ]};
}

export async function createLinkedPage(space:string,csrf:string,target:CanvasTarget,api=false){
 // Reserve the tab during the click, before the asynchronous creation request.
 const tab=window.open('about:blank','_blank');
 if(!tab)throw Error('Allow pop-ups for OmniDocs to create a linked page.');
 tab.opener=null;
 tab.document.title='Opening Pages…';
 try{
  const {id}=await pageRequest<{id:string}>('/api/spaces/'+space+'/pages',csrf,{parent:null,content:linkedContent(space,target,undefined,undefined,api)});
  if(!tab.closed)tab.location.replace(new URL(pageUrl(space,id)+'/edit',location.href).href);
  return id;
 }catch(error){
  tab.close();
  throw error;
 }
}

export async function linkExistingPage(space:string,csrf:string,target:CanvasTarget,page:PageItem,operation?:ApiOperation){
 const url='/api/spaces/'+space+'/pages/'+page.id;
 const {content,versions}=await pageRequest<PageData>(url);
 if(versions[0].version!==page.version)throw Error('This page changed. Reopen the list to see the latest version.');
 await pageRequest(url+'/save',csrf,{version:page.version,content:linkedContent(space,target,content,operation)});
}
