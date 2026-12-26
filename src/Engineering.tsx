import {TimelineButton} from './time-machine/TimelineButton';
import {CatalogHistory} from './CatalogHistory';
import {SourceList} from './SourceList';
import {RepositoryEditor} from './GitProject';
import {TeamFields,TeamProfile} from './TeamDirectory';
import {diagramUrl} from './ExplorerViews';
import {AcrossSpaces} from './AcrossSpaces';
import {ReleaseComparison} from './ReleaseComparison';
import {TableMap,MessageEditor} from './EngineeringDiagrams';
import {recentSources} from './recent-sources';
import {useEffect,useState} from 'react';
import {parse} from 'yaml';
import {schemaChanges} from '../shared/event-compatibility';
import {readMachine} from '../shared/machine';
import {sequenceError,remapSequence,assignees,requirementGaps,traceCoverage,repositoryLinks,dictionary,entryUrl,messages,modules,recordInput,releaseNotes,statuses,type Board,type Entry,type Kind,type Input} from '../shared/engineering';
import {importFields} from '../shared/engineering-import';
import type {knowledge,KnowledgeItem} from '../shared/knowledge';
import {pageUrl,type PageItem} from '../shared/pages';
import {pageRequest} from './page-client';

type Graph=ReturnType<typeof knowledge>;
type Props={space:string;csrf:string;graph:Graph;pages:PageItem[];board:Board;selected?:string;update:(b:Board)=>void};
const kinds=Object.keys(modules) as Kind[];
const examples:Record<string,string>={
 Columns:'id  uuid  PK\naccount_id  uuid  NOT NULL', 'Foreign keys':'account_id → accounts.id',
 Messages:'1 -> 2: Request\n2 --> 1: Response\n1 ->> 2: Queue event',
 Members:'Names or emails, one per line', Changes:'Import a commit or enter a change summary',
 Schema:'JSON or YAML', Provider:'Kubernetes, Argo CD, Grafana, Prometheus, Sentry…',
};
export function Engineering({space,csrf,graph,pages,board,selected,update}:Props){
 const base='/api/spaces/'+space+'/engineering',home='#/space/'+space+'/knowledge/work';
 const [filter,search]=useState(''),[error,report]=useState(''),[busy,wait]=useState(false);
 const entry=board.entries.find(e=>e.id===selected);
 const kind=entry?.kind??kinds.find(k=>k===selected);
 const readOnly=board.disabled?.includes(kind??'workspace');
 const [central,setCentral]=useState(false);
 const [editing,edit]=useState<Input>();
 useEffect(()=>{
  if(editing||busy||!['repo','requirement','environment'].includes(kind??''))return;
  let active=true;
  const timer=setInterval(()=>{
   if(!document.hidden)pageRequest<Board>(base).then(next=>{if(active){update(next);report('');}}).catch(()=>{if(active)report('Refresh failed. Displaying the previous snapshot.');});
  },60000);
  return ()=>{active=false;clearInterval(timer);};
 },[base,busy,editing,kind,update]);
 const mine=board.entries.filter(e=>assignees(e).includes(board.email)||e.author===board.email||e.fields.Reviewer?.toLowerCase()===board.email||e.kind==='team'&&e.fields.Members?.toLowerCase().split(/[\s,]+/).includes(board.email));
 useEffect(()=>{if(entry)recentSources(space,board.email,entryUrl(space,entry.id));},[entry,space,board.email]);
 const owned=new Set(mine.filter(e=>e.kind==='team'&&e.fields.Members?.toLowerCase().split(/[\s,]+/).includes(board.email)).flatMap(e=>e.links));
 const records=kind?board.entries.filter(e=>e.kind===kind):mine;
 const link=(url:string)=>graph.index.get(url)?.name??'Unavailable';
 const has=(target:string,action:string)=>board.personal.some(p=>p.target===target&&p.action===action);
 async function send(input:unknown){
  wait(true);report('');
  try{
   await pageRequest(central&&board.directory?'/api/organizations/'+board.directory.org+'/teams':base,csrf,input);
   update(await pageRequest<Board>(base));
   setCentral(false);edit(undefined);
  }catch(e){report((e as Error).message);}
  finally{wait(false);}
 }
 function toggle(target:string,action:string){
  return <button disabled={busy||board.disabled?.includes(action==='favorite'?'workspace':'path')} aria-pressed={has(target,action)} onClick={()=>send({target,action,enabled:!has(target,action)})}>{action.startsWith('done')?has(target,action)?'✓ Completed':'Mark done':has(target,action)?'★ Saved':'☆ Save'}</button>;
 }
 function item(url:string){
  return <div key={url} className="eng-row"><a href={url}>{link(url)}</a>{toggle(url,'favorite')}</div>;
 }
 const recent=pages.filter(p=>!p.archived).sort((a,b)=>b.updated-a.updated).slice(0,8);
 return <div className="kh-columns eng">
  <aside onClick={()=>{setCentral(false);edit(undefined);report('');search('');}}>
   <a aria-current={!kind?'page':undefined} href={home}>My workspace</a>
   {kinds.map(k=><a key={k} aria-current={kind===k?'page':undefined} href={home+'/'+k}>{modules[k][0]} <small>{board.entries.filter(e=>e.kind===k).length}</small></a>)}
  </aside>
  <main>
   {error&&<p role="alert">{error}</p>}
   {readOnly&&<p role="status">This section is read-only.</p>}
   {kind==='team'&&!entry&&!editing&&board.directory&&<details open><summary>{board.directory.name} · Organization directory</summary>
    {board.directory.teams.map(t=><div key={t.id} className="eng-row"><TeamProfile team={t}/>
     {!readOnly&&board.directory?.manage&&<button onClick={()=>{setCentral(true);edit(t);}}>Manage</button>}
     {!readOnly&&board.editable&&<button onClick={()=>edit({kind:'team',name:t.name,fields:{'Directory ID':t.id},links:[],revision:0})}>Assign sources</button>}</div>)}
    {!readOnly&&board.directory.manage&&<button onClick={()=>{setCentral(true);edit({kind:'team',revision:0,name:'',fields:{},links:[]});}}>+ Organization team</button>}
   </details>}
   {editing?<Editor entries={board.entries} central={central} key={editing.id??editing.kind} initial={editing} sources={board.sources} {...{space,graph,busy,csrf}} cancel={()=>{setCentral(false);edit(undefined);}} save={send}/>:<>
    <small>{kind==='team'?'Workspace ownership':kind?modules[kind][0]:board.email}</small>
    <h1 dir="auto">{entry?.name??(kind?modules[kind][0]:'My workspace')}</h1>
    <TimelineButton space={space} initial={kind} focus={entry?.id} title={entry?.name??(kind?modules[kind][0]:'My workspace')}/>
    {(kind==='table'||kind==='sequence'||kind==='machine'||kind==='wireframe')&&<a href={diagramUrl(space,kind,entry?.id)}>{kind==='table'?'Open ERD':kind==='wireframe'?'Open wireframe':kind==='machine'?'Open state machine':'Open sequence diagrams'} ↗</a>}
    {entry&&<CatalogHistory url={base+'/'+entry.id+'/history'} entry={entry} csrf={board.editable&&!readOnly?csrf:null} refresh={async()=>update(await pageRequest<Board>(base))}/>}
    {!kind&&<AcrossSpaces/>}
    {selected&&!kind&&<p role="alert">This record is unavailable.</p>}
    {kind&&!readOnly&&board.editable&&<div className="kh-actions">
     {entry&&kind!=='release'&&<button onClick={()=>{if(kind==='table'||kind==='sequence'||kind==='machine'||kind==='wireframe')location.hash=diagramUrl(space,kind,entry.id)+'/edit';else edit(entry);}}>Edit</button>}
     <button onClick={()=>{if(kind==='table'||kind==='sequence'||kind==='machine'||kind==='wireframe')location.hash=diagramUrl(space,kind,'new');else edit({kind,revision:0,fields:kind==='review'?{Status:'Draft'}:kind==='repo'?{Provider:'GitLab',Target:'Project'}:{},links:[],name:''});}}>{kind==='team'?'+ Workspace team':kind==='table'?'+ New table':kind==='sequence'?'+ New sequence':kind==='wireframe'?'+ New wireframe':kind==='machine'?'+ New state machine':kind==='repo'?'+ Link repository':'+ New record'}</button>
     {entry&&['release','event'].includes(kind)&&<button onClick={()=>edit({kind,revision:0,fields:{...entry.fields,Version:''},links:entry.links.filter(l=>!entry.missing?.includes(l)),name:entry.name})}>New version</button>}
     {entry&&toggle(entryUrl(space,entry.id),'favorite')}
    </div>}
    {kind==='team'&&!entry&&<p>Assign sources from the organization directory or create a team for this workspace. Team membership does not grant access.</p>}
    {entry?<Detail {...{entry,graph,board,space,pages,toggle}}/>:<>
     <input aria-label="Filter records" type="search" placeholder={kind==='team'?'Find a team…':kind?'Find a record…':'Find a source to save…'} value={filter} onChange={e=>search(e.target.value)}/>
     {!kind&&filter?graph.items.filter(i=>i.name.toLowerCase().includes(filter.toLowerCase())).slice(0,50).map(i=>item(i.url)):<>
      {!kind&&<h2>My records &amp; assigned reviews</h2>}
      {kind==='environment'&&<div className="eng-matrix"><table><thead><tr><th>Environment</th><th>Deployment</th><th>Health</th><th>Revision check</th><th>Last sync</th></tr></thead><tbody>
       {records.filter(e=>(e.name+' '+e.fields.Environment).toLowerCase().includes(filter.toLowerCase())).map(e=><tr key={e.id}>
        <td><a href={entryUrl(space,e.id)}>{e.fields.Environment} · {e.name}</a></td><td>{e.fields.Deployment}</td><td>{e.fields.Health}</td>
        <td>{!e.fields['Expected revision']?'Unspecified':e.fields.Deployment===e.fields['Expected revision']?'Matches':'Drift'}</td>
        <td>{e.sync?(e.sync.failed?'Failed · ':'')+new Date(e.sync.checked).toLocaleString():'Manual'}</td></tr>)}
      </tbody></table></div>}
      {kind==='requirement'&&<div className="eng-matrix"><table><thead><tr><th>Requirement</th>{records[0]&&Object.keys(traceCoverage(records[0],graph.index)).map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>
       {records.filter(e=>e.name.toLowerCase().includes(filter.toLowerCase())).map(e=><tr key={e.id}><td><a href={entryUrl(space,e.id)}>{e.name}</a></td>{Object.entries(traceCoverage(e,graph.index)).map(([key,v])=><td key={key} title={v}>{v?key==='Test'?v:'✓':'Missing'}</td>)}</tr>)}
      </tbody></table></div>}
      {!records.length&&<p>{kind==='team'?'No teams own sources in this workspace yet.':'No records yet.'}</p>}
      {records.filter(e=>e.name.toLowerCase().includes(filter.toLowerCase())).map(e=>e.kind==='team'?<div className="team-row" key={e.id}><TeamProfile team={e}/><a href={entryUrl(space,e.id)}>{e.fields['Directory ID']?'Organization team':'Workspace team'} · {e.links.length} sources →</a></div>:<a key={e.id} className="kh-entry"  href={entryUrl(space,e.id)}><strong>{e.name}</strong>{e.kind==='repo'?[e.fields.Provider,e.fields.Target,e.fields['Repository URL'],e.fields.Revision,e.fields['File path']].filter(Boolean).join(' · '):e.outdated?'Outdated':e.fields.Status||modules[e.kind][0]} · {e.links.length} links</a>)}
      {!kind&&<>
       {Object.entries({favorite:'Favorites',watch:'Watching',mention:'Mentions'}).map(([action,title])=><section key={action}><h2>{title}</h2>{board.personal.filter(p=>p.action===action).map(p=>item(p.target))}</section>)}
       <h2>Owned by my teams</h2>{[...owned].map(item)}
       <h2>Recently opened</h2>{recentSources(space,board.email).filter(url=>graph.index.has(url)).map(item)}
       <h2>Recently updated pages</h2>{recent.map(p=>item(pageUrl(space,p.id)))}
      </>}
     </>}
    </>}
   </>}
  </main>
 </div>;
}
export function Editor({canvas,entries,central,initial,space,graph,busy,cancel,save,csrf,sources}:{canvas?:{value:Input;set:(v:Input)=>void};entries:Entry[];central:boolean;initial:Input;csrf:string;sources:Board['sources'];space:string;graph:Graph;busy:boolean;cancel:()=>void;save:(input:Input)=>void}){
 const [local,setLocal]=useState(initial),[query,filter]=useState(''),[error,report]=useState('');
 const value=canvas?.value??local,set=canvas?.set??setLocal;
 const {kind,fields,links}=value;
 const sequenceProblem=kind==='sequence'?sequenceError(fields.Messages??'',links.length):undefined;
 const [repair,setRepair]=useState<string>();
 const unresolved=(initial as Entry).missing??[];
 function addLink(url:string){
  if(!repair){set({...value,links:[...links,url]});return;}
  const next=links.map(l=>l===repair?url:l);
  set({...value,links:next,fields:kind==='review'?{...fields,Status:'Draft'}:fields,repairs:[...(value.repairs??[]),{from:repair,to:url}]});
  setRepair(undefined);filter('');report('');
 }
 function removeLink(url:string){
  setRepair(undefined);
  const undo=value.repairs?.find(r=>r.to===url);
  if(undo){
   set({...value,links:links.map(l=>l===url?undo.from:l),repairs:value.repairs?.filter(r=>r!==undo)});
   return;
  }
  const next=links.filter(l=>l!==url);
  if(kind==='machine'){
   const machine=readMachine(fields.Definition);
   if(!machine)return;
   const index=links.indexOf(url);
   const used=machine.variables?.find(v=>v.source?.index===index);
   if(used){report('Change the source of '+used.name+' in Variables before removing this link.');return;}
   for(const v of machine.variables??[])if(v.source&&v.source.index>index)v.source.index--;
   for(const item of [...machine.states,...machine.transitions])
    item.refs=item.refs?.filter(i=>i!==index).map(i=>i>index?i-1:i);
   set({...value,links:next,fields:{Definition:JSON.stringify(machine)}});
  }else if(kind==='sequence'&&fields.Messages){
   const remapped=remapSequence(fields.Messages,links,next);
   if(!remapped){report('Edit and save messages using this participant before removing it.');return;}
   set({...value,links:next,fields:{...fields,Messages:remapped}});
  }else set({...value,links:next});
  report('');
 }
 const patch=(key:string,v:string)=>set({...value,fields:{...fields,[key]:v}});
 const choices=graph.items.filter(i=>!links.includes(i.url)&&i.url!==entryUrl(space,value.id??'')&&(kind!=='review'||['page','operation'].includes(i.kind)));
 async function load(file?:File){
  if(!file)return;
  try{
   if(file.size>2000000)throw Error('Choose a file under 2 MB.');
   const raw=parse(await file.text(),{maxAliasCount:0});
   set({...value,fields:importFields(kind,raw,fields)});report('');
  }catch(e){report((e as Error).message);}
 }
 const sourcePicker=!central&&<><h2>{kind==='sequence'?'Participants':kind==='path'?'Ordered steps':kind==='team'?'Owned sources':'Linked sources'}</h2>
  {links.map((url,i)=><div className="eng-row" key={url}>{i+1}. {graph.index.get(url)?.name??'Unresolved · '+url}
   {kind==='path'&&i>0&&<button type="button" onClick={()=>{const next=[...links];[next[i],next[i-1]]=[next[i-1],next[i]];set({...value,links:next});}}>Move up</button>}
   {unresolved.includes(url)&&<button type="button" onClick={()=>{setRepair(url);filter('');}}>Replace source</button>}
   <button type="button" onClick={()=>removeLink(url)}>{value.repairs?.some(r=>r.to===url)?'Undo replacement':'Remove'}</button></div>)}
  {repair&&<div role="status">Choose a replacement for {repair}. Review the new links before saving.<button type="button" onClick={()=>setRepair(undefined)}>Cancel replacement</button></div>}
  <SourceList items={choices} query={query} filter={filter} choose={addLink} action={repair?'Replace with':'+'}/></>;
 return <form id={canvas?'diagram-form':undefined} onSubmit={e=>{e.preventDefault();const result=recordInput.safeParse(value);if(!result.success){report(sequenceProblem?'':result.error.issues[0].message);e.currentTarget.querySelector('[data-sequence-help]')?.scrollIntoView({block:'nearest'});}else save(result.data);}}>
  <h2>{kind==='team'?central?'Organization team':fields['Directory ID']?'Assign workspace ownership':'Workspace team':modules[kind][0]}</h2>
  <label>Name<input dir="auto" required readOnly={!!fields['Directory ID']} maxLength={160} value={value.name} onChange={e=>set({...value,name:e.target.value})}/></label>
  {sources.filter(s=>s.kind===kind).map(s=><button type="button" key={s.name} onClick={async()=>{
   try{
    const result=await pageRequest<{fields:Input['fields']}>('/api/spaces/'+space+'/engineering/preview',csrf,{name:s.name,kind,fields});
    set({...value,fields:result.fields});report('');
   }catch(e){report((e as Error).message);}
  }}>Fetch preview · {s.name}</button>)}
  {kind==='repo'&&<RepositoryEditor fields={fields} set={fields=>set({...value,fields})}/>}
  {['event','repo','environment'].includes(kind)&&<label>Import {kind==='event'?'AsyncAPI':kind==='repo'?'a GitLab diff or GitHub commit (optional)':'Deployment, Application or pipeline'} · review before saving<input type="file" accept=".json,.yaml,.yml" onChange={e=>void load(e.target.files?.[0])}/></label>}
  {kind==='table'&&<TableMap {...{value,set,entries,space}} controlsOnly={!!canvas}/>}
  {kind==='sequence'&&<>
   {sequenceProblem&&<p role="status" data-sequence-help>{sequenceProblem}</p>}
   {sourcePicker}
  </>}
  {kind==='sequence'&&<MessageEditor names={links.map(l=>graph.index.get(l)?.name??'Unknown')} value={fields.Messages??''} set={v=>patch('Messages',v)}/>}
  {kind==='review'&&<small>Submit to another editor. Only that editor may approve your submission.</small>}
  {kind==='path'&&<small>Assign by email. Space owners can see completion totals for assigned learners. Assignment does not grant access.</small>}
  {!canvas&&kind==='sequence'&&fields.Messages&&links.length>=2&&<Sequence participants={links.map(l=>participant(graph,l))} value={fields.Messages}/>}
  {kind==='sequence'&&<small>Use numbered sources. Arrows → are written as -&gt; for calls, --&gt; for replies and -&gt;&gt; for events. Use Logic on the canvas for branches and groups. Text mode supports alt/else, opt, loop, par/and, break, critical/option, timeout and group. Close blocks with end. Use note or ref for annotations.</small>}
  {kind==='team'&&!fields['Directory ID']&&<TeamFields value={value} set={set}/>}
  {kind!=='repo'&&kind!=='team'&&modules[kind].slice(1).filter(k=>k!=='Layout'&&k!=='Definition').map(key=><label key={key}>{key}
   {key==='Status'?<select value={fields[key]} onChange={e=>patch(key,e.target.value)}>{statuses.map(s=><option key={s}>{s}</option>)}</select>:
    ['Constraints','Members','Messages','Schema','Summary','Columns','Changes','Instructions','Notes','Foreign keys','Acceptance criteria'].includes(key)?
     <textarea dir="auto" rows={4} placeholder={examples[key]} value={fields[key]??''} onChange={e=>patch(key,e.target.value)}/>:
     <input dir="auto" type={key==='Next review'?'date':key==='Reviewer'?'email':key.endsWith('URL')?'url':'text'} placeholder={examples[key]} value={fields[key]??''} onChange={e=>patch(key,e.target.value)}/>}
  </label>)}
  {kind!=='sequence'&&sourcePicker}
  {error&&<p role="alert">{error}</p>}
  <div className="kh-actions"><button disabled={busy}>{kind==='team'?fields['Directory ID']?'Save ownership':'Save team':kind==='table'?'Save table':kind==='sequence'?'Save sequence':kind==='machine'?'Save state machine':kind==='repo'?'Save repository link':'Save record'}</button><button type="button" onClick={cancel}>Cancel</button></div>
 </form>;
}
function Detail({entry,graph,board,space,pages,toggle}:{entry:Entry;graph:Graph;board:Board;space:string;pages:PageItem[];toggle:(url:string,action:string)=>React.ReactNode}){
 const [previous,compare]=useState('');
 const {kind,fields,links}=entry;
 const stepAction='done:'+entry.id;
 const completed=(url:string)=>board.personal.some(p=>p.target===url&&p.action===stepAction);
 const next=links.find(url=>!completed(url));
 const outdated=kind==='review'&&fields.Status!=='Deprecated'&&(pages.some(p=>links[0]?.startsWith(pageUrl(space,p.id))&&String(p.version)!==entry.versions[0])||fields['Next review']&&fields['Next review']<new Date().toISOString().slice(0,10));
 return <>
  <small>Revision {entry.revision} · {entry.author} · {new Date(entry.updated).toLocaleString()}</small>
  {['repo','requirement','environment'].includes(kind)&&<small>Record ID · {entry.id}{entry.sync&&' · '+(entry.sync.failed?'Refresh failed':'Checked')+' '+new Date(entry.sync.checked).toLocaleString()}</small>}
  {kind==='environment'&&fields['Expected revision']&&<p role="status">{fields.Deployment===fields['Expected revision']?'Deployment matches expected revision':'Check deployment · revision differs'}</p>}
  {!!entry.missing?.length&&<p role="alert">Source missing or ambiguous. {kind==='release'?'Frozen content is preserved.':'Review and repair the source links.'}</p>}
  {entry.activity?.length&&<details><summary>{kind==='review'?'Review history':kind==='repo'?'Revision history':'Deployment history'} ({entry.activity.length})</summary>{entry.activity.slice().reverse().map((a,i)=><p key={i}>{a.status} · {a.version} · {a.by} · {new Date(a.at).toLocaleString()}</p>)}</details>}
  {outdated&&<p role="status">Outdated · review the current version.</p>}
  {kind==='repo'&&<div className="kh-actions">{fields['Merge request URL']&&URL.parse(fields['Merge request URL'])?.protocol==='https:'&&<a href={fields['Merge request URL']} target="_blank" rel="noreferrer">Open merge request ↗</a>}{repositoryLinks(fields).map(l=><a key={l.name} href={l.url} target="_blank" rel="noreferrer">{l.name} ↗</a>)}</div>}
  {kind==='table'&&<div className="eng-erd">
   {[entry,...board.entries.filter(e=>e.kind==='table'&&(links.includes(entryUrl(space,e.id))||e.links.includes(entryUrl(space,entry.id))))].map(e=><section key={e.id}>
    <a href={entryUrl(space,e.id)}>{[e.fields.Database,e.fields.Schema,e.name].filter(Boolean).join('.')}</a>
    {dictionary(e,[]).columns.map(([name,type,...constraints],i)=><div key={i}><strong>{name}</strong> {type} <small>{constraints.join(' ')}</small></div>)}
    {dictionary(e,board.entries.filter(t=>t.kind==='table'&&e.links.includes(entryUrl(space,t.id)))).relations.map(({line,label,target},i)=>target?<a key={i} href={entryUrl(space,target)}>↗ {label}</a>:<small key={i}>Check reference · {line}</small>)}
   </section>)}
  </div>}
  {kind==='release'&&<><h2>Release notes</h2><select aria-label="Compare release" value={previous} onChange={e=>compare(e.target.value)}><option value="">All changes</option>{board.entries.filter(e=>e.kind==='release'&&e.id!==entry.id).map(e=><option key={e.id} value={e.id}>{e.name} {e.fields.Version}</option>)}</select>
   <a download="release-notes.txt" href={'data:text/plain;charset=utf-8,'+encodeURIComponent(releaseNotes(entry,graph.index,board.entries.find(e=>e.id===previous)))}>Download notes</a>
   <ReleaseComparison space={space} entry={entry} prior={board.entries.find(e=>e.id===previous)}/>
   <pre>{releaseNotes(entry,graph.index,board.entries.find(e=>e.id===previous))}</pre></>}
  {kind==='event'&&<><h2>Channel versions</h2>{board.entries.filter(e=>e.kind==='event'&&e.fields.Channel===fields.Channel&&e.fields.Broker===fields.Broker).map(e=><a key={e.id} href={entryUrl(space,e.id)}>{e.fields.Version||'Unversioned'} · {e.id===entry.id?'Current selection':e.fields.Schema===fields.Schema?'Same schema':'Schema differs'}</a>)}</>}
  {kind==='event'&&<><select aria-label="Compare event schema" value={previous} onChange={e=>compare(e.target.value)}><option value="">Check for breaking changes against…</option>{board.entries.filter(e=>e.id!==entry.id&&e.kind==='event'&&e.fields.Channel===fields.Channel&&e.fields.Broker===fields.Broker).map(e=><option key={e.id} value={e.id}>{e.name} · {e.fields.Version}</option>)}</select>
   {previous&&<pre>{schemaChanges(board.entries.find(e=>e.id===previous)?.fields.Schema??'',fields.Schema).join('\n')||'No structural risks detected. Verify consumer behavior.'}</pre>}</>}
  {kind==='requirement'&&<><p>{requirementGaps(entry,graph.index).join(' · ')||'All checks covered'}</p><h2>Traceability</h2><dl>{Object.entries(traceCoverage(entry,graph.index)).map(([key,v])=><div key={key}><dt>{key}</dt><dd>{v||'Missing'}</dd></div>)}</dl></>}
  {kind==='path'&&board.personal.some(p=>(p.action==='legacy'||p.action==='done')&&links.includes(p.target))&&<p role="status">Earlier progress has no unique path. Confirm completed steps here.</p>}
  {kind==='path'&&board.progress?.[entry.id]&&<><h2>Assigned learners</h2>{board.progress[entry.id].map(p=><div key={p.email}>{p.email} · {p.done}/{links.length}<progress value={p.done} max={links.length}/></div>)}</>}
  {kind==='path'&&<><progress max={links.length} value={links.filter(completed).length}/><small>{links.filter(completed).length} / {links.length} completed</small>{next&&entry.missing?.includes(next)?<strong>Step unavailable</strong>:next?<a href={next}>Continue · {graph.index.get(next)?.name} →</a>:<strong>Path completed</strong>}</>}
  {kind==='team'&&<TeamProfile team={entry}/>}
  {kind!=='team'&&Object.entries(fields).filter(([k,v])=>v&&!['Layout','Definition','Directory ID'].includes(k)).map(([key,v])=><section key={key}><h2>{key}</h2>{key.endsWith('URL')?<a href={v} target="_blank" rel="noreferrer">{v} ↗</a>:<pre dir="auto">{v}</pre>}</section>)}
  <h2>{kind==='team'?'Owned sources':kind==='path'?'Steps':'Linked sources'}</h2>
  {links.map((url,i)=><div key={url} className="eng-row">{entry.missing?.includes(url)?<span>{i+1}. Unresolved · {entry.names?.[i]??url}</span>:<><a href={url}>{i+1}. {graph.index.get(url)?.name} · {graph.index.get(url)?.kind}</a>{kind==='path'&&toggle(url,stepAction)}</>}</div>)}
  {graph.edges.filter(e=>e.to===entryUrl(space,entry.id)).map(e=><a key={e.from} href={e.from}>{e.label} ← {graph.index.get(e.from)?.name}</a>)}
 </>;
}
export function participant(graph:Graph,url:string):KnowledgeItem{
 return graph.index.get(url)??{url,name:'Unresolved',kind:'missing',detail:''};
}
export function Sequence({participants,value}:{participants:KnowledgeItem[];value:string}){
 const rows=messages(value),x=(n:number)=>n*180-90,h=rows.length*60+70;
 return <div style={{overflow:'auto'}}><svg width={participants.length*180} height={h} role="img" aria-label="Sequence diagram">
  {participants.map((p,i)=><g key={p.url}><text x={x(i+1)} y="23" textAnchor="middle">{p.name.slice(0,18)}</text><line x1={x(i+1)} x2={x(i+1)} y1="34" y2={h} stroke="#aaa" strokeDasharray="4 4"/></g>)}
  {rows.map((m,i)=>{
   if(!m)return null;
   const a=x(m.from),b=x(m.to),y=76+i*60,d=a<b?1:-1;
   if(m.type==='group')return <g key={i}><rect x="2" width={participants.length*180-4} y={y-22} height="32" fill="#f3e7cc"/><text x="12" y={y}>{m.label}</text></g>;
   if(a===b)return <g key={i}><text x={a} y={y-10} textAnchor="middle" fontSize="13">{m.label}</text><path d={'M'+a+' '+y+' h48 v20 h-48 l8 -5 m-8 5 l8 5'} fill="none" stroke="currentColor"/></g>;
   return <g key={i}><text x={(a+b)/2} y={y-10} textAnchor="middle" fontSize="13">{m.label}</text>
    <path d={'M'+a+' '+y+' H'+b} stroke="currentColor" strokeDasharray={m.type==='-->'?'6 4':undefined}/>
    <path d={'M'+(b-d*9)+' '+(y-5)+' L'+b+' '+y+' l'+(-d*9)+' 5'} stroke="currentColor" fill={m.type==='->>'?'none':'currentColor'}/></g>;
  })}
 </svg></div>;
}
