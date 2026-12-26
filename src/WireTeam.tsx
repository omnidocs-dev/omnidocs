import {useEffect,useState} from 'react';
import {mergeWire} from '../shared/wire-merge';
import type {Entry,Input} from '../shared/engineering';
import {pageRequest} from './page-client';

export function WireTeam({space,base,draft,apply,copy}:{space:string;base:Input;draft:Input;apply:(input:Input,base:Input)=>void;copy:()=>void}){
 const [remote,set]=useState<Entry>(),[failed,warn]=useState(false);
 useEffect(()=>{
  let active=true;
  const check=async()=>{
   if(document.hidden)return;
   try{
    const r=await pageRequest<{versions:Entry[]}>('/api/spaces/'+space+'/engineering/wireframes/'+draft.id+'/versions?since='+draft.revision);
    if(active){set(r.versions[0]);warn(false);}
   }catch{if(active)warn(true);}
  };
  const id=setInterval(check,15000);
  window.addEventListener('focus',check);
  return ()=>{active=false;clearInterval(id);window.removeEventListener('focus',check);};
 },[space,draft.id,draft.revision]);
 const newer=remote&&remote.revision>draft.revision?remote:undefined;
 const merged=newer&&mergeWire(base,draft,newer);
 return <div className="wf-row">
  <small role="status">{failed?'Sync unavailable':newer?'New version · '+newer.author:'v'+draft.revision}</small>
  {newer&&(merged?<button onClick={()=>apply(merged,newer)}>Merge team changes</button>:<>
   <span>Conflicting changes</span><button onClick={copy}>Save draft as copy</button>
  </>)}
 </div>;
}
