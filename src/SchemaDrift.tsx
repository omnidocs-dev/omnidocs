import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {X,GitDiff} from '@phosphor-icons/react';
import {compare,designShape,inspect,labels,type Decision,type Shape} from '../shared/database/drift';
import type {Entry} from '../shared/engineering';
import {pageRequest} from './page-client';
import {ImportDialog} from './DatabaseImport';
import {RepoPreview} from './RepoPreview';
import {checkGit,localTable,scanTables,type Review,type Scan} from './schema-check';
import './schema-drift.css';

type Props={space:string;entries:Entry[];csrf:string|null;editable:boolean;refresh:()=>Promise<Entry[]>};
export function useDrift({space,entries,csrf,editable,refresh}:Props){
 const [active,toggle]=useState(false),[scan,set]=useState<Scan>(),[filter,select]=useState('All');
 const [selected,open]=useState(''),[picking,pick]=useState(false),[busy,wait]=useState(false);
 const [problem,report]=useState('');
 const current=entries.find(e=>e.id===selected);
 const reports=new Map<string,Review>();
 const counts=new Map<string,number>();
 const visible=new Set<string>();
 if(active)for(const e of entries){
  const r=scan?.reports.get(e.id)??localTable(e)??inspect(e,e.tracking,scan?undefined:e.tracking?.review);
  reports.set(e.id,r);
  const breaking=r.rows.some(row=>row.status!=='sync'&&row.status!=='untracked'&&row.risk==='Breaking');
  for(const key of ['All',labels[r.status],...breaking?['Breaking']:[]]){
   counts.set(key,(counts.get(key)??0)+1);
   if(filter===key)visible.add(e.id);
  }
 }
 async function check(){
  wait(true);report('');select('All');
  try{
   const token=csrf||(await pageRequest<{csrf:string}>('/api/auth/me')).csrf;
   set(await checkGit(space,token,entries));
  }catch(e){set({reports:new Map(),messages:[],extra:[],added:[]});report((e as Error).message);}
  finally{wait(false);}
 }
 const controls=<>
  <button aria-pressed={active} onClick={()=>{toggle(!active);select('All');}}><GitDiff size={17}/>Drift mode</button>
  {active&&<>
   <button disabled={busy} onClick={()=>void check()}>{busy?'Checking…':'Check synced Git'}</button>
   {csrf&&<button disabled={busy} onClick={()=>pick(true)}>Compare source</button>}
  </>}
 </>;
 const bar=active?<div className="drift-bar">
  <div>{['All',...Object.values(labels),'Breaking'].filter(key=>counts.has(key)||filter===key).map(key=>
   <button key={key} aria-pressed={filter===key} onClick={()=>select(key)}>{key} <b>{counts.get(key)??0}</b></button>)}</div>
  <small>{problem||(scan?scan.messages.slice(0,3).join(' · ')||'Selected declarations':'Saved or recovered imports · Check synced Git for newer code')} · Select a table to review</small>
  {!!scan?.added.length&&<details open><summary>Code ahead · {scan.added.length} new tables since import</summary>{scan.added.join(', ')} · Use Import tables to review.</details>}
  {!!scan?.extra.length&&<details><summary>{scan.extra.length} additional declarations · untracked</summary>{scan.extra.join(', ')} · Use Import tables to add these.</details>}
  {picking&&csrf&&createPortal(<ImportDialog space={space} existing={entries} csrf={csrf} saved={()=>{}} close={()=>pick(false)} initialDatabase={entries[0]?.fields.Database}
   compare={(analysis,source,db)=>{set(scanTables(entries,analysis,source,db));select('All');report('');}}/>,document.body)}
  {current&&createPortal(<ReviewDialog key={current.id+current.revision} entry={current} review={reports.get(current.id)!}
   space={space} csrf={editable?csrf:null} close={()=>open('')} refresh={async()=>{
    const updated=(await refresh()).find(e=>e.id===current.id);
    open('');select('All');
    set(old=>{
     if(!old||!updated)return undefined;
     const reports=new Map(old.reports),prior=reports.get(updated.id);
     reports.set(updated.id,{...inspect(updated,updated.tracking,prior?.check),table:prior?.table});
     return {...old,reports};
    });
   }}/>,document.body)}
 </div>:null;
 return {controls,bar,active,reports,visible,open};
}

