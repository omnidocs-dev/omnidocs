import {useEffect,useState} from 'react';
import {diffLines} from 'diff';
import type {Entry} from '../shared/engineering';
import {pageRequest} from './page-client';

export function ReleaseComparison({space,entry,prior}:{space:string;entry:Entry;prior?:Entry}){
 const [rows,set]=useState<{name:string;before:string;after:string}[]>(),[error,report]=useState('');
 useEffect(()=>{
  let active=true;
  set(undefined);report('');
  const load=(id:string)=>pageRequest<Record<string,string>>('/api/spaces/'+space+'/engineering/releases/'+id);
  Promise.all([load(entry.id),prior?load(prior.id):Promise.resolve({} as Record<string,string>)]).then(([next,prev])=>{
   if(!active)return;
   set([...new Set([...Object.keys(next),...Object.keys(prev)])].filter(k=>next[k]!==prev[k]).map(k=>({
    name:entry.names?.[entry.links.indexOf(k)]??prior?.names?.[prior.links.indexOf(k)]??k,before:prev[k]??'',after:next[k]??''
   })));
  }).catch(()=>{if(active)report('Content snapshots are unavailable for this comparison.');});
  return ()=>{active=false;};
 },[space,entry.id,prior?.id]);
 return <section><h2>{prior?'Content changes':'Frozen sources'}</h2>{error||(!rows?'Loading…':!rows.length?'No content changes.':rows.map((r,i)=>{
  const changes=diffLines(r.before,r.after,{maxEditLength:1500});
  return <details key={i}><summary>{r.name}</summary><pre>{changes?changes.map((part,n)=><span key={n} style={{background:part.added?'#c9efda':part.removed?'#ffd3c9':undefined}}>{part.value}</span>):[r.before,r.after].join('\n——\n')}</pre></details>;
 }))}</section>;
}
