import {TimelineButton} from './time-machine/TimelineButton';
import {RepoPreview,type PreviewTarget} from './RepoPreview';
import {snapshotPaths} from '../shared/code-index';
import {SourceTree} from './SourceTree';
import {sourceTree} from '../shared/source-tree';
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {GitBranch,X,ArrowsClockwise} from '@phosphor-icons/react';
import {pageRequest} from './page-client';
import {useKnowledgeData} from './KnowledgeHub';
import {coverage,metrics,percentage,qualified,scoped,traces,type Coverage,type CodeRow} from '../shared/code-coverage';
import {type RepoReport,type Rules} from '../shared/code-index';
import {inlineGitLab} from '../shared/gitlab';
import type {Model,Entity,View,CodeLink} from '../shared/model';
import type {EditorRequest} from './WorkspaceEditor';
import './code-intelligence.css';

type Data={version:string;owner:boolean;repos:RepoReport[]};
type Input={requested?:string;space?:string;model:Model|null|undefined;view?:View;csrf?:string|null;edit:(r:Omit<EditorRequest,'nonce'>)=>void;children:ReactNode};
type Run=(input:Record<string,unknown>)=>Promise<any>;
type Panel={scope?:string;repo?:string;symbol?:string;tab?:string};
type Context={open:(panel:Panel)=>void;data?:Data;reports:Coverage[];view?:View;problem?:string;badges:Map<string,string>};
const Index=createContext<Context|null>(null);
export function useSourceIndex(){return useContext(Index);}
function linkFor(row:CodeRow,pinned=false):CodeLink{
 const {repo,symbol:s}=row;
 return {repository:inlineGitLab,gitProvider:repo.project.provider,gitlabUrl:repo.project.url,kind:'file',ref:pinned?repo.sha:repo.ref,path:s.path,symbol:qualified(s),lines:{start:s.line,end:s.end}};
}
export function CodeProvider({requested,space,model,csrf,view,edit,children}:Input){
 const [state,set]=useState<{space:string;data:Data}>(),[problem,report]=useState(''),[panel,open]=useState<Panel>();
 const data=space&&space===state?.space?state.data:undefined;
 const url='/api/spaces/'+space+'/code-index';
 const reload=useCallback(async()=>{
  if(!space)return;
  try{const data=await pageRequest<Data>(url);set({space,data});report('');}
  catch(e){set(undefined);report((e as Error).message);}
 },[space,url]);
 useEffect(()=>{open(undefined);set(undefined);void reload();},[reload]);
 useEffect(()=>{if(requested&&space)open({repo:requested});},[requested,space]);
 useEffect(()=>{
  if(!data?.repos.length||!space)return;
  let active=true;
  const timer=setInterval(async()=>{
   if(document.hidden)return;
   try{
    const next=await pageRequest<Data>(url+'?version='+data.version);
    if(active&&next.repos)set({space,data:next});
   }catch{if(active)void reload();}
  },data.repos.some(r=>r.status==='syncing')?4000:60000);
  return ()=>{active=false;clearInterval(timer);};
 },[space,data,url,reload]);
 const reports=useMemo(()=>model&&data?data.repos.map(r=>coverage(model,r,space!)):[],[data,model,space]);
 const badges=useMemo(()=>{
  const map=new Map<string,string>();
  for(const id of new Set(reports.flatMap(c=>c.scopes.map(s=>s.entity)))){
   const rows=reports.flatMap(c=>scoped(c,id));
   const [n,d]=metrics(rows)['Mapped symbols'];
   const incomplete=reports.some(c=>c.scopes.some(s=>s.entity===id)&&(!c.repo.current||c.repo.error||Object.values(c.repo.current.files).some(f=>f.warning)));
   map.set(id,d?percentage([n,d])+' mapped · '+n+'/'+d+(incomplete?' · partial':''):'Not analyzed');
  }
  for(const c of reports)for(const r of c.rows)for(const e of r.entities){
   const label=['added','removed','changed','unknown'].includes(r.state)?r.state:'Mapped';
   if(label!=='Mapped'||!map.has(e.id))map.set(e.id,label);
  }
  return map;
 },[reports]);
 return <Index.Provider value={space?{data,open,reports,problem,view,badges}:null}>
  {children}
  {panel&&space&&model&&createPortal(<Dashboard {...{space,model,view,panel,data,reload,problem,csrf}} close={()=>open(undefined)} edit={r=>{open(undefined);edit(r);}}/>,document.body)}
 </Index.Provider>;
}
export function CodeNav(){
 const ctx=useContext(Index);
 if(!ctx)return null;
 const n=ctx.data?.repos.reduce((a,r)=>a+r.changes,0);
 return <button className="view-link intel-nav" onClick={()=>ctx.open({})}><GitBranch size={16}/>Code intelligence{!!n&&<b>{n}</b>}</button>;
}
export function IndexBadge({entity}:{entity:Entity}){
 const ctx=useContext(Index),label=ctx?.badges.get(entity.id);
 if(!ctx||!label)return null;
 return <button className="nodrag nopan intel-badge" title="Open coverage" onDoubleClick={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();ctx.open({scope:entity.id});}}>{label}</button>;
}
export function MissingTray(){
 const ctx=useContext(Index),[shown,toggle]=useState(false);
 const scope=ctx?.view?.scope;
 if(!scope||ctx?.view?.type!=='code')return null;
 const missing=ctx.reports.flatMap(c=>scoped(c,scope)).filter(r=>r.eligible&&!r.entities.length&&r.symbol.kind!=='endpoint');
 if(!missing.length)return null;
 return <aside className="intel-tray"><button aria-expanded={shown} onClick={()=>toggle(!shown)}>{missing.length} unmapped · {shown?'Hide':'Show'}</button>
 {shown&&<div>{missing.slice(0,40).map(r=>{
  const show=()=>ctx.open({scope,repo:r.repo.id,symbol:r.symbol.key});
  return <button key={r.repo.id+r.symbol.key} onClick={show} onContextMenu={e=>{e.preventDefault();show();}}><small>{r.symbol.kind}</small>{qualified(r.symbol)}</button>;
 })}<button onClick={()=>ctx.open({scope})}>All declarations →</button></div>}</aside>;
}

