import {createContext,useContext,useLayoutEffect,useRef,useState,type ComponentProps,type ReactNode} from 'react';
import {CaretRight,FileText,FolderSimple} from '@phosphor-icons/react';
import type {WireFolder} from '../shared/wireframe';
import {WirePages} from './WirePages';
import './wire-sidebar.css';

export type WireOutline={folders:WireFolder[];pages:{id:string;text:string;folder?:string}[]};
type Live=ComponentProps<typeof WirePages>&{id:string;name:string};
const Active=createContext<Live|undefined>(undefined);
const Publish=createContext<(live?:Live)=>void>(()=>{});
export function WireSidebarProvider({children}:{children:ReactNode}){
 const [active,set]=useState<Live>();
 return <Publish.Provider value={set}><Active.Provider value={active}>{children}</Active.Provider></Publish.Provider>;
}
export function useWireSidebar(live:Live){
 const publish=useContext(Publish),latest=useRef(live);
 useLayoutEffect(()=>{latest.current=live;});
 const {id,name,wire,current,editable}=live;
 useLayoutEffect(()=>{
  publish({id,name,wire,current,editable,commit:w=>latest.current.commit(w),
   focus:b=>latest.current.focus(b),create:(preset,folder)=>latest.current.create(preset,folder)});
  return ()=>publish(undefined);
 },[publish,id,name,wire,current,editable]);
}

type Row={id:string;name:string;outline?:WireOutline};
export function WireSidebar({rows,selected,locked,base}:{rows:Row[];selected?:string;locked?:boolean;base:string}){
 const active=useContext(Active);
 const documents=active&&!rows.some(r=>r.id===active.id)?[...rows,active]:rows;
 return <>{documents.map(row=><Document key={row.id} row={row} url={base+'/'+row.id} locked={locked}
   live={active?.id===row.id?active:undefined} current={active?active.id===row.id:selected===row.id}/>)}</>;
}
function Document({row,url,live,current,locked}:{row:Row;url:string;live?:Live;current:boolean;locked?:boolean}){
 const [open,expand]=useState(current);
 useLayoutEffect(()=>{if(current)expand(true);},[current]);
 function branch(parent?:string):ReactNode{
  const outline=row.outline;
  if(!outline)return null;
  return <>
   {outline.folders.filter(f=>f.parent===parent).map(f=><details key={f.id}>
    <summary><FolderSimple/><bdi>{f.name}</bdi></summary>
    <div className="wire-indent">{branch(f.id)}</div>
   </details>)}
   {outline.pages.filter(p=>p.folder===parent).map(p=><button key={p.id} disabled={locked}
    title={p.text} onClick={()=>location.hash=url+'/page/'+encodeURIComponent(p.id)}><FileText/><bdi>{p.text}</bdi></button>)}
  </>;
 }
 const name=live?.name||row.name||'Untitled wireframe';
 return <div className="wire-document">
  <div className={'wire-heading'+(current?' active':'')}>
   <button aria-label={'Toggle wireframe '+name} aria-expanded={open} onClick={()=>expand(!open)}><CaretRight size={13}/></button>
   <button disabled={locked} aria-current={current?'page':undefined} title={name} onClick={()=>{expand(true);if(!live)location.hash=url;}}><bdi>{name}</bdi></button>
  </div>
  {open&&(live?<div className="wf-panel wire-sidebar"><WirePages {...live}/></div>:
   <div className="wire-indent">{branch()}</div>)}
 </div>;
}
