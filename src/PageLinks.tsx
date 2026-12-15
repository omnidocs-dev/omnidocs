import {useEffect,useState} from 'react';
import type {CanvasTarget,PageAction} from './canvas-pages';
import {BookOpen,Plus,MagnifyingGlass} from '@phosphor-icons/react';
import {pageUrl,modelUrl,canWrite,type PageTree,type PageItem} from '../shared/pages';
import {pageRequest} from './page-client';

export function PageLinks({space,entity,relation,view,onPage}:{space:string;entity?:string;relation?:string;view:string;onPage:(kind:CanvasTarget['kind'],action:PageAction)=>void}){
 const [tree,setTree]=useState<PageTree>(),[failed,setFailed]=useState(false);
 const [scope,setScope]=useState<'entity'|'view'>(entity?'entity':'view');
 const [copied,setCopied]=useState('');
 useEffect(()=>{setScope(entity?'entity':'view');setCopied('');},[entity,relation,view]);
 useEffect(()=>{
  let active=true;
  const refresh=()=>pageRequest<PageTree>('/api/spaces/'+space+'/pages').then(data=>{
   if(active){setTree(data);setFailed(false);}
  }).catch(()=>{if(active){setTree(undefined);setFailed(true);}});
  void refresh();window.addEventListener('focus',refresh);
  return ()=>{active=false;window.removeEventListener('focus',refresh);};
 },[space]);
 const kind=relation?'relation':entity?scope:'view';
 const target=modelUrl(space,kind,relation??(kind==='entity'?entity!:view));
 const related=tree?.pages.filter(page=>!page.archived&&page.refs.includes(target));
 const available=tree?.pages.filter(page=>!page.archived&&canWrite(page.role)&&!page.refs.includes(target));
 return <div className="related-views">
  <h3 className="detail-section-title">Linked pages</h3>
  {entity&&<select aria-label="Link destination" value={scope} onChange={e=>{setScope(e.target.value as typeof scope);setCopied('');}}>
   <option value="entity">This element</option><option value="view">This view</option>
  </select>}
  {failed&&<p>Could not load pages.</p>}
  {related?.map(p=><button key={p.id} onClick={()=>location.hash=pageUrl(space,p.id)}><BookOpen size={16}/>{p.title}</button>)}
  {tree&&canWrite(tree.rootRole)&&<button onClick={()=>onPage(kind,'create')}><Plus size={16}/>New linked page</button>}
  {!!available?.length&&<button onClick={()=>onPage(kind,'link')}>Link existing page…</button>}
  <button onClick={async()=>{
   const address=location.origin+location.pathname+target;
   try{await navigator.clipboard.writeText(address);setCopied('Copied');}catch{setCopied(address);}
  }}>{copied||'Copy '+kind+' link'}</button>
 </div>;
}

export function PagePicker({space,target,onLink,busy,error}:{space:string;target:CanvasTarget;onLink:(page:PageItem)=>void;busy:boolean;error:string}){
 const [query,search]=useState(''),[pages,setPages]=useState<PageItem[]>(),[failed,fail]=useState('');
 useEffect(()=>{
  let active=true;
  pageRequest<PageTree>('/api/spaces/'+space+'/pages').then(data=>{
   if(active)setPages(data.pages.filter(p=>!p.archived&&canWrite(p.role)));
  }).catch(e=>{if(active)fail(e.message);});
  return ()=>{active=false;};
 },[space]);
 const href=modelUrl(space,target.kind,target.id);
 const matches=pages?.filter(p=>p.title.toLowerCase().includes(query.trim().toLowerCase()));
 return <>
  <p className="modal-description">Add a link to <strong dir="auto">{target.label}</strong> at the end of the published page.</p>
  <label className="modal-search"><MagnifyingGlass size={18}/><input type="search" dir="auto" aria-label="Find a page" placeholder="Find a page…" value={query} onChange={e=>search(e.target.value)}/></label>
  {(error||failed)&&<p role="alert" className="modal-description">{error||failed}</p>}
  <div className="search-results" aria-busy={busy}>
   {!failed&&!pages&&<p className="modal-description">Loading pages…</p>}
   {matches?.length===0&&<p className="modal-description">{query?'No matching pages.':'No editable pages available.'}</p>}
   {matches?.map(p=>{
    const linked=p.refs.includes(href);
    const parent=pages?.find(item=>item.id===p.parent);
    return <button key={p.id} disabled={busy||linked} onClick={()=>onLink(p)}>
     <BookOpen size={19}/><span><strong dir="auto">{p.title}</strong><small>{parent?.title??'Pages'} · v{p.version}</small></span>
     {linked?'Already linked':'Link page'}
    </button>;
   })}
  </div>
 </>;
}
