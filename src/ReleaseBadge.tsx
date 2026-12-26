import {useEffect,useState} from 'react';
import {Tag} from '@phosphor-icons/react';
import {entryUrl,latestRelease,type Board} from '../shared/engineering';
import {pageRequest} from './page-client';
import './release-badge.css';

type Result={disabled?:boolean;release?:ReturnType<typeof latestRelease>};
export function ReleaseBadge({space,board,refresh}:{space:string;board?:Board;refresh?:unknown}){
 const [state,set]=useState<{space:string;result:Result}>();
 useEffect(()=>{
  if(board)return;
  let revision=0;
  async function load(){
   const request=++revision;
   try{
    const result=await pageRequest<Result>('/api/spaces/'+space+'/engineering/latest-release');
    if(request===revision)set({space,result});
   }catch{if(request===revision)set(undefined);}
  }
  void load();
  window.addEventListener('focus',load);
  return ()=>{revision++;window.removeEventListener('focus',load);};
 },[space,board,refresh]);
 const result=board?{disabled:board.disabled?.includes('release')||board.disabled?.includes('*'),release:latestRelease(board.entries)}:state?.space===space?state.result:undefined;
 if(!result||result.disabled)return null;
 const r=result.release;
 const title=r?'Latest visible documentation release · '+r.name+' · '+r.version+' · '+new Date(r.updated).toLocaleString()+' · Open snapshot details':'No visible release. Open documentation releases.';
 return <a className="space-release" title={title} aria-label={title} href={entryUrl(space,r?.id??'release')}>
  <Tag size={15}/><span>{r?'Latest release':'No visible release'}</span>{r&&<bdi>{r.version}</bdi>}
 </a>;
}
