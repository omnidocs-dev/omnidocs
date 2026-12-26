import {TimelineButton} from './time-machine/TimelineButton';
import {ReleaseBadge} from './ReleaseBadge';
import {recentSources} from './recent-sources';
import {entryUrl,type Board} from '../shared/engineering';
import {apiOperations} from '../shared/reference';
import {Outline} from './PageOutline';
import {JiraProvider,JiraAccountButton,JiraLinks} from './Jira';
import {useLivePage} from './useLivePage';
import {ModelContext,type LiveModel} from './LiveDiagram';
import {readLayoutState} from '../shared/layout-state';
import {KnowledgeSearch} from './KnowledgeSearch';
import {WorkspaceInbox} from './WorkspaceInbox';
import {usePageDraft} from './usePageDraft';
import {draftKey} from '../shared/pages';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,BookOpen,ChatCircleText,ClockCounterClockwise,FileText,LinkSimple,LockSimple,Plus,SidebarSimple,X} from '@phosphor-icons/react';
import type {Editor,JSONContent} from '@tiptap/core';
import {compileModel,type SourceFile} from '../shared/model';
import {canWrite,pageBase,pageUrl,modelUrl,type PageTree,type PageItem,type PageData,type Anchor} from '../shared/pages';
import {pageRequest} from './page-client';
import {PageEditor,locateQuote,type LinkOption} from './PageEditor';
import {Discussion,Permissions,Versions} from './PagePanels';
import {InlineComments} from './InlineComments';
import './pages.css';

type Panel='comments'|'access'|'history'|'links'|null;
type Props={space:string;name:string;csrf:string;route:string[];sidebar:boolean;toggleTree:()=>void};
function blank(target?:LinkOption):JSONContent{
 return {type:'doc',content:[{type:'heading',attrs:{level:1}}, {type:'paragraph'},
  ...target?[{type:'paragraph',content:[{type:'text',text:target.label,marks:[{type:'link',attrs:{href:target.href}}]}]}]:[]]};
}