type DashboardProps=Panel&{model:Model;space:string;view?:View;panel:Panel;data?:Data;problem?:string;reload:()=>Promise<void>;close:()=>void;csrf?:string|null;edit:Input['edit']};
function Dashboard({model,space,panel,data,problem,close,csrf,edit,reload,view}:DashboardProps){
 const ref=useRef<HTMLDialogElement>(null);
 const [preview,openFile]=useState<PreviewTarget>();
 const [active,pick]=useState(panel.repo??''),[scope,limit]=useState(panel.scope??''),[tab,show]=useState(panel.tab??'Overview');
 const [busy,wait]=useState(false),[error,report]=useState(''),[query,search]=useState(''),[filter,choose]=useState('All');
 const [selected,select]=useState(panel.symbol??''),[selectedRepo,target]=useState(panel.repo??'');
 const {graph,boardError,error:graphError}=useKnowledgeData(space,model);
 const trace=useMemo(()=>graph?traces(graph.items,graph.edges):undefined,[graph]);
 const all=useMemo(()=>data?.repos.map(r=>coverage(model,r,space,trace))??[],[data,model,space,trace]);
 const reports=useMemo(()=>all.filter(c=>!active||c.repo.id===active),[all,active]);
 const rows=useMemo(()=>reports.flatMap(c=>scope?scoped(c,scope):c.rows),[reports,scope]);
 const stats=useMemo(()=>metrics(rows),[rows]),repo=reports.length===1?reports[0].repo:undefined;

 const owner=!!(data?.owner&&csrf);
 useEffect(()=>{ref.current?.showModal();},[]);

 const run:Run=async input=>{
  if(!owner||busy)return;
  wait(true);report('');
  try{
   const result=await pageRequest('/api/spaces/'+space+'/code-index',csrf!,input);
   if(input.op!=='browse')await reload();
   return result;
  }catch(e){report((e as Error).message);}finally{wait(false);}
 };
 const filtered=useMemo(()=>rows.filter(r=>{
  if(![r.symbol.path,qualified(r.symbol),r.symbol.kind,r.repo.project.path].join(' ').toLowerCase().includes(query.toLowerCase()))return false;
  switch(filter){
   case 'Unmapped':return r.eligible&&!r.entities.length;
   case 'Mapped':return r.eligible&&r.entities.length;
   case 'No docs':return r.eligible&&!r.documented;
   case 'Ignored':return r.ignored;
   case 'Changes':return ['removed','added','changed'].includes(r.state);
   case 'All':return true;
   default:return r.symbol.kind===filter;
  }
 }),[rows,filter,query]);
 const matched=filtered.find(r=>r.symbol.key===selected&&r.repo.id===selectedRepo);
 const roots=useMemo(()=>sourceTree(reports,filtered,scope,query,filter==='All'),[reports,filtered,scope,query,filter]);
 const reset=()=>{select('');choose('All');search('');};
 const warnings=reports.flatMap(c=>Object.entries(c.repo.current?.files??{}).filter(([,f])=>f.warning));
 const broken=reports.flatMap(c=>c.broken);
 return <dialog ref={ref} className="intel" aria-label="Code intelligence" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
 <header><GitBranch size={22}/><h2>Code intelligence</h2><TimelineButton space={space} initial="git" focus={active||undefined} title={reports[0]&&active?reports[0].repo.project.path:'Git sync'}/><button disabled={busy} onClick={()=>void reload()} aria-label="Refresh analysis"><ArrowsClockwise/></button>
 <button disabled={busy} onClick={close} aria-label="Close code intelligence"><X/></button></header>
 <nav>{['Overview','Repositories'].map(name=><button disabled={busy} key={name} aria-pressed={tab===name} onClick={()=>{show(name);report('');}}>{name}</button>)}</nav>
 {(error||problem)&&<p role="alert">{error||problem}</p>}
 {busy&&<progress aria-label="Reading repository"/>}
 <main>
 {tab==='Repositories'&&all.map(c=><Repository key={c.repo.id+JSON.stringify(c.repo.rules)} {...{model,run,owner,busy}} repo={c.repo} inspect={()=>{pick(c.repo.id);limit('');reset();show('Overview');}}/>)}
 {data&&!all.length&&<section><h3>No repositories assigned</h3><p>A project owner can assign GitHub or GitLab repositories in Projects → Integrations.</p></section>}
 {tab==='Overview'&&!!all.length&&<>
 <div className="intel-controls">
 <select aria-label="Repository" value={active} onChange={e=>{pick(e.target.value);reset();}}><option value="">All repositories</option>{all.map(c=><option key={c.repo.id} value={c.repo.id}>{c.repo.project.path} · {c.repo.ref}</option>)}</select>
 <select aria-label="Architecture scope" value={scope} onChange={e=>{limit(e.target.value);reset();}}><option value="">Whole Space</option>{model.entities.filter(e=>e.id===scope||all.some(c=>c.scopes.some(s=>s.entity===e.id))).map(e=><option key={e.id} value={e.id}>{e.kind} · {e.name}</option>)}</select>
 {repo&&<small>{repo.sha?.slice(0,12)??'Not analyzed'} · {repo.status}</small>}
 </div>
 {active&&!reports.length&&<p role="alert">This connection is no longer available.</p>}
 {reports.some(c=>!c.repo.current||c.repo.error)&&<p role="alert">Incomplete analysis. Metrics use available successful snapshots only. <button onClick={()=>show('Repositories')}>Review repositories</button></p>}
 {(boardError||graphError)&&<p role="alert">Linked documentation could not be fully loaded. Link metrics may be incomplete.</p>}
 {warnings.length>0&&<details><summary>{warnings.length} files excluded due to parsing errors or size</summary>{warnings.map(([file],i)=><p key={i}>{file}</p>)}</details>}
 <div className="intel-stats">{Object.entries(stats).map(([name,pair])=><article key={name}><small>{name}</small><strong>{!trace&&['With documentation','API operations','Linked artifacts'].includes(name)?'…':percentage(pair)}</strong>
 <progress value={pair[0]} max={pair[1]||1}/><small>{pair[0]} / {pair[1]}</small></article>)}</div>
 <details><summary>How coverage is counted · {rows.filter(r=>r.ignored).length} ignored</summary>
 <p>Counts use each connected project and ref separately. C3 directories need an explicit component scope. Symbol matches require a repository, revision, file and symbol. Documentation counts a non-generated description, body or linked page. API coverage compares detected literal routes with visible operations. Dependencies are inferred references. Visibility and parser limits affect counts.</p>
 {Array.from(new Set(rows.map(r=>r.symbol.kind))).map(kind=>{const group=rows.filter(r=>r.eligible&&r.symbol.kind===kind);return <p key={kind}>{kind} · {group.filter(r=>r.entities.length).length} mapped / {group.length}</p>;})}</details>
 {!!broken.length&&<details><summary>{broken.length} unresolved file or symbol links in selected repositories</summary>{broken.map(({entity,key},i)=><p key={i}>{entity.name} · {key}</p>)}</details>}

 <div className="intel-controls"><input type="search" placeholder="Find symbol or file…" value={query} onChange={e=>search(e.target.value)}/>
 <select aria-label="Filter symbols" value={filter} onChange={e=>choose(e.target.value)}>{Array.from(new Set(['All','Unmapped','Mapped','No docs','Changes','Ignored',...rows.map(r=>r.symbol.kind)])).map(f=><option key={f}>{f}</option>)}</select><small>{filtered.length} {filtered.length===1?'symbol':'symbols'}</small></div>
 {filter==='All'&&reports.some(c=>c.repo.current?.pathsOnly?.length)&&<small>Path only · Select a file to preview it here. Use the arrow to expand symbols. Only analyzed symbols count toward coverage.</small>}
 <div className="intel-explorer">
 <SourceTree onPreview={openFile} key={JSON.stringify([active,scope,query,filter])} roots={roots} searching={!!query||filter!=='All'} selected={matched} onPick={r=>{target(r.repo.id);select(r.symbol.key);}}/>
 {matched&&<Declaration openFile={openFile} key={matched.repo.id+matched.symbol.key} row={matched} space={space} {...{model,edit,run,busy,owner,view}} canEdit={!!csrf} close={()=>select('')}/>}
 </div>
 </>}
 </main>
 {preview&&<RepoPreview space={space} csrf={csrf} file={preview} close={()=>openFile(undefined)}/>}
 </dialog>;
}
type Controls={run:Run;busy:boolean};
const areas=['backend','frontend','shared'].map(a=><option key={a}>{a}</option>);
function Repository({model,repo:r,run,busy,owner,inspect}:Controls&{model:Model;repo:RepoReport;owner:boolean;inspect:()=>void}){
 const [rules,set]=useState(r.rules),[hook,reveal]=useState('');
 const patch=(p:Partial<Rules>)=>set({...rules,...p});
 const previous=JSON.stringify(r.rules),dirty=previous!==JSON.stringify(rules),id=r.id;
 const scopes=model.entities.filter(e=>['system','container','component'].includes(e.kind));
 const reset=['root','excludes','private','tests','generated','constants'].some(k=>JSON.stringify(rules[k as keyof Rules])!==JSON.stringify(r.rules[k as keyof Rules]));
 return <section>
 <div className="intel-controls"><h3>{r.project.path}</h3><code>{r.ref}</code><small>{r.rules.area} · {r.status} · {r.last?new Date(r.last).toLocaleString():'Never synced'}</small></div>
 <p>{r.project.url} · {r.sha?.slice(0,12)} · {r.changes} changes</p>
 {r.current&&<p>{snapshotPaths(r.current).length} files · {Object.keys(r.current.files).length} scanned · {r.current.pathsOnly?.length??0} path only{!r.current.pathsOnly?' · Sync again to include other file types.':''}</p>}
 {r.error&&<p role="alert">{r.error}</p>}
 <div className="intel-controls">{owner&&<button className="primary" disabled={busy||dirty||r.status==='syncing'} onClick={()=>run({op:'sync',id})}>Sync now</button>}
 <button onClick={inspect}>Inspect coverage</button>
 {owner&&!!r.changes&&<button disabled={busy||!!r.error||dirty||Object.values(r.current?.files??{}).some(f=>f.warning)} onClick={()=>{if(confirm('Accept this entire snapshot as the reviewed baseline? This does not update documentation.'))void run({op:'ack',id,sha:r.sha});}}>Accept reviewed snapshot</button>}</div>
 {owner&&<details><summary>Architecture scopes &amp; analysis rules{dirty?' · unsaved':''}</summary>
 <p>Bind one directory to each C1 system, C2 container or C3 component. Paths are relative to the project. Leave blank for the whole repository.</p>
 <div className="intel-controls"><label>Analysis root<input value={rules.root} onChange={e=>patch({root:e.target.value})} placeholder="services/orders"/></label>
 <label>Area<select value={rules.area} onChange={e=>patch({area:e.target.value as Rules['area']})}>{areas}</select></label>
 <label>Sync interval in minutes · 0 off<input type="number" min={0} max={10080} value={rules.interval} onChange={e=>patch({interval:Number(e.target.value)})}/></label></div>
 {rules.scopes.map((s,i)=>{
  const change=(p:Partial<typeof s>)=>patch({scopes:rules.scopes.map((x,j)=>i===j?{...x,...p}:x)});
  return <div className="intel-controls" key={i}><select aria-label="C4 element" value={s.entity} onChange={e=>change({entity:e.target.value})}><option value="">Select element</option>{scopes.map(x=><option value={x.id} key={x.id}>{x.kind} · {x.name} ({x.id})</option>)}</select>
  <input aria-label="Directory" list={'dirs-'+id} placeholder="internal/features/orders" value={s.path} onChange={e=>change({path:e.target.value})}/>
  <button onClick={()=>patch({scopes:rules.scopes.filter((_,j)=>j!==i)})}>Remove</button></div>;
 })}
 <datalist id={'dirs-'+id}>{Array.from(new Set((r.current?snapshotPaths(r.current):[]).map(p=>p.split('/').slice(0,-1).join('/')))).map(p=><option key={p}>{p}</option>)}</datalist>
 <button onClick={()=>patch({scopes:[...rules.scopes,{entity:'',path:rules.root}]})}>+ Map directory</button>
 <label>Excluded folders or paths · one per line<textarea rows={3} value={rules.excludes.join('\n')} onChange={e=>patch({excludes:e.target.value.split('\n')})}/></label>
 <div className="intel-controls">{(['tests','generated','private','constants'] as const).map(k=><label key={k}><input type="checkbox" checked={rules[k]} onChange={e=>patch({[k]:e.target.checked})}/>Include {k}</label>)}</div>
 {reset&&<p role="alert">Changing file filters resets this index and its review baseline. Sync again after saving.</p>}
 <button className="primary" disabled={busy||!dirty} onClick={()=>run({op:'configure',id,previous,rules:{...rules,excludes:rules.excludes.map(x=>x.trim()).filter(Boolean)}})}>Save settings</button>
 </details>}
 {owner&&<details><summary>Webhook</summary>
 <p>Push events · the worker checks queued branches every minute.</p><code>{location.origin+((r.project.provider==='github'||r.project.url.startsWith('https://github.com/'))?'/api/github/hooks/':'/api/gitlab/hooks/')+id}</code>
 <div className="intel-controls"><button disabled={busy} onClick={async()=>{if(r.hook&&!confirm('Replace the current webhook secret?'))return;const v=await run({op:'hook',id});if(v)reveal(v.value);}}>{r.hook?'Rotate webhook secret':'Enable webhook'}</button>
 {r.hook&&<button disabled={busy} onClick={async()=>{if(await run({op:'disable-hook',id}))reveal('');}}>Disable webhook</button>}</div>
 {hook&&<label>Copy this secret now<input readOnly onFocus={e=>e.target.select()} value={hook}/></label>}
 </details>}
 <details><summary>Sync history ({r.history.length})</summary>{r.history.map(h=><p key={h.at}>{new Date(h.at).toLocaleString()} · {h.error||h.sha?.slice(0,12)} · {h.changes} changes</p>)}</details>
 </section>;
}
function Declaration({openFile,space,row:r,owner,busy,model,run,close,canEdit,edit,view}:Controls&{openFile:(file:PreviewTarget)=>void;space:string;row:CodeRow;owner:boolean;model:Model;close:()=>void;canEdit:boolean;edit:Input['edit'];view?:View}){
 const s=r.symbol,repo=r.repo,rules=repo.rules;
 const components=rules.scopes.filter(x=>!x.path||s.path.startsWith(x.path+'/')).sort((a,b)=>b.path.length-a.path.length);
 const choices=model.views.filter(v=>v.type==='code');
 const [dest,choose]=useState(components.map(c=>choices.find(v=>v.scope===c.entity)).find(Boolean)?.id??choices.find(v=>v.id===view?.id)?.id??choices[0]?.id);
 const [existing,pick]=useState('');
 const [reason,write]=useState('');
 const ignored=rules.ignored.find(x=>x.key===s.key);
 const update=()=>run({op:'configure',previous:JSON.stringify(rules),id:repo.id,rules:{...rules,ignored:ignored?rules.ignored.filter(i=>i!==ignored):[...rules.ignored,{key:s.key,reason}]}});
 return <section className="intel-detail">
 <div className="intel-controls"><h3>{qualified(s)}</h3><small>{r.state}</small><button onClick={()=>openFile({id:r.repo.id,sha:(r.state==='removed'?r.repo.baseline?.sha:r.repo.current?.sha)!,path:s.path,line:s.line,end:s.end})}>View source</button><button onClick={close}>Close</button></div>
 <small>{s.path} · lines {s.line}–{s.end}</small>
 {r.before&&r.state==='changed'&&<del>{r.before.signature}</del>}
 <code>{s.signature}</code>
 {r.state==='changed'&&r.before?.signature===s.signature&&<p>Implementation changed. Signature unchanged.</p>}
 {r.before&&repo.baseline&&repo.sha&&<a target="_blank" rel="noreferrer" href={repo.project.url+((repo.project.provider==='github'||repo.project.url.startsWith('https://github.com/'))?'/compare/':'/-/compare/')+repo.baseline.sha+'...'+repo.sha}>Compare commits ↗</a>}
 {r.entities.map(e=><p key={e.id}><a target="_blank" rel="noreferrer" href={'#/space/'+space+'/entity/'+encodeURIComponent(e.id)}>Mapped to {e.name} · {e.id} ↗</a></p>)}
 <div className="intel-controls">{r.links.map(l=><a target="_blank" rel="noreferrer" key={l.url} href={l.url}>{l.kind} · {l.name} ↗</a>)}</div>
 {!!s.refs.length&&<details><summary>Source references · {r.targets.length} resolved</summary>{s.refs.join(', ')}</details>}
 {canEdit&&r.eligible&&!r.entities.length&&s.kind!=='endpoint'&&<>
 {choices.length?<div className="intel-controls">
 <select aria-label="Destination L4" value={dest} onChange={e=>{choose(e.target.value);pick('');}}>{choices.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select>
 <select aria-label="Destination symbol" value={existing} onChange={e=>pick(e.target.value)}><option value="">New element</option>{model.entities.filter(e=>choices.find(v=>v.id===dest)?.nodes.includes(e.id)).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select>
 <button className="primary" onClick={()=>edit({action:existing?'edit':'add',id:existing||undefined,viewId:dest,indexed:{link:linkFor(r),name:qualified(s),signature:s.signature,kind:s.kind}})}>{existing?'Link existing element':'Add to diagram'}</button>
 </div>:<p>Create a C4 Code view under a component to start mapping.</p>}
 </>}
 {owner&&<div className="intel-controls">{ignored?<small>{ignored.reason} · {ignored.by}</small>:<input placeholder="Reason for exclusion" value={reason} onChange={e=>write(e.target.value)}/>}
 <button disabled={busy||!ignored&&!reason.trim()} onClick={update}>{ignored?'Restore to coverage':'Ignore with reason'}</button></div>}
 </section>;
}
