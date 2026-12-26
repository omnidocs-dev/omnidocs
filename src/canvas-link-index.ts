import {modelUrl,operationUrl,pageUrl,type PageItem} from '../shared/pages';
import type {ReferenceEntry} from '../shared/reference';

export type LinkedDocument={id:string;title:string;href:string;api:boolean;operations:{title:string;href:string}[]};

export function indexCanvasLinks(space:string,pages:PageItem[],library:ReferenceEntry[]){
 const apis=new Map(library.filter(e=>e.category==='API reference').map(e=>[e.id,e]));
 const byTarget=new Map<string,LinkedDocument[]>();
 for(const page of pages){
  if(page.archived||page.role==='none')continue;
  const entry=apis.get(page.id);
  const operations=new Map<string,LinkedDocument['operations']>();
  if(entry&&(!entry.version||entry.version===page.version)){
   for(const op of entry.operations??[])for(const target of new Set(op.refs)){
    const list=operations.get(target)??[];
    list.push({title:op.heading,href:operationUrl(space,page.id,op.heading,op.index,op.row)});
    operations.set(target,list);
   }
  }
  for(const target of new Set(page.refs)){
   const list=byTarget.get(target)??[];
   list.push({id:page.id,title:page.title,href:pageUrl(space,page.id),api:!!entry,operations:operations.get(target)??[]});
   byTarget.set(target,list);
  }
 }
 return {apis,byTarget,entity:(id:string)=>byTarget.get(modelUrl(space,'entity',id))};
}