const value=(v?:string)=>v===undefined?'—':v||'(default)';
function ReviewDialog({entry,review,space,csrf,close,refresh}:{entry:Entry;review:Review;space:string;csrf:string|null;close:()=>void;refresh:()=>Promise<void>}){
 const ref=useRef<HTMLDialogElement>(null);
 const [choices,set]=useState<Record<string,Decision>>({}),[error,report]=useState(''),[busy,wait]=useState(false);
 const [all,show]=useState(false),[preview,inspectFile]=useState(false);
 const [history,list]=useState<{revision:number}[]>([]),[from,left]=useState(''),[to,right]=useState('');
 const [pair,results]=useState<ReturnType<typeof compare>>();
 const url='/api/spaces/'+space+'/engineering',timeline=url+'/'+entry.id+'/history';
 const track=entry.tracking,source=review.check?.source;
 useEffect(()=>{
  const dialog=ref.current!;dialog.showModal();
  void pageRequest<{versions:{revision:number}[]}>(timeline).then(r=>list(r.versions)).catch(e=>report(e.message));
  return ()=>dialog.close();
 },[timeline]);
 useEffect(()=>{
  let active=true;results(undefined);report('');
  async function get(key:string):Promise<Shape>{
   const [rev,side]=key.split('/');
   const item=await pageRequest<Entry>(timeline+'?revision='+rev);
   if(side==='design')return designShape(item);
   const shape=side==='base'?item.tracking?.base.shape:item.tracking?.review.shape;
   if(!shape)throw Error('This revision predates schema tracking.');
   return shape;
  }
  if(from&&to)void Promise.all([get(from),get(to)]).then(([a,b])=>{if(active)results(compare(a,a,b));}).catch(e=>{if(active)report(e.message);});
  return ()=>{active=false;};
 },[from,to,timeline]);
 const historical=!!from||!!to;
 const rows=historical?pair?.rows??[]:review.rows;
 const visible=rows.filter(r=>all||r.status!=='sync'||!historical&&r.base!==r.code);
 const matching=review.check&&compare(review.check.shape,designShape(entry),review.check.shape).status==='sync';
 async function save(){
  if(!csrf||!review.check||busy)return;
  wait(true);report('');
  try{
   const check=review.check,origin=check.source.id?check.source:undefined;
   const table=review.table;
   if(!table)throw Error('Check the latest source before saving.');
   await pageRequest(url,csrf,{reviewTable:{id:entry.id,revision:entry.revision,table,origin,establish:!track,choices:Object.values(choices)}});
   await refresh();
  }catch(e){report((e as Error).message);wait(false);}
 }
 const options=history.flatMap(h=>['design','code','base'].map(side=><option key={h.revision+side} value={h.revision+'/'+side}>r{h.revision} · {side}</option>));
 return <dialog ref={ref} className="db-import drift-review" aria-label="Schema review" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
  <header><strong>{entry.name} · {labels[review.status]}</strong><button disabled={busy} onClick={close} aria-label="Close review"><X/></button></header>
  <section>
   <p>{track?'Baseline v'+track.version+' · '+new Date(track.accepted).toLocaleString():'No accepted baseline'} · Design r{entry.revision}</p>
   {source?.id&&source.sha&&source.path?<button onClick={()=>inspectFile(true)}>{source.repository} / {source.ref} @ {source.sha.slice(0,10)} · {source.path}:{source.line}</button>:<small>{source?.path}</small>}
   {preview&&source?.id&&source.sha&&source.path&&<RepoPreview space={space} file={{id:source.id,sha:source.sha,path:source.path,line:source.line}} csrf={csrf} close={()=>inspectFile(false)}/>}
   {review.problem&&<p role="alert">{review.problem}</p>}
   {track?.recovered&&<p>Baseline recovered from the original import. Check synced Git to compare the latest declarations.</p>}
   {!review.table&&!review.problem&&<p>Check synced Git or compare a source to review a fresh snapshot.</p>}
   {!track&&review.check&&!matching&&<p>Direction unknown. Choose the matching original schema first to establish a baseline.</p>}
   <div className="drift-tools">
    <select aria-label="Compare from" value={from} onChange={e=>left(e.target.value)}><option value="">Compare from…</option>{options}</select>
    <select aria-label="Compare to" value={to} onChange={e=>right(e.target.value)}><option value="">Compare to…</option>{options}</select>
    {historical&&<button onClick={()=>{left('');right('');}}>Live review</button>}
    <label className="db-choice"><input type="checkbox" checked={all} onChange={()=>show(!all)}/>Show unchanged</label>
   </div>
   {historical&&!pair?<p>Select two snapshots. Code refers to the source reviewed at that revision.</p>:visible.length?<table>
    <thead><tr><th>Property</th>{!historical&&<th>Baseline</th>}<th>{historical?'From':'Design'}</th><th>{historical?'To':'Code'}</th><th>Impact</th>{!historical&&<th>Resolution</th>}</tr></thead>
    <tbody>{visible.map(r=>{
     const prior=track?.notes.find(n=>n.key===r.key&&n.code===r.code&&n.design===r.design);
     const choice=choices[r.key];
     return <tr key={r.key} data-drift={r.status}>
      <th>{r.key}{r.rename&&<small>Possible rename to {r.rename}</small>}</th>
      {!historical&&<td>{value(r.base)}</td>}<td>{value(r.design)}</td><td>{value(r.code)}</td>
      <td>{historical?(r.status==='sync'?'Same':'Changed'):labels[r.status]}{r.status!=='sync'&&r.status!=='untracked'&&<small>{r.risk}</small>}</td>
      {!historical&&<td>{prior&&<small>{prior.action} {prior.reason}</small>}
       {csrf&&track&&review.table&&review.check&&(r.status!=='sync'||r.base!==r.code)&&<>
        <select aria-label={'Resolve '+r.key} disabled={busy} value={choice?.action??''} onChange={event=>{
         const action=event.target.value as Decision['action'],next={...choices};
         if(action)next[r.key]={key:r.key,action,reason:''};else delete next[r.key];set(next);
        }}><option value="">Pending</option>{r.status==='sync'?<option value="accept">Accept agreement</option>:<>
         <option value="code">Use code</option><option value="design">Keep design</option><option value="planned">Planned</option><option value="ignore">Ignore with reason</option>
        </>}</select>
        {choice?.action==='ignore'&&<input aria-label="Reason" maxLength={400} value={choice.reason} onChange={e=>set({...choices,[r.key]:{...choice,reason:e.target.value}})}/>}
       </>}</td>}
     </tr>;
    })}</tbody>
   </table>:<p>{review.status==='sync'||pair?'No differences.':'No comparable properties.'}</p>}
  </section>
  {error&&<p role="alert">{error}</p>}
  {!historical&&csrf&&review.table&&review.check&&<footer>
   <small>Use code updates the ERD and selected baseline values. Other decisions keep differences visible. Git stays read-only.</small>
   <button disabled={busy||!track&&!matching||Object.values(choices).some(c=>c.action==='ignore'&&!c.reason.trim())} onClick={()=>void save()}>
    {busy?'Saving…':!track?'Establish baseline':Object.keys(choices).length?'Apply review':'Save snapshot'}
   </button>
  </footer>}
 </dialog>;
}
