import type {JSONContent} from '@tiptap/core';
import {modelUrl,pageUrl,type PageData,type PageItem} from '../shared/pages';
import {pageRequest} from './page-client';

export type CanvasTarget={kind:'entity'|'relation'|'view';id:string;label:string};
export type PageAction='create'|'link';
export function linkedContent(space:string,target:CanvasTarget,existing?:JSONContent):JSONContent{
 const label=target.label.trim()||target.id;
 const link={type:'paragraph',content:[{type:'text',text:label,marks:[{type:'link',attrs:{href:modelUrl(space,target.kind,target.id)}}]}]};
 if(existing)return {...existing,content:[...existing.content??[],link]};
 return {type:'doc',content:[
  {type:'heading',attrs:{level:1},content:[{type:'text',text:label.slice(0,200).trim()}]},
  link,{type:'paragraph'},
 ]};
}

export async function createLinkedPage(space:string,csrf:string,target:CanvasTarget){
 // Reserve the tab during the click, before the asynchronous creation request.
 const tab=window.open('about:blank','_blank');
 if(!tab)throw Error('Allow pop-ups for OmniDocs to create a linked page.');
 tab.opener=null;
 tab.document.title='Opening Pages…';
 try{
  const {id}=await pageRequest<{id:string}>('/api/spaces/'+space+'/pages',csrf,{parent:null,content:linkedContent(space,target)});
  if(!tab.closed)tab.location.replace(new URL(pageUrl(space,id)+'/edit',location.href).href);
  return id;
 }catch(error){
  tab.close();
  throw error;
 }
}

export async function linkExistingPage(space:string,csrf:string,target:CanvasTarget,page:PageItem){
 const url='/api/spaces/'+space+'/pages/'+page.id;
 const {content,versions}=await pageRequest<PageData>(url);
 if(versions[0].version!==page.version)throw Error('This page changed. Reopen the list to see the latest version.');
 await pageRequest(url+'/save',csrf,{version:page.version,content:linkedContent(space,target,content)});
}
