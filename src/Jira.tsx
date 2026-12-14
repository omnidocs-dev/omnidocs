import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {NodeViewWrapper,ReactNodeViewRenderer,type NodeViewProps} from '@tiptap/react';
import type {Editor} from '@tiptap/core';
import {ArrowsClockwise,ArrowSquareOut,X} from '@phosphor-icons/react';
import {issueKey,type JiraAccount,type JiraIssue} from '../shared/jira';
import {JiraBlock} from '../shared/page-schema';
import {pageRequest} from './page-client';

const Jira=createContext<{account?:JiraAccount;open:(editor?:Editor)=>void}>({open:()=>{}});
function lookup(site:string,key:string){
 return pageRequest<JiraIssue>('/api/jira/issues/'+key+'?site='+encodeURIComponent(site));
}
export function JiraProvider({children,csrf}:{children:ReactNode;csrf:string}){
 const [account,set]=useState<JiraAccount>(),[editor,select]=useState<Editor>(),[error,report]=useState('');
 const [busy,wait]=useState(false),[input,type]=useState(''),[preview,show]=useState<JiraIssue>();
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  let active=true;
  pageRequest<JiraAccount>('/api/jira').then(value=>{if(active)set(value);}).catch(()=>{if(active)report('Jira settings unavailable.');});
  return ()=>{active=false;};
 },[]);
 function open(ed?:Editor){
  select(ed);report('');show(undefined);type('');ref.current?.showModal();
 }
 async function run(action:()=>Promise<void>){
  wait(true);report('');
  try{await action();}catch(e){report((e as Error).message);}finally{wait(false);}
 }
 const site=account?.site??'',key=issueKey(input,site);
 return <Jira.Provider value={{account,open}}>
  {children}
  <dialog ref={ref} className="pg-inbox pg-jira" aria-label="Self-hosted Jira" onClose={()=>{select(undefined);show(undefined);ref.current?.querySelector('form')?.reset();}}>
   <div><h2>Self-hosted Jira</h2><button aria-label="Close Jira" onClick={()=>ref.current?.close()}><X/></button></div>
   <small>{site}</small>
   {!account?.name?<form onSubmit={event=>{
    event.preventDefault();
    const token=new FormData(event.currentTarget).get('token');
    void run(async()=>{
     const {name}=await pageRequest<{name:string}>('/api/jira/connect',csrf,{site,token});
     set({enabled:true,site,name});
    });
   }}>
    <p>Use a personal access token from your Jira profile. Verify the server address before connecting.</p>
    <label>Personal access token<input type="password" name="token" autoComplete="new-password" maxLength={4096} required/></label>
    <button className="pg-primary" disabled={busy}>Test &amp; connect</button>
   </form>:<>
    <div><strong>Connected as {account.name}</strong>
     <button disabled={busy} onClick={()=>void run(async()=>{
      await pageRequest('/api/jira/disconnect',csrf,{});set({site,enabled:true});show(undefined);
     })}>Disconnect</button></div>
    {editor?<form onSubmit={event=>{
     event.preventDefault();
     if(!key)return report('Enter an issue key or a browse URL from this Jira site.');
     void run(async()=>show(await lookup(site,key)));
    }}>
     <label>Issue key or URL<input value={input} onChange={e=>{type(e.target.value);show(undefined);report('');}} disabled={busy} placeholder="OPS-123"/></label>
     <button disabled={busy||!input.trim()}>Find issue</button>
     {preview&&<><strong>{preview.key} · {preview.summary}</strong><p>{preview.status} · {preview.assignee??'Unassigned'}</p>
      <small>Page readers can see the site and issue key. Details require access in Jira.</small>
      <button className="pg-primary" type="button" disabled={busy} onClick={()=>{
       if(editor.isDestroyed||!editor.chain().focus().insertContent([{type:'jiraIssue',attrs:{key:preview.key,site}},{type:'paragraph'}]).run())return report('Choose an insertion point and try again.');
       ref.current?.close();
      }}>Insert Jira issue</button></>}
    </form>:<p>Open the editor and select Jira to insert an issue. Details are read using your account.</p>}
   </>}
   {busy&&<p role="status">Contacting Jira…</p>}
   {error&&<p role="alert">{error}</p>}
  </dialog>
 </Jira.Provider>;
}
export function JiraAccountButton(){
 const {account,open}=useContext(Jira);
 return account?.enabled?<button onClick={()=>open()}>Jira</button>:null;
}
export function JiraLinks({refs}:{refs:string[]}){
 const {account}=useContext(Jira);
 if(!account?.enabled)return null;
 return <>{refs.map(url=>{
  const key=issueKey(url,account.site);
  return key&&url===account.site+'/browse/'+key?<a key={url} href={url} target="_blank" rel="noreferrer">Jira · {key} <ArrowSquareOut/></a>:null;
 })}</>;
}
export function InsertIssue({editor}:{editor:Editor}){
 const {account,open}=useContext(Jira);
 return account?.enabled?<button title="Insert Jira issue" onClick={()=>open(editor)}>Jira</button>:null;
}
function IssueCard({node,editor,deleteNode}:NodeViewProps){
 const {site,key}=node.attrs;
 const {account,open}=useContext(Jira);
 const [revision,refresh]=useState(0),[details,set]=useState<JiraIssue>(),[error,report]=useState('');
 const available=account?.enabled&&account.site===site;
 const connected=available&&!!account.name;
 useEffect(()=>{
  set(undefined);report('');
  if(!connected)return;
  let active=true;
  lookup(site,key).then(data=>{if(active)set(data);}).catch(e=>{if(active)report(e.message);});
  return ()=>{active=false;};
 },[site,key,account,revision,connected]);
 return <NodeViewWrapper className="pg-issue" contentEditable={false}>
  <div><strong>{key}</strong>
   {connected&&details&&<><span>{details.status}</span><small>{details.type} · {details.assignee??'Unassigned'}</small></>}
   {available&&<button title="Open in Jira" onClick={()=>window.open(site+'/browse/'+key,'_blank','noopener,noreferrer')}><ArrowSquareOut/></button>}
   {connected&&<button aria-label="Refresh Jira issue" onClick={()=>refresh(n=>n+1)}><ArrowsClockwise/></button>}
   {editor.isEditable&&<button aria-label="Remove Jira issue" onClick={deleteNode}><X/></button>}
  </div>
  {!available?<small>Jira site unavailable</small>:!connected?<button onClick={()=>open()}>Connect Jira to view details</button>:<div dir="auto">{error||details?.summary||'Reading Jira…'}</div>}
 </NodeViewWrapper>;
}
export const LiveIssue=JiraBlock.extend({addNodeView(){return ReactNodeViewRenderer(IssueCard);}});