export default function Pages({space,name,csrf,route,sidebar,toggleTree}:Props){
 const [tree,setTree]=useState<PageTree>(),[model,setModel]=useState<LinkOption[]>([]),[error,report]=useState(''),[rev,refresh]=useState(0);
 const [live,setLive]=useState<LiveModel|null>(null);
 const [loaded,setLoaded]=useState(false);
 const url='/api/spaces/'+space+'/pages',id=route[0]??'',creating=id==='new';
 const [board,setBoard]=useState<Board>();
 useEffect(()=>{
  let active=true;
  setBoard(undefined);
  if(id&&!creating&&tree)pageRequest<Board>('/api/spaces/'+space+'/engineering').then(b=>{if(active){setBoard(b);if(tree?.pages.some(p=>p.id===id&&!p.archived))recentSources(space,b.email,pageUrl(space,id));}}).catch(()=>{});
  return ()=>{active=false;};
 },[space,id,creating,rev,tree]);
 useEffect(()=>{
  let active=true;
  let last='';
  function load(){
  if(document.hidden&&last)return;
  pageRequest<{files:SourceFile[];revision:string}>('/api/spaces/'+space+'/workspace').then(data=>{
   if(!active)return;
   if(last&&data.revision===last)return;
   last=data.revision;
   const graph=compileModel(data.files);
   setLive({model:graph,layout:readLayoutState(data.files),space});
   setModel([...graph.views.map(v=>({label:v.name,group:'View',href:modelUrl(space,'view',v.id)})),
    ...graph.relations.map(r=>({label:r.label,group:'Connection',href:modelUrl(space,'relation',r.id)})),
    ...graph.entities.map(e=>({label:e.name,group:e.kind==='code'?'L4 · Code · '+(e.properties['omnidocs.type']??'element'):e.kind,href:modelUrl(space,'entity',e.id)}))]);
  }).catch(e=>{if(active)report(e.message);}).finally(()=>{if(active)setLoaded(true);});
  }
  load();
  const timer=setInterval(load,30000);
  return ()=>{active=false;clearInterval(timer);};
 },[space]);
 useEffect(()=>{
  let active=true;
  pageRequest<PageTree>(url).then(data=>{if(active)setTree(data);}).catch(e=>{if(active){setTree(undefined);report(e.message);}});
  return ()=>{active=false;};
 },[url,rev]);
 const pages=tree?.pages??[],current=pages.find(p=>p.id===id);
 const parent=creating&&route[1]!=='root'?route[1]:current?.parent;
 const ancestor=pages.find(p=>p.id===parent);
 const path=[];
 for(let item=ancestor;item;item=pages.find(p=>p.id===item?.parent))path.unshift(item);
 const links=[...pages.filter(p=>!p.archived&&p.id!==id).map(p=>({label:p.title,group:'Page',href:pageUrl(space,p.id)})),...model];
 const target=(creating||route[1]==='connect')&&route[2]&&model.find(m=>m.href.endsWith('/'+route[2]+'/'+route[3]));
 const allowed=parent?ancestor&&!ancestor.archived&&canWrite(ancestor.role):tree&&canWrite(tree.rootRole);
 return <JiraProvider key={space} space={space}><div className="pg-shell">
  <header><button aria-label="Toggle page tree" aria-expanded={sidebar} onClick={toggleTree}><SidebarSimple size={22}/></button>
   <a href={'#/space/'+space}><ArrowLeft/> {name}</a><ReleaseBadge space={space}/>
   <a href={pageBase(space)}>Pages</a>{!creating&&<TimelineButton space={space} initial="page" focus={id||undefined} title={current?.title||'Pages'}/>}{path.map(p=><a key={p.id} href={pageUrl(space,p.id)}>/ {p.title}</a>)}
   <a href={'#/space/'+space+'/knowledge'}>Catalog</a>
   <a href={'#/space/'+space+'/knowledge/work'}>My workspace</a>
   {current&&board?.entries.filter(e=>e.links.includes(pageUrl(space,id))&&(e.kind==='team'||e.kind==='review')).map(e=><a key={e.id} href={entryUrl(space,e.id)}>{e.kind==='team'?'Owner · '+e.name:e.outdated?'Outdated':e.fields.Status}</a>)}
   <JiraAccountButton/><KnowledgeSearch space={{id:space,name}}/><WorkspaceInbox csrf={csrf}/>
  </header>
  <div className="pg-grid">
   {tree&&sidebar&&<Outline pages={pages} space={space} current={id} root={canWrite(tree.rootRole)}/>}
   {error&&<button role="alert" onClick={()=>report('')}>{error} ×</button>}
   {tree&&(!id?<main className="pg-index">
    <BookOpen size={52} weight="duotone"/><h1>Workspace pages</h1>
    <p>Write a guide, record a decision or connect a runbook to your architecture.</p>
    {canWrite(tree.rootRole)&&<a className="pg-primary" href={pageUrl(space,'new')}><Plus/> New page</a>}
    {pages.filter(p=>!p.parent).map(p=><a key={p.id} href={pageUrl(space,p.id)}><FileText/> {p.archived?'Archived · ':''}{p.title}</a>)}
   </main>:route[2]&&!loaded?<main className="pg-index">Opening model…</main>:creating&&allowed||current?
    <ModelContext.Provider value={live}><Document key={route.join('/')+':'+rev} {...{url,space,csrf,links,pages,current}} parent={parent??null} startEditing={route[1]==='edit'} target={target||undefined} operation={route[1]==='operation'?route[2]:undefined} operationRow={route[4]?Number(route[4]):undefined} operationIndex={Number(route[3])} initialThread={route[1]==='thread'?route[2]:undefined} refresh={()=>refresh(n=>n+1)}/></ModelContext.Provider>
    :<main className="pg-index">This page is unavailable.</main>)}
  </div>
 </div></JiraProvider>;
}

