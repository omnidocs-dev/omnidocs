import type {ApiOperation,ReferenceEntry} from '../shared/reference';
import {createContext,Fragment,useContext,useEffect,useId,useRef,useState} from 'react';
import type {CanvasTarget,PageAction} from './canvas-pages';
import {ArrowSquareOut,BookOpen,PlugsConnected,Plus,MagnifyingGlass} from '@phosphor-icons/react';
import {modelUrl,canWrite,type PageTree,type PageItem} from '../shared/pages';
import {pageRequest} from './page-client';

import {indexCanvasLinks,type LinkedDocument} from './canvas-link-index';

type Index=ReturnType<typeof indexCanvasLinks>;
type Snapshot={space:string;tree?:PageTree;index:Index;failed:boolean};
export const CanvasLinks=createContext<Index|undefined>(undefined);

export function usePageLinks(space:string|undefined,revision:number){
 const [snapshot,setSnapshot]=useState<Snapshot>();
 useEffect(()=>{
  if(!space){setSnapshot(undefined);return;}
  let request=0;
  const refresh=async()=>{
   const current=++request;
   try{
    const [tree,entries]=await Promise.all([pageRequest<PageTree>('/api/spaces/'+space+'/pages'),
     pageRequest<ReferenceEntry[]>('/api/spaces/'+space+'/library').catch(()=>[])]);
    if(request===current)setSnapshot({space,tree,index:indexCanvasLinks(space,tree.pages,entries),failed:false});
   }catch{
    if(request===current)setSnapshot({space,index:indexCanvasLinks(space,[],[]),failed:true});
   }
  };
  void refresh();window.addEventListener('focus',refresh);
  return ()=>{request++;window.removeEventListener('focus',refresh);};
 },[space,revision]);
 return snapshot?.space===space?snapshot:undefined;
}

export function PageLinks({data,space,entity,relation,view,onPage}:{data:ReturnType<typeof usePageLinks>;space:string;entity?:string;relation?:string;view:string;onPage:(kind:CanvasTarget['kind'],action:PageAction)=>void}){
 const {tree,index,failed}=data??{};
 const apis=index?.apis??new Map<string,ReferenceEntry>();
 const [scope,setScope]=useState<'entity'|'view'>(entity?'entity':'view');
 const [copied,setCopied]=useState('');
 useEffect(()=>{setScope(entity?'entity':'view');setCopied('');},[entity,relation,view]);
 const kind=relation?'relation':entity?scope:'view';
 const target=modelUrl(space,kind,relation??(kind==='entity'?entity!:view));
 const related=index?.byTarget.get(target);
 const available=tree?.pages.filter(page=>!page.archived&&canWrite(page.role)&&!page.refs.includes(target));
 return <div className="related-views">
  <h3 className="detail-section-title">Linked pages</h3>
  {entity&&<select aria-label="Link destination" value={scope} onChange={e=>{setScope(e.target.value as typeof scope);setCopied('');}}>
   <option value="entity">This element</option><option value="view">This view</option>
  </select>}
  {failed&&<p>Could not load pages.</p>}
  {related?.filter(p=>!p.api).map(p=><button key={p.id} onClick={()=>location.hash=p.href}><BookOpen size={16}/>{p.title}</button>)}
  {tree&&canWrite(tree.rootRole)&&<button onClick={()=>onPage(kind,'create')}><Plus size={16}/>New linked page</button>}
  {!!available?.length&&<button onClick={()=>onPage(kind,'link')}>Link existing page…</button>}
  <h3 className="detail-section-title">API references</h3>
  {related?.filter(p=>p.api).map(p=><Fragment key={p.id}>
   <button onClick={()=>location.hash=p.href}><BookOpen size={16}/>{p.title}</button>
   {p.operations.map(op=>
    <button key={op.href} onClick={()=>location.hash=op.href}>{op.title}</button>)}
  </Fragment>)}
  {tree&&canWrite(tree.rootRole)&&<button onClick={()=>onPage(kind,'createApi')}><Plus size={16}/>New API reference</button>}
  {tree?.pages.some(p=>!p.archived&&canWrite(p.role)&&apis.has(p.id))&&<button onClick={()=>onPage(kind,'api')}>Link API reference…</button>}
  <button onClick={async()=>{
   const address=location.origin+location.pathname+target;
   try{await navigator.clipboard.writeText(address);setCopied('Copied');}catch{setCopied(address);}
  }}>{copied||'Copy '+kind+' link'}</button>
 </div>;
}

