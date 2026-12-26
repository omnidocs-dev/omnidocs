import {useEffect,useState} from 'react';
import {entryUrl,type Board} from '../shared/engineering';
import {pageRequest} from './page-client';

type Summary={name:string;id:string;links:{name:string;url:string}[];failed?:boolean};
export function AcrossSpaces(){
 const [items,set]=useState<Summary[]>(),[error,report]=useState('');
 useEffect(()=>{
  let active=true;
  async function load(){
   const {resources}=await pageRequest<{resources:{id:string;name:string;kind:string;role:string|null}[]}>('/api/tree');
   const scopes=resources.filter(s=>s.kind==='space'&&s.role);
   const result:Summary[]=[];
   let cursor=0;
   async function worker(){
    while(active&&cursor<scopes.length){
     const {id,name}=scopes[cursor++];
     try{
      const data=await pageRequest<Board>('/api/spaces/'+id+'/engineering');
      const links=data.entries.filter(e=>e.author===data.email||e.fields.Reviewer?.toLowerCase()===data.email||e.fields.Assignees?.toLowerCase().split(/[\s,]+/).includes(data.email)).map(e=>({url:entryUrl(id,e.id),name:e.name+' · '+(e.outdated?'Outdated':e.fields.Status||e.kind)}));
      for(const p of data.personal)if(['mention','favorite','watch'].includes(p.action))links.push({url:p.target,name:p.action+' · '+(p.name||p.target)});
      result.push({id,name,links});
     }catch{result.push({id,name,links:[],failed:true});}
    }
   }
   await Promise.all([worker(),worker(),worker()]);
   if(active)set(result.sort((a,b)=>a.name.localeCompare(b.name)));
  }
  load().catch(()=>{if(active)report('Cannot load space list.');});
  return ()=>{active=false;};
 },[]);
 return <details><summary>All my spaces · {error||items?.length||'Loading…'}</summary>
  {items?.map(s=><section key={s.id}><a href={'#/space/'+s.id+'/knowledge/work'}>{s.name} · {s.failed?'Unavailable':s.links.length}</a>
   {s.links.map((l,i)=><a key={i} href={l.url}><small>{l.name}</small></a>)}</section>)}
 </details>;
}
