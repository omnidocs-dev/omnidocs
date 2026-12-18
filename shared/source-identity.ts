import {pageUrl} from './pages.ts';
import type {ApiOperation} from './reference.ts';
import type {JSONContent} from '@tiptap/core';

// A position is a navigation hint only. The page scopes each HTTP contract.
export const operationKey=(space:string,page:string,heading:string)=>
 pageUrl(space,page)+'/operation/'+encodeURIComponent(heading);

export function operationSource(url:string){
 const match=/^(#\/space\/[^/]+\/pages\/[^/]+)\/operation\/([^/]+)(?:\/\d+(?:\/\d+)?)?$/.exec(url);
 if(match)return {page:match[1],key:match[1]+'/operation/'+match[2]};
}
export const sourceKey=(url:string)=>operationSource(url)?.key??url;

export function uniqueOperations(ops:ApiOperation[]){
 const seen=new Set<string>(),duplicates=new Set<string>();
 for(const op of ops){
  if(seen.has(op.heading))duplicates.add(op.heading);
  seen.add(op.heading);
 }
 return ops.filter(op=>!duplicates.has(op.heading));
}

// Freeze only the referenced contract. Other operations and introductory
// paragraphs have independent histories.
export function operationContent(doc:JSONContent,op:ApiOperation,ops:ApiOperation[]){
 const blocks=doc.content??[];
 if(op.row!==undefined)return blocks[op.index].content![op.row];
 const level=blocks[op.index].attrs?.level;
 const starts=new Set(ops.map(o=>o.index));
 let end=op.index+1;
 while(end<blocks.length){
  const block=blocks[end];
  if(starts.has(end)||block.type==='heading'&&block.attrs?.level<=level)break;
  end++;
 }
 return blocks.slice(op.index,end);
}
