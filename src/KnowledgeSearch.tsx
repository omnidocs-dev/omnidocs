import {useEffect,useRef,useState} from 'react';
import {MagnifyingGlass,X} from '@phosphor-icons/react';
import type {KnowledgeItem} from '../shared/knowledge';
import {pageRequest} from './page-client';

type Result=KnowledgeItem&{space:string};
type Scope={id:string;name:string};
export function KnowledgeSearch({space,trigger=true,close}:{space?:Scope;trigger?:boolean;close?:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const [open,show]=useState(!trigger),[query,type]=useState(''),[results,setResults]=useState<Result[]>([]);
 const [busy,loading]=useState(false),[error,report]=useState('');
 useEffect(()=>{
  if(!open)return;
  ref.current?.showModal();
  ref.current?.querySelector('input')?.focus();
 },[open]);
 useEffect(()=>{
  if(!trigger)return;
  const key=(e:KeyboardEvent)=>{
   if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')){
    e.preventDefault();show(true);
   }
  };
  window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);
 },[trigger]);
 const term=query.trim();
 useEffect(()=>{
  setResults([]);report('');loading(false);
  if(!open||term.length<2)return;
  let active=true;
  const controller=new AbortController();
  loading(true);
  async function search(){
   try{
    const scopes=space?[space]:(await pageRequest<{resources:(Scope&{kind:string;role:string|null})[]}>('/api/tree')).resources.filter(r=>r.kind==='space'&&r.role);
    let next=0;
    async function worker(){
     while(active&&next<scopes.length){
      const item=scopes[next++];
      try{
       const response=await fetch('/api/spaces/'+item.id+'/search?q='+encodeURIComponent(term),{signal:controller.signal});
       if(!response.ok)throw Error();
       const hits:KnowledgeItem[]=await response.json();
       if(active)setResults(all=>[...all,...hits.map(h=>({...h,space:item.name}))]);
      }catch{if(active)report('Some workspaces could not be searched.');}
     }
    }
    await Promise.all([worker(),worker(),worker()]);
   }catch{if(active)report('Search unavailable.');}
   finally{if(active)loading(false);}
  }
  const timer=setTimeout(()=>void search(),300);
  return ()=>{active=false;clearTimeout(timer);controller.abort();};
 },[term,open,space?.id]);
 return <>
  {trigger&&<button title="Search pages and architecture (Ctrl / ⌘ K)" aria-label="Search knowledge" className="button secondary" onClick={()=>show(true)}><MagnifyingGlass size={18}/> Search</button>}
  <dialog ref={ref} className="pg-inbox knowledge-search" aria-label="Search knowledge" onClose={()=>{show(false);close?.();}}>
   <div><h2>{space?.name??'All workspaces'}</h2><button aria-label="Close search" onClick={()=>ref.current?.close()}><X/></button></div>
   <input type="search" value={query} onChange={e=>type(e.target.value)} placeholder="Search pages, views, code and connections…" maxLength={120}/>
   <p role="status">{term.length<2?'Enter at least two characters.':busy?'Searching…':results.length+' matches'}</p>
   {error&&<p role="alert">{error}</p>}
   {open&&space&&!busy&&results.length>0&&<Assistant key={space.id+term} space={space.id} term={term} close={()=>ref.current?.close()}/>}
   {results.map(r=><a key={r.url} href={r.url} onClick={()=>ref.current?.close()}>
    <small>{r.space} · {r.kind}</small><strong dir="auto">{r.name}</strong><span dir="auto">{r.detail}</span>
   </a>)}
  </dialog>
 </>;
}

function Assistant({space,term,close}:{space:string;term:string;close:()=>void}){
 const url='/api/spaces/'+space+'/assistant';
 const [depth,setDepth]=useState(1);
 const [provider,configure]=useState<{host?:string;model?:string}>();
 const [question,type]=useState(''),[busy,wait]=useState(false),[error,report]=useState('');
 const [result,display]=useState<{answer:string;sources:KnowledgeItem[]}>();
 useEffect(()=>{pageRequest<{host?:string;model?:string}>(url).then(configure).catch(()=>report('Assistant unavailable.'));},[url]);
 async function ask(){
  wait(true);report('');display(undefined);
  try{
   const {csrf}=await pageRequest<{csrf:string}>('/api/auth/me');
   display(await pageRequest<{answer:string;sources:KnowledgeItem[]}>(url,csrf,{question,query:term,depth}));
  }catch(e){report((e as Error).message);}
  finally{wait(false);}
 }
 return <details className="pg-assistant">
  <summary>Ask about these results</summary>
  {provider?.model?<><p>Send your question and up to six matching or connected titles and excerpts to {provider.model} at {provider.host}. Restricted pages are excluded. Do not send secrets. Verify answers against the sources.</p>
   <label>Evidence scope <select value={depth} onChange={e=>setDepth(Number(e.target.value))}><option value={1}>Direct connections</option><option value={2}>Up to two links away</option><option value={3}>Up to three links away</option></select></label>
   <div>{['Identify architectural risks and suggest concrete fixes.','Which callers would a breaking change affect?','What evidence is missing for a release?'].map(q=><button type="button" key={q} onClick={()=>{type(q);setDepth(3);}}>{q}</button>)}</div>
   <textarea aria-label="Question"   rows={2} placeholder="What does this service do?" value={question} maxLength={800} onChange={event=>type(event.target.value)}/>
   <button disabled={busy||question.trim().length<2} onClick={ask}>{busy?'Waiting for model…':'Send question'}</button>
  </>:provider?<p>Ask your administrator to configure a model to enable answers. Search remains local.</p>:null}
  {error&&<p role="alert">{error}</p>}
  {result&&<><p dir="auto" style={{whiteSpace:'pre-wrap'}}>{result.answer}</p>
   {result.sources.map((s,i)=><a href={s.url} key={s.url} onClick={close}>[{i+1}] {s.name}<small dir="auto">{s.detail}</small></a>)}</>}
 </details>;
}
