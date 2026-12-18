import type {ApiOperation,ReferenceEntry} from '../shared/reference';
import {Fragment,useEffect,useState} from 'react';
import type {CanvasTarget,PageAction} from './canvas-pages';
import {BookOpen,Plus,MagnifyingGlass} from '@phosphor-icons/react';
import {operationUrl,pageUrl,modelUrl,canWrite,type PageTree,type PageItem} from '../shared/pages';
import {pageRequest} from './page-client';

export function PageLinks({space,entity,relation,view,onPage}:{space:string;entity?:string;relation?:string;view:string;onPage:(kind:CanvasTarget['kind'],action:PageAction)=>void}){
 const [library,setLibrary]=useState<ReferenceEntry[]>([]);
 const [tree,setTree]=useState<PageTree>(),[failed,setFailed]=useState(false);
 const [scope,setScope]=useState<'entity'|'view'>(entity?'entity':'view');
 const [copied,setCopied]=useState('');
 useEffect(()=>{setScope(entity?'entity':'view');setCopied('');},[entity,relation,view]);
 useEffect(()=>{
  let active=true;
  const refresh=()=>Promise.all([pageRequest<PageTree>('/api/spaces/'+space+'/pages'),
   pageRequest<ReferenceEntry[]>('/api/spaces/'+space+'/library').catch(()=>[])
  ]).then(([data,entries])=>{
   if(active)setLibrary(entries);
   if(active){setTree(data);setFailed(false);}
  }).catch(()=>{if(active){setTree(undefined);setFailed(true);}});
  void refresh();window.addEventListener('focus',refresh);
  return ()=>{active=false;window.removeEventListener('focus',refresh);};
 },[space]);
 const kind=relation?'relation':entity?scope:'view';
 const target=modelUrl(space,kind,relation??(kind==='entity'?entity!:view));
 const related=tree?.pages.filter(page=>!page.archived&&page.refs.includes(target));
 const apis=new Map(library.filter(e=>e.category==='API reference').map(e=>[e.id,e]));
 const available=tree?.pages.filter(page=>!page.archived&&canWrite(page.role)&&!page.refs.includes(target));
 return <div className="related-views">
  <h3 className="detail-section-title">Linked pages</h3>
  {entity&&<select aria-label="Link destination" value={scope} onChange={e=>{setScope(e.target.value as typeof scope);setCopied('');}}>
   <option value="entity">This element</option><option value="view">This view</option>
  </select>}
  {failed&&<p>Could not load pages.</p>}
  {related?.filter(p=>!apis.has(p.id)).map(p=><button key={p.id} onClick={()=>location.hash=pageUrl(space,p.id)}><BookOpen size={16}/>{p.title}</button>)}
  {tree&&canWrite(tree.rootRole)&&<button onClick={()=>onPage(kind,'create')}><Plus size={16}/>New linked page</button>}
  {!!available?.length&&<button onClick={()=>onPage(kind,'link')}>Link existing page…</button>}
  <h3 className="detail-section-title">API references</h3>
  {related?.filter(p=>apis.has(p.id)).map(p=><Fragment key={p.id}>
   <button onClick={()=>location.hash=pageUrl(space,p.id)}><BookOpen size={16}/>{p.title}</button>
   {apis.get(p.id)?.operations?.filter(op=>op.refs.includes(target)).map(op=>
    <button key={op.index+':'+op.row} onClick={()=>location.hash=operationUrl(space,p.id,op.heading,op.index,op.row)}>{op.heading}</button>)}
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
