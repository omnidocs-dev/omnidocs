import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {GitBranch,X} from '@phosphor-icons/react';
import {snapshotPaths,type RepoReport} from '../shared/code-index';
import {analyze,extractors} from '../shared/database/analyze';
import {qualified,type Analysis,type Source} from '../shared/database/domain';
import type {Binding} from '../shared/database/drift';
import {batch,plan} from '../shared/database/plan';
import type {Entry} from '../shared/engineering';
import {RepoPreview,type PreviewTarget} from './RepoPreview';
import {pageRequest} from './page-client';
import './database-import.css';

type Props={space:string;csrf:string;existing:Entry[];saved:()=>void};
function toggle(list:string[],key:string){
 return list.includes(key)?list.filter(x=>x!==key):[...list,key];
}
export function DatabaseImport(props:Props){
 const [open,set]=useState(false);
 return <><button onClick={()=>set(true)}><GitBranch size={17}/>Import tables</button>
  {open&&createPortal(<ImportDialog {...props} close={()=>set(false)}/>,document.body)}</>;
}
export function ImportDialog({space,csrf,existing,close,saved,compare,initialDatabase}:Props&{close:()=>void;initialDatabase?:string;compare?:(result:Analysis,source:Binding,database:string)=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const [repos,setRepos]=useState<RepoReport[]>([]);
 const [repoId,pick]=useState<string>(),[format,choose]=useState(''),[paths,select]=useState<string[]>([]);
 const [text,write]=useState(''),[database,setDatabase]=useState(initialDatabase??'');
 const [analysis,show]=useState<Analysis>(),[selection,check]=useState<string[]>([]);
 const [busy,wait]=useState(''),[error,report]=useState(''),[preview,inspect]=useState<PreviewTarget>();
 const base='/api/spaces/'+space;
 useEffect(()=>{
  let active=true;
  const dialog=ref.current!;
  dialog.showModal();
  pageRequest<{repos:RepoReport[]}>(base+'/code-index').then(({repos})=>{
   if(!active)return;
   const available=repos.filter(r=>r.current);
   setRepos(available);pick(current=>current??available[0]?.id??'');
  }).catch(e=>{if(active){pick('');report(e.message);}});
  return ()=>{active=false;dialog.close();};
 },[base]);
 const repo=repos.find(r=>r.id===repoId);
 const revision=repo?.current;
 const files=revision?snapshotPaths(revision).sort():[];
 const detected=extractors.filter(a=>files.some(a.accepts));
 const adapter=extractors.find(a=>a.id===format)??detected[0]??extractors[0];
 const candidates=files.filter(adapter.accepts);
 const origin=repo&&revision?{repository:repo.project.path,sha:revision.sha,id:repo.id,ref:repo.ref,paths}:undefined;
 const existingNames=new Set(existing.filter(e=>(e.fields.Database||'')===database.trim()).map(e=>qualified({schema:e.fields.Schema,name:e.name})));
 const tables=analysis?.tables.filter(t=>selection.includes(qualified(t))&&!existingNames.has(qualified(t)))??[];
 const inventory=analysis&&!analysis.warnings.length&&analysis.tables.length<=256?analysis.tables.map(qualified):undefined;
 const request=batch.safeParse({tables,database,origin,inventory});
 const planned=request.success?plan(request.data):undefined;
 async function read(){
  wait('Reading declarations…');report('');
  try{
   const sources=revision?(await pageRequest<{files:Source[]}>(base+'/code-index/preview',csrf,{id:repoId,sha:revision.sha,paths})).files
    :[{path:'Pasted text',text}];
   const result=analyze(adapter,sources);
   if(compare){
    compare(result,{adapter:adapter.id,paths:sources.map(f=>f.path),...origin},database.trim());
    close();return;
   }
   show(result);check(result.tables.map(qualified).filter(n=>!existingNames.has(n)).slice(0,25));
  }catch(e){report((e as Error).message);}
  finally{wait('');}
 }
 async function apply(){
  if(!request.success||busy)return;
  wait('Importing…');report('');
  try{
   await pageRequest(base+'/engineering',csrf,{importTables:request.data});
   close();saved();
  }catch(e){report((e as Error).message);wait('');}
 }
 const warnings=[...analysis?.warnings??[],...planned?.warnings??[]];
 return <dialog ref={ref} className="db-import" aria-label="Import tables" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
  <header><strong>{compare?'Compare schema':analysis?'Review tables':'Import tables'}</strong><button disabled={!!busy} aria-label="Close import" onClick={close}><X size={18}/></button></header>
  <section>
   {!analysis?<fieldset disabled={!!busy||repoId===undefined}>
    {repoId===''&&!repos.length&&<small>To import from Git, sync a repository in Code intelligence first.</small>}
    <label>Source<select value={repoId??''} onChange={e=>{pick(e.target.value);select([]);choose('');report('');}}>
     <option value="">Paste declarations</option>
     {repos.map(r=><option key={r.id} value={r.id}>{r.project.path} · {r.ref} @ {r.current!.sha.slice(0,10)}</option>)}
    </select></label>
    <label>Format<select value={adapter.id} onChange={e=>{choose(e.target.value);select([]);}}>
     {extractors.map(a=><option key={a.id} value={a.id}>{a.title}{detected.includes(a)?' · detected':''}</option>)}
    </select></label>
    <label>Database (optional)<input maxLength={120} value={database} onChange={e=>setDatabase(e.target.value)}/></label>
    <small>Static declarations only. Use schema files, not migration history. Nothing runs against your database.</small>
    {revision?<div>{candidates.length?<small>{paths.length} selected · Up to 20 files, 1 MB total</small>:'No matching files in this snapshot.'}
     {candidates.map(path=><label key={path} className="db-choice"><input type="checkbox" checked={paths.includes(path)}
      disabled={paths.length>=20&&!paths.includes(path)} onChange={()=>select(toggle(paths,path))}/>{path}</label>)}</div>
     :<textarea aria-label="Schema declarations" placeholder={adapter.title} maxLength={1000000} rows={10} value={text} onChange={e=>write(e.target.value)}/>}
   </fieldset>:<>
    <p>{origin?.repository??'Pasted text'} · {adapter.title} · {database||'Default database'}</p>
    <small>Choose up to 25 new tables. Existing tables stay unchanged. Unresolved keys are stored as text.</small>
    {analysis.tables.map(t=>{
     const name=qualified(t),exists=existingNames.has(name);
     return <article key={name}>
      <label className="db-choice"><input type="checkbox" checked={!exists&&selection.includes(name)}
       disabled={!!busy||exists||tables.length>=25&&!selection.includes(name)} onChange={()=>check(toggle(selection,name))}/>
       <b>{name}</b> {exists?'Already exists':t.columns.length+(t.columns.length===1?' column · ':' columns · ')+t.references.length+(t.references.length===1?' reference':' references')}</label>
      {revision&&<button onClick={()=>inspect({id:repo!.id,sha:revision.sha,path:t.source.path,line:t.source.line})}>{t.source.path}:{t.source.line}</button>}
      <details><summary>Columns and constraints</summary>
       {t.columns.map(c=><code key={c.name}>{c.name} {c.definition}</code>)}
       {t.constraints.map((c,i)=><code key={i}>{c}</code>)}
      </details>
      {t.references.map((r,i)=><code key={i}>{r.column} → {qualified({schema:r.schema??t.schema,name:r.target})}.{r.key}</code>)}
     </article>;
    })}
    {warnings.length>0&&<details open><summary>{warnings.length} import warnings</summary>{warnings.slice(0,50).map((w,i)=><code key={i}>{w}</code>)}</details>}
   </>}
  </section>
  {error&&<p role="alert">{error}</p>}
  <footer>
   {analysis&&<button disabled={!!busy} onClick={()=>{show(undefined);report('');}}>Back</button>}
   <button disabled={!!busy||(analysis?!planned:revision?!paths.length:!text.trim())}
    onClick={()=>void (analysis?apply():read())}>{busy||(repoId===undefined?'Loading sources…':analysis?'Import selected ('+tables.length+')':compare?'Compare tables':'Preview tables')}</button>
  </footer>
  {preview&&<RepoPreview space={space} csrf={csrf} file={preview} close={()=>inspect(undefined)}/>}
 </dialog>;
}
