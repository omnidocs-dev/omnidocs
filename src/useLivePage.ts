import {useEffect,useState} from 'react';
import {collab,getVersion,receiveTransaction,sendableSteps} from 'prosemirror-collab';
import {Step} from '@tiptap/pm/transform';
import type {Editor,JSONContent} from '@tiptap/core';
import {pageRequest} from './page-client';

type Snapshot={content:JSONContent;seq:number};
type Batch={steps:unknown[];client:string};
export function useLivePage(endpoint:string,csrf:string,editor:Editor|null){
 const [session,set]=useState<Snapshot>(),[pending,mark]=useState(false),[error,report]=useState(''),[seq,ack]=useState(0);
 async function join(){
  const initial=await pageRequest<Snapshot>(endpoint);
  set(initial);ack(initial.seq);report('');mark(false);
 }
 function attach(ed:Editor){
  if(session)ed.registerPlugin(collab({version:session.seq,clientID:crypto.randomUUID()}));
 }
 useEffect(()=>{
  if(!session||!editor?.isEditable||editor.isDestroyed)return;
  let active=true,timer:number;
  const change=()=>mark(!!sendableSteps(editor.state));
  editor.on('update',change);
  async function sync(ed:Editor){
   if(!active||ed.isDestroyed)return;
   try{
    const from=getVersion(ed.state),send=sendableSteps(ed.state);
    const batches=await pageRequest<Batch[]>(endpoint+'&from='+from,csrf,send?{client:send.clientID,from,steps:send.steps.slice(0,500).map(s=>s.toJSON())}:undefined);
    if(!active||ed.isDestroyed)return;
    for(const batch of batches){
     const steps=batch.steps.map(s=>Step.fromJSON(ed.schema,s));
     ed.view.dispatch(receiveTransaction(ed.state,steps,steps.map(()=>batch.client)));
    }
    report('');ack(getVersion(ed.state));change();
    timer=window.setTimeout(()=>void sync(ed),sendableSteps(ed.state)?120:800);
   }catch(e){
    if(active)report((e as Error).message);
   }
  }
  if(!error)timer=window.setTimeout(()=>void sync(editor),400);
  return ()=>{active=false;clearTimeout(timer);editor.off('update',change);};
 },[session,editor,csrf,endpoint,error]);
 return {session,attach,join,seq,pending,error,retry:()=>report(''),leave:()=>set(undefined),
  ready:()=>editor&&!editor.isDestroyed&&!error&&!sendableSteps(editor.state)&&getVersion(editor.state)===seq&&seq>0};
}
