import {useCallback,useEffect,useRef,useState} from 'react';
import {Bell,X} from '@phosphor-icons/react';
import {pageUrl,type PageNotice} from '../shared/pages';
import {pageRequest} from './page-client';

const labels={code:'detected changes in indexed code',changes:'requested changes',approved:'approved a review',review:'requested your review',due:'marked this review due',mention:'mentioned you',comment:'commented',reply:'replied',update:'published a new version'};
export function WorkspaceInbox({csrf}:{csrf:string}){
 const ref=useRef<HTMLDialogElement>(null);
 const [items,setItems]=useState<PageNotice[]>([]),[error,setError]=useState('');
 const load=useCallback(async()=>{
  try{setItems(await pageRequest<PageNotice[]>('/api/notifications'));setError('');}
  catch{setItems([]);setError('Could not load notifications.');}
 },[]);
 useEffect(()=>{
  void load();const timer=setInterval(()=>{if(!document.hidden)void load();},60000);
  return ()=>clearInterval(timer);
 },[load]);
 async function read(ids:string[]){
  try{await pageRequest('/api/notifications/read',csrf,{ids});await load();}
  catch{setError('Could not mark notifications as read.');}
 }
 const unread=items.filter(item=>!item.seen);
 return <>
  <button className="button secondary pg-bell" aria-label="Notifications" title="Notifications" onClick={()=>{void load();ref.current?.showModal();}}>
   <Bell size={20}/>{unread.length>0&&<b>{unread.length}</b>}
  </button>
  <dialog ref={ref} className="pg-inbox" aria-label="Notifications">
   <div><h2>Notifications</h2><button aria-label="Close notifications" onClick={()=>ref.current?.close()}><X size={20}/></button></div>
   {error?<p role="alert">{error}</p>:items.length===0?<p>Mentions and updates from pages you watch will appear here.</p>:null}
   {!!unread.length&&<button onClick={()=>void read(unread.map(item=>item.id))}>Mark all as read</button>}
   {items.map(item=><a key={item.id} data-unread={!item.seen} href={item.kind==='code'?'#/space/'+item.space+'/code-index/'+item.thread:['review','due','changes','approved'].includes(item.kind)?'#/space/'+item.space+'/knowledge/work/'+item.thread:pageUrl(item.space,item.page)+(item.thread?'/thread/'+item.thread:'')}
    onClick={()=>{ref.current?.close();if(!item.seen)void read([item.id]);}}>
    <strong dir="auto">{item.title}</strong><span>{item.actor} {labels[item.kind]}</span>
    <small>{new Date(Number(item.created)).toLocaleString()}</small>
   </a>)}
  </dialog>
 </>;
}
