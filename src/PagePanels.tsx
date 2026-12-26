import {PageDirection} from './pageDirection';
import {useEffect,useState} from 'react';
import {diffWordsWithSpace} from 'diff';
import type {JSONContent} from '@tiptap/core';
import {EditorContent,useEditor} from '@tiptap/react';
import {pageExtensions} from '../shared/page-schema';
import {canWrite,type PageMember,type PageItem,type PageData,type Anchor,type PageVersion} from '../shared/pages';
import {pageRequest} from './page-client';

type Submit=(action:string,data:unknown)=>void;
const date=(v:number)=>new Date(Number(v)).toLocaleString();

export function Discussion({members,initial:anchor,onAnchor:setAnchor,data,page,selection,focus,submit,thread}:{members:PageMember[];initial:Anchor|null;onAnchor:(value:Anchor|null)=>void;data:PageData;page:PageItem;selection:Anchor|null;focus:(a:Anchor)=>void;submit:Submit;thread:string}){
 const [reply,setReply]=useState(''),[body,setBody]=useState('');
 const [tagged,tag]=useState<PageMember[]>([]);
 const query=body.match(/(?:^|\s)@([^\s@]*)$/u)?.[1];
 const writable=!page.archived&&page.role!=='viewer';
 useEffect(()=>{if(thread)document.getElementById('thread-'+thread)?.scrollIntoView({block:'nearest'});},[thread]);
 return <>
  <h2>Comments</h2>
  {writable&&<form onSubmit={event=>{event.preventDefault();submit('comments',{body,mentions:tagged.filter(m=>body.includes('@'+m.name)).map(m=>m.id),version:page.version,anchor,reply:reply||null});}}>
   {!anchor&&!reply&&<button type="button" className="pg-quote" disabled={!selection} onMouseDown={e=>e.preventDefault()} onClick={()=>setAnchor(selection)}>{selection?'Comment on selected text':'Select text for an inline comment'}</button>}
   {(anchor||reply)&&<button type="button" className="pg-quote" onClick={()=>{setAnchor(null);setReply('');}}>× {anchor?.quote||'Replying to thread'}</button>}
   <textarea autoFocus={!!anchor} aria-label="Comment" value={body} onChange={event=>setBody(event.target.value)} placeholder={anchor?'Comment on selection…':reply?'Write a reply…':'Comment on page…'} required maxLength={5000}/>
   {members.length>0&&<small>Type @ to mention a member.</small>}
   {query!==undefined&&<div className="pg-people">{members.filter(m=>m.name.toLowerCase().includes(query.toLowerCase())).map(m=>
    <button type="button" key={m.id} onClick={()=>{
     setBody(body.slice(0,-query.length-1)+'@'+m.name+' ');
     if(!tagged.some(v=>v.id===m.id))tag([...tagged,m]);
     document.querySelector<HTMLTextAreaElement>('.pg-comments textarea')?.focus();
    }}>@{m.name}</button>)}</div>}
   <button className="pg-primary" disabled={!body.trim()}>Post comment</button>
  </form>}
  {!data.comments.length&&<p>No comments yet.</p>}
  {data.comments.filter(c=>!c.reply).map(c=><article className={thread===c.id?'pg-current':''} key={c.id} id={'thread-'+c.id}>
   <strong>{c.author}</strong><small>v{c.version} · {date(c.created)} {c.resolved?'· Resolved':''}</small>
   {c.anchor&&<button className="pg-quote" onClick={()=>focus(c.anchor!)}>“{c.anchor.quote}”</button>}
   <p dir="auto">{c.body}</p>
   {data.comments.filter(r=>r.reply===c.id).map(r=><blockquote key={r.id}><strong>{r.author}</strong><small>{date(r.created)}</small><p dir="auto">{r.body}</p></blockquote>)}
   {writable&&<button onClick={()=>{setReply(c.id);setAnchor(null);document.querySelector<HTMLTextAreaElement>('.pg-panel textarea')?.focus();}}>Reply</button>}
   {canWrite(page.role)&&!page.archived&&<button onClick={()=>submit('resolve',{id:c.id,resolved:!c.resolved})}>{c.resolved?'Reopen':'Resolve'}</button>}
  </article>)}
 </>;
}

