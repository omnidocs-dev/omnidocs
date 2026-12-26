import {useEffect,useRef,useState} from 'react';
import {diffLines} from 'diff';
import type {Entry} from '../shared/engineering';
import {pageRequest} from './page-client';
import './catalog-history.css';

type Revision={revision:number;author:string;updated:number;pinned:boolean};
type Listing={owner:boolean;versions:Revision[]};
type Content=Pick<Entry,'name'|'fields'|'links'|'wire'>;
type Props={url:string;entry:Entry;csrf?:string|null;refresh:()=>Promise<void>};
function fields(value:Content){
 const result:Record<string,string>={'Record name':value.name,'Linked sources':value.links.join('\n')};
 for(const [key,text] of Object.entries(value.fields)){
  try{result['Field · '+key]=/^[\[{]/.test(text)?JSON.stringify(JSON.parse(text),null,2):text;}
  catch{result['Field · '+key]=text;}
 }
 if(value.wire)result.Wireframe=JSON.stringify(value.wire,null,2);
 return result;
}
function Comparison({pair}:{pair:Content[]}){
 const [a,b]=pair.map(fields);
 const keys=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k]);
 return <div className="revision-fields">
  {!keys.length&&<p>No content differences.</p>}
  {keys.map(key=>{
   const parts=diffLines(a[key]??'',b[key]??'',{maxEditLength:500,timeout:80});
   return <details key={key} open={keys.length<=5}><summary>{a[key]===undefined?'Added':b[key]===undefined?'Removed':'Updated'} · {key}</summary>
    {parts?<pre dir="auto">{parts.map((p,i)=>p.added?<ins key={i}>+ {p.value}</ins>:p.removed?<del key={i}>− {p.value}</del>:<span key={i}>{p.value}</span>)}</pre>:
     <><strong>Before</strong><pre dir="auto">{a[key]}</pre><strong>After</strong><pre dir="auto">{b[key]}</pre></>}
   </details>;
  })}
 </div>;
}
export function CatalogHistory(props:Props){
 const [open,show]=useState(false);
 if(props.entry.kind==='release')return null;
 return <><button type="button" onClick={()=>show(true)}>History</button>
  {open&&<Timeline key={props.url} {...props} close={()=>show(false)}/>}</>;
}
function Timeline({url,entry,csrf,refresh,close}:Props&{close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [data,set]=useState<Listing>(),[pair,compare]=useState<Content[]>(),[error,report]=useState(''),[busy,wait]=useState(false);
 const [from,left]=useState(0),[to,right]=useState(0);
 useEffect(()=>{
  dialog.current?.showModal();
  let active=true;
  pageRequest<Listing>(url).then(r=>{
   if(!active)return;
   set(r);left((r.versions[1]??r.versions[0]).revision);right(r.versions[0].revision);
  }).catch(e=>{if(active)report(e.message);});
  return ()=>{active=false;};
 },[url]);
 useEffect(()=>{
  if(!from||!to)return;
  let active=true;compare(undefined);report('');
  Promise.all([from,to].map(r=>pageRequest<Content>(url+'?revision='+r))).then(v=>{if(active)compare(v);}).catch(e=>{if(active)report(e.message);});
  return ()=>{active=false;};
 },[url,from,to]);
 async function mutate(v:Revision,restore=false){
  if(restore&&!confirm('Publish a copy of v'+v.revision+' as a new revision? This applies the retention limits for your plan.'))return;
  wait(true);report('');
  try{
   await pageRequest(url,csrf??undefined,restore?{action:'restore',revision:v.revision,head:entry.revision}:{action:'pin',revision:v.revision,pinned:!v.pinned});
   if(restore){await refresh();close();}
   else set(await pageRequest<Listing>(url));
  }catch(e){report((e as Error).message);}finally{wait(false);}
 }
 return <dialog ref={dialog} className="catalog-history" aria-label="Version history" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
  <header><div><small>Version history</small><h2 dir="auto">{entry.name}</h2></div><button type="button" disabled={busy} onClick={close}>Close</button></header>
  {error&&<p role="alert">{error}</p>}
  {data&&[from,to].map((n,i)=>{
   const selected=data.versions.find(v=>v.revision===n);
   return <div key={i} className="revision-picker">
    <label>{i?'To':'From'}<select disabled={busy} value={n} onChange={e=>(i?right:left)(Number(e.target.value))}>
     {data.versions.map(v=><option key={v.revision} value={v.revision}>{v.pinned?'★ ':''}v{v.revision} · {v.author} · {new Date(v.updated).toLocaleString()}</option>)}
    </select></label>
    {selected&&data.owner&&csrf&&<button type="button" disabled={busy} onClick={()=>void mutate(selected)}>{selected.pinned?'Unpin':'Pin'} v{n}</button>}
   </div>;
  })}
  {pair?<Comparison pair={pair}/>:!error&&<p>Loading revisions…</p>}
  {data&&pair&&csrf&&from!==entry.revision&&<button className="button primary" disabled={busy} type="button" onClick={()=>void mutate(data.versions.find(v=>v.revision===from)!,true)}>Restore v{from} as a new version{entry.kind==='review'?' (draft)':''}</button>}
 </dialog>;
}
