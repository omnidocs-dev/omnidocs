import {useEffect,useState} from 'react';
import {BookOpen,CaretRight,FileText,Plus} from '@phosphor-icons/react';
import {canWrite,pageBase,pageUrl,type PageItem,type PageTree} from '../shared/pages';
import {pageRequest} from './page-client';

export function Outline({pages,space,current,root,compact=false,disabled=false}:{compact?:boolean;disabled?:boolean;pages:PageItem[];space:string;current:string;root:boolean}){
 const [expanded,setExpanded]=useState(true);
 const [query,filter]=useState(''),[closed,collapse]=useState(new Set<string>());
 const byParent=new Map<string|null,PageItem[]>();
 for(const p of pages){
  if(!byParent.has(p.parent))byParent.set(p.parent,[]);
  byParent.get(p.parent)!.push(p);
 }
 useEffect(()=>{
  collapse(previous=>{
   const next=new Set(previous);
   let parent=pages.find(p=>p.id===current)?.parent;
   while(parent){next.delete(parent);parent=pages.find(p=>p.id===parent)?.parent;}
   return next;
  });
 },[pages,current]);
 function branch(items:PageItem[]):React.ReactNode{
  return <ul>{items.map(p=>{
   const children=byParent.get(p.id),expanded=!closed.has(p.id);
   return <li key={p.id}>
    <div className={p.id===current?'pg-current':''}>
     {children&&!query?<button aria-label={'Toggle '+p.title} aria-expanded={expanded} onClick={()=>{
      const next=new Set(closed);expanded?next.add(p.id):next.delete(p.id);collapse(next);
     }}><CaretRight size={14} style={{transform:expanded?'rotate(90deg)':''}}/></button>:<FileText size={17}/>}
     <a href={pageUrl(space,p.id)} title={p.title} aria-current={p.id===current?'page':undefined} dir="auto">{p.archived?'Archived · ':''}{p.title}</a>
     {canWrite(p.role)&&!p.archived&&<a aria-label={'Add under '+p.title} href={pageUrl(space,'new/'+p.id)}><Plus size={16}/></a>}
    </div>
    {!query&&expanded&&children&&branch(children)}
   </li>;
  })}</ul>;
 }
 const results=query?pages.filter(p=>p.title.toLowerCase().includes(query.toLowerCase())):byParent.get(null)??[];
 const base=pageBase(space);
 return <nav aria-label="Page tree" className={compact?'studio-pages':undefined}>
  <div className="pg-row">
   <a href={disabled?undefined:base} aria-disabled={disabled}><BookOpen size={18}/>Pages</a>
   {compact&&<button type="button" aria-label={expanded?'Collapse pages':'Expand pages'} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
    <span>{pages.length}</span><CaretRight size={14} style={{transform:expanded?'rotate(90deg)':''}}/>
   </button>}
   {!compact&&root&&<a href={pageUrl(space,'new')} title="New root page"><Plus size={20}/></a>}
  </div>
  {expanded&&<div inert={disabled} className={compact?'studio-pages-body':undefined}>
   {compact&&root&&<a className="studio-new-page" href={pageUrl(space,'new')}><Plus size={16}/>New page</a>}
   {(!compact||pages.length>0)&&<input type="search" aria-label="Find a page" placeholder="Find a page…" value={query} onChange={e=>filter(e.target.value)}/>}
   {results.length?branch(results):<small>{query?'No matching pages':'No pages yet'}</small>}
  </div>}
 </nav>;
}

export function StudioPages({space,revision,disabled}:{space:string;revision:number;disabled:boolean}){
 const [tree,setTree]=useState<PageTree>();
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  let active=true;
  const refresh=()=>pageRequest<PageTree>('/api/spaces/'+space+'/pages').then(data=>{
   if(active){setTree(data);setFailed(false);}
  }).catch(()=>{if(active){setTree(undefined);setFailed(true);}});
  void refresh();
  window.addEventListener('focus',refresh);
  return ()=>{active=false;window.removeEventListener('focus',refresh);};
 },[space,revision]);
 if(!tree)return <nav className="studio-pages" aria-label="Pages">
  <div className="pg-row"><a href={disabled?undefined:pageBase(space)}><BookOpen size={18}/>Pages</a></div>
  <small role="status">{failed?'Could not load the page tree.':'Loading pages…'}</small>
 </nav>;
 return <Outline compact disabled={disabled} space={space} pages={tree.pages.filter(p=>!p.archived)} current="" root={canWrite(tree.rootRole)}/>;
}
