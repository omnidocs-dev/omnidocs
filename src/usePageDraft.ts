import {useEffect,useRef,useState} from 'react';
import type {Editor} from '@tiptap/core';
import type {PageDraft,PageMember} from '../shared/pages';
import {pageRequest} from './page-client';

type Writing={members:PageMember[];draft:PageDraft|null};
type Options={url:string;csrf:string;enabled:boolean;editing:boolean;editor:Editor|null;base:number;busy:boolean};
export function usePageDraft({url,csrf,enabled,editing,editor,base,busy}:Options){
 const [writing,setWriting]=useState<Writing>(),[error,setError]=useState('');
 const [changed,tick]=useState(0),[stored,setStored]=useState(0),[saving,setSaving]=useState(false);
 const revision=useRef<string|null>(null),last=useRef(0);
 useEffect(()=>{
  if(!enabled)return;
  let active=true;
  pageRequest<Writing>(url).then(result=>{
   if(!active)return;
   revision.current=result.draft?.revision??null;
   setWriting(result);
  }).catch(e=>{if(active)setError(e.message);});
  return ()=>{active=false;};
 },[url,enabled]);
 const pending=changed!==stored;
 useEffect(()=>{
  if(!editing||!editor?.isEditable||busy||saving||!writing||!pending||error)return;
  const timer=window.setTimeout(async()=>{
   if(editor.isDestroyed)return;
   const content=editor.getJSON();
   setSaving(true);
   try{
    const saved=await pageRequest<Pick<PageDraft,'revision'|'updated'>>(url,csrf,{base,content,revision:revision.current});
    revision.current=saved.revision;last.current=Date.now();
    setWriting({...writing,draft:{...saved,content,base}});setStored(changed);
   }catch(e){setError((e as Error).message);}
   finally{setSaving(false);}
  },Math.max(1200,last.current+7000-Date.now()));
  return ()=>clearTimeout(timer);
 },[changed,editing,editor,busy,saving,writing,pending,error,base,csrf,url]);

 async function discard(){
  if(revision.current)await pageRequest(url,csrf,{base,revision:revision.current,discard:true});
  revision.current=null;setStored(changed);setError('');
  if(writing)setWriting({...writing,draft:null});
 }
 return {members:writing?.members??[],draft:writing?.draft,ready:!enabled||!!writing,revision:revision.current,
  pending,saving,error,discard,change:()=>tick(n=>n+1),retry:()=>setError('')};
}
