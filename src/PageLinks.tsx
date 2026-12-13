import {useEffect,useState} from 'react';
import {BookOpen,Plus} from '@phosphor-icons/react';
import {pageUrl,modelUrl,canWrite,type PageTree} from '../shared/pages';
import {pageRequest} from './page-client';

export function PageLinks({space,entity,view}:{space:string;entity?:string;view:string}){
 const [tree,setTree]=useState<PageTree>(),[failed,setFailed]=useState(false);
 const [scope,setScope]=useState<'entity'|'view'>(entity?'entity':'view');
 const [copied,setCopied]=useState('');
 useEffect(()=>{setScope(entity?'entity':'view');setCopied('');},[entity,view]);
 useEffect(()=>{
  let active=true;
  const refresh=()=>pageRequest<PageTree>('/api/spaces/'+space+'/pages').then(data=>{
   if(active){setTree(data);setFailed(false);}
  }).catch(()=>{if(active){setTree(undefined);setFailed(true);}});
  void refresh();window.addEventListener('focus',refresh);
  return ()=>{active=false;window.removeEventListener('focus',refresh);};
 },[space]);
 const kind=entity?scope:'view';
 const target=modelUrl(space,kind,kind==='entity'?entity!:view);
 const related=tree?.pages.filter(page=>!page.archived&&page.refs.includes(target));
 const available=tree?.pages.filter(page=>!page.archived&&canWrite(page.role)&&!page.refs.includes(target));
 function connect(id='new'){
  location.hash=pageUrl(space,id+'/'+(id==='new'?'root':'connect')+'/'+target.split('/').slice(3).join('/'));
 }
 return <div className="related-views">
  <h3 className="detail-section-title">Linked pages</h3>
  {entity&&<select aria-label="Link destination" value={scope} onChange={e=>{setScope(e.target.value as typeof scope);setCopied('');}}>
   <option value="entity">This element</option><option value="view">This view</option>
  </select>}
  {failed&&<p>Could not load pages.</p>}
  {related?.map(p=><button key={p.id} onClick={()=>location.hash=pageUrl(space,p.id)}><BookOpen size={16}/>{p.title}</button>)}
  {tree&&canWrite(tree.rootRole)&&<button onClick={()=>connect()}><Plus size={16}/>New linked page</button>}
  {!!available?.length&&<select aria-label="Link existing page" value="" onChange={e=>connect(e.target.value)}>
   <option disabled value="">Link an existing page…</option>
   {available.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
  </select>}
  <button onClick={async()=>{
   const address=location.origin+location.pathname+target;
   try{await navigator.clipboard.writeText(address);setCopied('Copied');}catch{setCopied(address);}
  }}>{copied||'Copy '+kind+' link'}</button>
 </div>;
}