function Document({url,space,csrf,links,pages,current,parent,target,startEditing,initialThread,operation,operationRow,operationIndex,refresh}:{
 url:string;space:string;csrf:string;links:LinkOption[];pages:PageItem[];current?:PageItem;parent:string|null;target?:LinkOption;startEditing:boolean;initialThread?:string;operation?:string;operationIndex:number;operationRow?:number;refresh:()=>void;
}){
 const endpoint=url+(current?'/'+current.id:'');
 const connecting=!!current&&!!target&&canWrite(current.role)&&!current.archived;
 const autoEdit=startEditing&&!!current&&canWrite(current.role)&&!current.archived;
 const [data,setData]=useState<PageData>(),[editing,edit]=useState(!current||connecting||autoEdit),[dirty,mark]=useState(connecting),[busy,setBusy]=useState(false);
 const [inline,setInline]=useState<Anchor|null>(null);
 const [commentRevision,updateComments]=useState(0);
 const [panel,setPanel]=useState<Panel>(initialThread?'comments':null),[thread,setThread]=useState(initialThread??''),[selection,select]=useState<Anchor|null>(null);
 const [error,report]=useState(''),[draft,setDraft]=useState<JSONContent>(),[copied,copy]=useState(false);
 const [editor,setEditor]=useState<Editor|null>(null);
 useEffect(()=>{
  if(!editor||!operation||editing)return;
  const frame=requestAnimationFrame(()=>{
   if(editor.isDestroyed)return;
   const matches=apiOperations(editor.getJSON(),space).filter(o=>encodeURIComponent(o.heading)===operation);
   const op=matches.find(o=>o.index===operationIndex&&o.row===operationRow)??(matches.length===1?matches[0]:undefined);
   const block=op&&editor.view.dom.children[op.index];
   const heading=op?.row===undefined?block:block?.querySelectorAll('tr')[op.row];
   if(heading)heading.scrollIntoView({block:'center'});
   else report('This operation has moved or is no longer available.');
  });
  return ()=>cancelAnimationFrame(frame);
 },[editor,operation,operationRow,operationIndex,editing]);
 const leaving=useRef(false);
 const initial=useMemo(()=>blank(target),[target]);
 const version=data?.versions[0].version;
 const live=useLivePage(endpoint+'/live?base='+version,csrf,editor);
 async function together(){
  setBusy(true);report('');
  try{
   await live.join();setDraft(undefined);edit(true);select(null);setPanel(null);mark(false);
  }catch(e){report((e as Error).message);}
  finally{setBusy(false);}
 }
 const canEdit=current&&!current.archived&&canWrite(current.role);
 const writing=usePageDraft({url:url+'/writing/'+draftKey(current?.id,parent),csrf,
  enabled:!current||!current.archived&&current.role!=='viewer',editing:editing&&!live.session,editor,base:version??0,busy});
 const [stale,confirmBase]=useState(false);
 const saved=writing.draft;
 const connectingContent=connecting&&data?{...data.content,content:[...(saved?.content??data.content).content??[],...initial.content!.slice(2)]}:undefined;
 const changedBase=saved&&saved.base!==(version??0)&&!stale;
 const changed=live.session?live.pending:dirty&&(!saved||writing.pending||connecting);
 const change=()=>{mark(true);writing.change();};
 function resume(){
  if(changedBase&&!confirm('This draft predates the latest version. Check the current page before continuing. Publishing will replace its content. Continue?'))return;
  confirmBase(true);
  setDraft(saved?.content);edit(true);select(null);setPanel(null);mark(!!saved);
 }
 async function discard(){
  if(!confirm('Delete your private draft and discard unsaved changes?'))return;
  setBusy(true);
  try{
   await writing.discard();mark(false);setDraft(undefined);
   leaving.current=connecting||!current;
   if(connecting)location.hash=here;
   else if(current)edit(false);
   else location.hash=parent?pageUrl(space,parent):pageBase(space);
  }catch(e){report((e as Error).message);}
  finally{setBusy(false);}
 }
 async function toggleWatch(){
  if(!data)return;
  setBusy(true);
  try{await pageRequest(endpoint+'/watch',csrf,{enabled:!data.watching});setData({...data,watching:!data.watching});}
  catch(e){report((e as Error).message);}
  finally{setBusy(false);}
 }
 const here=pageUrl(space,current?.id??'');
 const [excerpts,setExcerpts]=useState<Record<string,string>>({});
 useEffect(()=>{
  if(panel!=='links')return;
  let active=true;
  pageRequest<Record<string,string>>(endpoint+'/backlinks').then(result=>{if(active)setExcerpts(result);}).catch(e=>{if(active)report(e.message);});
  return ()=>{active=false;};
 },[panel,endpoint]);
 const backlinks=pages.filter(p=>!p.archived&&p.refs.includes(here));
 useEffect(()=>{
  if(!current)return;
  let active=true;
  pageRequest<PageData>(endpoint).then(result=>{if(!active)return;

   setData(result);
  }).catch(e=>{if(active)report(e.message);});
  return ()=>{active=false;};
 },[endpoint]);
 useEffect(()=>{
  if(!changed)return;
  function warn(e:BeforeUnloadEvent){e.preventDefault();e.returnValue=true;}
  function leave(e:Event){
   if(!leaving.current&&!confirm('Discard unsaved edits?')){
    e.preventDefault();
   }
  }
  window.addEventListener('beforeunload',warn);window.addEventListener('omnidocs:before-route',leave);
  return ()=>{window.removeEventListener('beforeunload',warn);window.removeEventListener('omnidocs:before-route',leave);};
 },[changed]);
 async function submit(action:string,body:unknown){
  if(busy)return;
  setBusy(true);report('');
  try{
   const result=await pageRequest<{id:string}>(endpoint+action,csrf,body);
   if(action==='/comments'||action==='/resolve'){
    const latest=await pageRequest<PageData>(endpoint);
    if(latest.versions[0].version!==version){refresh();return;}
    setData(latest);setInline(null);select(null);
    const root=latest.comments.find(c=>c.id===result.id);
    setThread(root?.reply??root?.id??'');
    updateComments(n=>n+1);setBusy(false);return;
   }
   mark(false);
   if(autoEdit&&action==='/save'){
    leaving.current=true;
    location.replace(pageUrl(space,result.id));
   }
   if(!current||connecting&&action==='/save'){
    leaving.current=true;
    location.hash=pageUrl(space,result.id);
    if(connecting)return;
   }
   refresh();
  }catch(e){report((e as Error).message);setBusy(false);}
 }
 function save(){
  if(!editor?.isEditable||busy||writing.saving||!writing.ready)return;
  if(live.session){
   if(live.ready())void submit('/save',{version,liveSeq:live.seq});
   return;
  }
  if(changedBase&&!confirm('This draft predates the current page. Publish it over the current version?'))return;
  const content=editor.getJSON();
  if(new Blob([JSON.stringify(content)]).size>1950000)return report('Page too large. Reduce embedded images to fit under 2 MB.');
  void submit(current?'/save':'',{...(current?{version}:{parent}),content,draftRevision:writing.revision});
 }
 function openThread(id:string){
  setInline(null);select(null);setThread(id);setPanel('comments');
 }
 function toggle(next:Panel){setThread('');setInline(null);setPanel(panel===next?null:next);}
 const active=!!current&&!!data&&!editing;
 return <>
  <main className="pg-main" onKeyDown={e=>{if(editing&&(e.metaKey||e.ctrlKey)&&e.key==='s'){e.preventDefault();save();}}}>
   <div className="pg-actions">
    {live.session?<>
     <small role="status">{live.error?'Sync paused':live.pending?'Syncing…':'Shared with page editors · Synced'}</small>
     <button disabled={busy} onClick={()=>{
      if(live.pending&&!confirm('Leave without syncing your latest edits?'))return;
      live.leave();edit(false);mark(false);
     }}>Leave shared draft</button>
     <button className="pg-primary" disabled={busy||!live.seq||live.pending||!!live.error} onClick={save}>Publish shared draft</button>
    </>:editing?<><small role="status">{writing.saving?'Saving private draft…':writing.pending?'Unsaved changes':saved?'Private draft saved · '+new Date(Number(saved.updated)).toLocaleTimeString():connecting?'Link added at the end. Save to connect.':'Start with a title (H1)'}</small>
     {saved&&<button disabled={busy||writing.saving} onClick={discard}>Discard draft</button>}
     <button disabled={busy||writing.saving} onClick={()=>{
      if(changed&&!confirm('Leave without saving recent changes?'))return;
      mark(false);setDraft(undefined);leaving.current=connecting||!current;
      if(connecting)location.hash=here;else if(current)edit(false);else location.hash=parent?pageUrl(space,parent):pageBase(space);
     }}>{saved?'Close draft':'Cancel'}</button>
     <button className="pg-primary" disabled={busy||writing.saving||!writing.ready} onClick={save}>Save page</button></>:active&&<>
     <small>{current.archived?'Archived':current.role} · v{version}</small>
     <button title="Copy page URL" onClick={()=>navigator.clipboard.writeText(location.href).then(()=>copy(true)).catch(()=>report(location.href))}>{copied?'Copied':'Copy link'}</button>
     {!current.archived&&<button disabled={busy} aria-pressed={data.watching} onClick={toggleWatch}>{data.watching?'Watching':'Watch'}</button>}
     <button onClick={()=>toggle('links')}><LinkSimple/>Links</button>
     <button onClick={()=>toggle('comments')}><ChatCircleText/>Comments ({data.comments.length})</button>
     <button onClick={()=>toggle('history')}><ClockCounterClockwise/>History</button>
     {current.policy&&<button onClick={()=>toggle('access')}><LockSimple/>Access</button>}
     {canEdit&&<button disabled={busy||!writing.ready} title="Open a shared draft visible to page editors" onClick={together}>Edit together</button>}
     {canEdit&&<button className="pg-primary" disabled={!writing.ready||busy} onClick={resume}>{saved?'Resume draft':'Edit'}</button>}
    </>}
   </div>
   {error&&<button role="alert" onClick={()=>report('')}>{error} ×</button>}
   {writing.error&&<p role="alert">{writing.error} {writing.ready?<button onClick={writing.retry}>Retry draft save</button>:<button onClick={refresh}>Reload</button>}</p>}
   {live.session&&live.error&&<p role="alert">{live.error} <button onClick={live.retry}>Retry sync</button></p>}
   {!live.session&&changedBase&&<p role="alert">Your private draft is based on v{saved.base}. This page is now v{version}.</p>}
   <div className="pg-paper">
    {(!current||data)&&(!editing||writing.ready)&&<PageEditor focusEnd={autoEdit} members={writing.members} key={String(editing)+commentRevision} content={live.session?.content??draft??connectingContent??(autoEdit&&editing?saved?.content:undefined)??data?.content??saved?.content??initial} editing={editing} comments={data?.comments??[]} links={links}
     onReady={ed=>{live.attach(ed);setEditor(ed);}} onDirty={live.session?()=>{}:change} onSelect={select} onThread={openThread} report={report}/>}
    {active&&<InlineComments editor={editor} comments={data.comments}
     selection={!panel&&current.role!=='viewer'&&!current.archived?selection:null}
     inline={panel==='comments'?inline:null} thread={panel==='comments'?thread:''}
     onOpen={openThread} onCompose={anchor=>{setThread('');select(null);setInline(anchor);setPanel('comments');}}/>}
    {active&&<div className="pg-children">
     {pages.filter(p=>p.parent===current.id&&!p.archived).map(p=><a key={p.id} href={pageUrl(space,p.id)}><FileText/>{p.title}</a>)}
     {canEdit&&<a href={pageUrl(space,'new/'+current.id)}><Plus/> Add child page</a>}
    </div>}
   </div>
  </main>
  {panel&&active&&<aside className={panel==='comments'?'pg-panel pg-comments':'pg-panel'}>
   <button className="pg-close" aria-label="Close panel" onClick={()=>toggle(null)}><X/></button>
   <fieldset disabled={busy}>
    {panel==='comments'&&<Discussion members={writing.members} key={commentRevision} initial={inline} onAnchor={setInline} data={data} page={{...current,version:version!}} selection={selection} thread={thread} submit={(action,body)=>void submit('/'+action,body)} focus={anchor=>{
     const ed=editor;if(!ed)return;
     const found=locateQuote(ed.state.doc,anchor);
     if(!found)return report('This quote has changed. See the original version in History.');
     ed.chain().setTextSelection(found).scrollIntoView().run();if(innerWidth<=760)setPanel(null);
    }}/>}
    {panel==='history'&&<Versions url={endpoint} versions={data.versions} pin={current.policy?async(revision,pinned)=>{
     await pageRequest(endpoint+'/pins',csrf,{revision,pinned});
     setData(prev=>prev&&{...prev,versions:prev.versions.map(v=>v.version===revision?{...v,pinned}:v)});
    }:undefined} restore={canEdit?content=>{if(saved&&!confirm('Replace your private draft with this version?'))return;setDraft(content);change();edit(true);setPanel(null);}:undefined}/>}
    {panel==='access'&&current.policy&&<Permissions page={current} pages={pages} submit={(action,body)=>void submit('/'+action,body)}/>}
    {panel==='links'&&<><h2>Links from here</h2>
     {links.filter(l=>current.refs.includes(l.href)).map(l=><a key={l.href} href={l.href}>{l.group} · {l.label}</a>)}
     <JiraLinks refs={current.refs}/>
     <h2>Backlinks</h2>{backlinks.map(p=><a key={p.id} href={pageUrl(space,p.id)}><b>{p.title} · v{p.version}</b><small dir="auto">{excerpts[p.id]}</small></a>)}
     {!backlinks.length&&<p>No other visible pages link here yet.</p>}
    </>}
   </fieldset>
  </aside>}
 </>;
}