export function PagePicker({space,target,onLink,busy,error,api}:{space:string;api:boolean;target:CanvasTarget;onLink:(page:PageItem,operation?:ApiOperation)=>void;busy:boolean;error:string}){
 const [entries,setEntries]=useState<ReferenceEntry[]>([]);
 const [query,search]=useState(''),[pages,setPages]=useState<PageItem[]>(),[failed,fail]=useState('');
 useEffect(()=>{
  let active=true;
  Promise.all([pageRequest<PageTree>('/api/spaces/'+space+'/pages'),
   api?pageRequest<ReferenceEntry[]>('/api/spaces/'+space+'/library'):Promise.resolve([])
  ]).then(([data,library])=>{
   if(active)setEntries(library.filter(e=>e.category==='API reference'));
   if(active)setPages(data.pages.filter(p=>!p.archived&&canWrite(p.role)));
  }).catch(e=>{if(active)fail(e.message);});
  return ()=>{active=false;};
 },[space,api]);
 const href=modelUrl(space,target.kind,target.id);
 const term=query.trim().toLowerCase();
 const matches=pages?.flatMap(page=>{
  const entry=entries.find(e=>e.id===page.id);
  if(api&&!entry)return [];
  const operations:(ApiOperation|undefined)[]=[undefined,...entry?.operations??[]];
  return operations.filter(op=>(page.title+' '+(op?.heading??'')).toLowerCase().includes(term)).map(op=>({page,op,stale:!!entry&&entry.version!==page.version}));
 });
 return <>
  <p className="modal-description">Add a link to <strong dir="auto">{target.label}</strong> {api?'on a published API page or under a specific operation.':'on the published page.'}</p>
  <label className="modal-search"><MagnifyingGlass size={18}/><input type="search" dir="auto" aria-label="Find a page" placeholder="Find a page or operation…" value={query} onChange={e=>search(e.target.value)}/></label>
  {(error||failed)&&<p role="alert" className="modal-description">{error||failed}</p>}
  <div className="search-results" aria-busy={busy}>
   {!failed&&!pages&&<p className="modal-description">Loading pages…</p>}
   {matches?.length===0&&<p className="modal-description">{query?'No matching pages.':api?'Create or import an API reference in Pages first.':'No editable pages available.'}</p>}
   {matches?.map(({page:p,op,stale})=>{
    const linked=(op?.refs??p.refs).includes(href);
    const parent=pages?.find(item=>item.id===p.parent);
    return <button key={p.id+":"+(op?.index??"page")+":"+op?.row} disabled={busy||linked||stale} onClick={()=>onLink(p,op)}>
     <BookOpen size={19}/><span><strong dir="auto">{p.title}</strong><small>{op?.heading??parent?.title??'Pages'} · v{p.version}</small></span>
     {stale?'Refresh list':linked?'Already linked':op?'Link operation':'Link page'}
    </button>;
   })}
  </div>
 </>;
}

export function EntityLinks({id}:{id:string}){
 const documents=useContext(CanvasLinks)?.entity(id);
 if(!documents?.length)return null;
 return <DocumentBadge documents={documents}/>;
}

function DocumentBadge({documents}:{documents:LinkedDocument[]}){
 const popover=useId();
 const trigger=useRef<HTMLButtonElement>(null);
 const apiCount=documents.filter(p=>p.api).length;
 const count=documents.length-apiCount;
 const pages=count===1?'1 page':count+' pages';
 const apis=apiCount===1?'1 API':apiCount+' APIs';
 const label=[count&&pages,apiCount&&apis].filter(Boolean).join(', ');
 const preview=documents.map(p=>p.title).join('\n');
 function position(panel:HTMLDivElement){
  if(!trigger.current||!panel.matches(':popover-open'))return;
  const rect=trigger.current.getBoundingClientRect();
  panel.style.left=Math.max(8,Math.min(rect.left,innerWidth-panel.offsetWidth-8))+'px';
  const y=rect.bottom+6+panel.offsetHeight<=innerHeight-8?rect.bottom+6:rect.top-panel.offsetHeight-6;
  panel.style.top=Math.max(8,y)+'px';
  panel.querySelector('a')?.focus({preventScroll:true});
 }
 return <span className="entity-links nodrag nopan nowheel"
  onDoubleClick={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
  <button type="button" className="entity-link-count" title={preview} aria-label={'Linked documents: '+label}
   ref={trigger} popoverTarget={popover}>
   {count>0&&<b><BookOpen weight="bold" size={15}/>{pages}</b>}
   {apiCount>0&&<b><PlugsConnected weight="bold" size={15}/>{apis}</b>}
  </button>
  <div popover="auto" id={popover} onToggle={e=>position(e.currentTarget)} className="entity-documents nodrag nopan nowheel"
   onContextMenu={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
   <strong>Linked documents</strong>
   {documents.map(p=>{
    const Icon=p.api?PlugsConnected:BookOpen;
    return <Fragment key={p.id}>
     <a href={p.href} target="_blank" rel="noopener" title="Open in a new tab"><Icon size={17}/><bdi>{p.title}</bdi><ArrowSquareOut size={15}/></a>
     {p.operations.map(op=><a key={op.href} className="entity-operation" href={op.href} target="_blank" rel="noopener">
      <bdi>{op.title}</bdi><ArrowSquareOut size={15}/>
     </a>)}
    </Fragment>;
   })}
  </div>
 </span>;
}