export function Permissions({page,pages,submit}:{page:PageItem;pages:PageItem[];submit:Submit}){
 const [policy,setPolicy]=useState(page.policy!),[parent,setParent]=useState(page.parent??'');
 const ancestor=pages.find(p=>p.id===page.parent);
 return <>
  <h2>Page access</h2>
  <p>Workspace owners always have access. Rules apply to existing members who can open the parent.</p>
  <form onSubmit={event=>{event.preventDefault();submit('manage',{action:'policy',policy});}}>
   <label><input type="checkbox" checked={policy.inherit} onChange={e=>setPolicy({...policy,inherit:e.target.checked})}/> Inherit from {ancestor?.title??'workspace'}</label>
   <small>{policy.inherit?'Overrides below replace inherited roles.':'Only owners and members listed below can access this branch.'}</small>
   {policy.rules.map((r,i)=><div className="pg-rule" key={i}>
    <input required type="email" placeholder="Member email" aria-label="Member email" value={r.email} onChange={e=>setPolicy({...policy,rules:policy.rules.map((v,j)=>j===i?{...v,email:e.target.value}:v)})}/>
    <select aria-label="Page permission" value={r.role} onChange={e=>setPolicy({...policy,rules:policy.rules.map((v,j)=>j===i?{...v,role:e.target.value as typeof r.role}:v)})}>
     <option value="editor">Edit</option><option value="commenter">Comment</option><option value="viewer">View</option><option value="none">No access</option>
    </select>
    <button type="button" aria-label="Remove rule" onClick={()=>setPolicy({...policy,rules:policy.rules.filter((_,j)=>i!==j)})}>×</button>
   </div>)}
   <button type="button" onClick={()=>setPolicy({...policy,rules:[...policy.rules,{email:'',role:'viewer'}]})}>+ Add override</button>
   <button className="pg-primary">Save permissions</button>
  </form>
  <h2>Move branch</h2>
  <p>Inherited access changes with the destination.</p>
  <select value={parent} aria-label="New parent" onChange={e=>setParent(e.target.value)}>
   <option value="">Workspace root</option>
   {pages.filter(p=>p.id!==page.id&&!p.archived).map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
  </select>
  <button disabled={parent===(page.parent??'')} onClick={()=>submit('manage',{action:'move',parent:parent||null})}>Move page and children</button>
  {(!ancestor?.archived)&&<button onClick={()=>{if(confirm(page.archived?'Restore this branch?':'Archive this page and hide its branch from members?'))submit('manage',{action:'archive',archived:!page.archived});}}>{page.archived?'Restore branch':'Archive branch'}</button>}
 </>;
}

function plain(node:JSONContent):string{
 if(node.type==='mention')return '@'+node.attrs?.label;
 if(node.type==='image')return '[Image: '+node.attrs?.alt+']';
 if(node.type==='hardBreak')return '\n';
 return node.text??(node.content??[]).map(plain).join(node.type==='paragraph'||node.type==='heading'?'':'\n');
}
function changes(a:JSONContent,b:JSONContent){
 const left=plain(a),right=plain(b);
 const diff=diffWordsWithSpace(left,right,{maxEditLength:3500})??[{removed:true,added:false,value:left},{added:true,removed:false,value:right}];
 return diff.map((part,i)=>part.added?<ins key={i}>{part.value}</ins>:part.removed?<del key={i}>{part.value}</del>:part.value);
}
function Snapshot({content}:{content:JSONContent}){
 const editor=useEditor({extensions:[PageDirection,...pageExtensions()],content,editable:false});
 return <EditorContent editor={editor} className="pg-content pg-snapshot"/>;
}

export function Versions({url,versions,restore,pin}:{pin?:(revision:number,pinned:boolean)=>Promise<void>;url:string;versions:PageVersion[];restore?:(content:JSONContent)=>void}){
 const [a,setA]=useState(versions[1]?.version??versions[0].version),[b,setB]=useState(versions[0].version);
 const [preview,show]=useState(false);
 const [pair,setPair]=useState<JSONContent[]>(),[error,setError]=useState('');
 useEffect(()=>{
  let active=true;setPair(undefined);setError('');
  Promise.all([a,b].map(n=>pageRequest<{content:JSONContent}>(url+'/versions/'+n))).then(values=>{if(active)setPair(values.map(v=>v.content));}).catch(e=>{if(active)setError(e.message);});
  return ()=>{active=false;};
 },[a,b,url]);
 return <>
  <h2>Version history</h2>
  {[a,b].map((n,i)=><label key={i}>{i?'To':'From'}
   <select value={n} onChange={e=>(i?setB:setA)(Number(e.target.value))}>
    {versions.map(v=><option key={v.version} value={v.version}>{v.pinned?'★ ':''}v{v.version} · {v.author} · {date(v.created)}</option>)}
   </select>
   {pin&&<button type="button" onClick={()=>void pin(n,!versions.find(v=>v.version===n)?.pinned).catch(e=>setError(e.message))}>{versions.find(v=>v.version===n)?.pinned?'Unpin':'Pin'} v{n}</button>}
  </label>)}
  {error&&<p role="alert">{error}</p>}
  {pair&&<>
   <button onClick={()=>show(!preview)}>{preview?'Close previews':'Preview both versions'}</button>
   {preview&&<>{pair.map((doc,i)=><div key={i}><strong>v{i?b:a}</strong><Snapshot content={doc}/></div>)}</>}
   <p><del>Removed</del> <ins>Added</ins></p>
   <div className="pg-diff" dir="auto">{changes(pair[0],pair[1])}</div>
   <details><summary>Formatting and link changes</summary><div className="pg-diff">{diffWordsWithSpace(
    ...([pair[0],pair[1]].map(doc=>JSON.stringify(doc,(k,v)=>k==='src'?'[embedded image]':v,2)) as [string,string]),{maxEditLength:1500}
   )?.map((v,i)=>v.added?<ins key={i}>{v.value}</ins>:v.removed?<del key={i}>{v.value}</del>:v.value)??'Select closer versions to compare formatting.'}</div></details>
   {restore&&<button onClick={()=>restore(pair[0])}>Edit a copy of v{a}</button>}
  </>}
 </>;
}
