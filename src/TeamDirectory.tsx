import {CatalogHistory} from './CatalogHistory';
import {useEffect,useState} from 'react';
import {UsersThree} from '@phosphor-icons/react';
import type {Board,Entry,Input} from '../shared/engineering';
import {pageRequest} from './page-client';

export function TeamProfile({team}:{team:Entry}){
 const members=team.fields.Members?.split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean)??[];
 return <div className="team-profile">
  <div><UsersThree size={22}/><strong dir="auto">{team.name}</strong></div>
  {team.fields.Lead&&<span>Lead · <bdi>{team.fields.Lead}</bdi></span>}
  {team.fields.Contact&&<span>Contact · <bdi>{team.fields.Contact}</bdi></span>}
  {members.length>0&&<ul aria-label="Members">{members.map((m,i)=><li key={i} dir="auto">{m}</li>)}</ul>}
  {team.fields['Escalation URL']&&<a href={team.fields['Escalation URL']} target="_blank" rel="noreferrer">Escalation ↗</a>}
 </div>;
}

export function TeamFields({value,set}:{value:Input;set:(v:Input)=>void}){
 const change=(key:string,text:string)=>set({...value,fields:{...value.fields,[key]:text}});
 return <div className="team-fields">
  <label>Team lead<input dir="auto" value={value.fields.Lead??''} onChange={e=>change('Lead',e.target.value)}/></label>
  <label>Contact<input dir="auto" value={value.fields.Contact??''} onChange={e=>change('Contact',e.target.value)}/></label>
  <label>Members<textarea rows={3} dir="auto" placeholder="One name or email per line" value={value.fields.Members??''} onChange={e=>change('Members',e.target.value)}/></label>
  <label>Escalation URL<input type="url" placeholder="https://" value={value.fields['Escalation URL']??''} onChange={e=>change('Escalation URL',e.target.value)}/></label>
 </div>;
}

export function TeamDirectory({org,name,csrf,close}:{org:string;name:string;csrf:string;close:()=>void}){
 const url='/api/organizations/'+org+'/teams';
 const [data,setData]=useState<NonNullable<Board['directory']>>(),[editing,edit]=useState<Input>();
 const [busy,wait]=useState(false),[error,report]=useState('');
 useEffect(()=>{
  let active=true;
  pageRequest<NonNullable<Board['directory']>>(url).then(result=>{if(active)setData(result);}).catch(e=>{if(active)report(e.message);});
  return ()=>{active=false;};
 },[url]);
 async function save(team:Input){
  report('');wait(true);
  try{
   const saved=await pageRequest<Entry>(url,csrf,team);
   setData(previous=>previous&&{...previous,teams:[...previous.teams.filter(t=>t.id!==saved.id),saved]});
   edit(undefined);
  }catch(e){report((e as Error).message);}
  finally{wait(false);}
 }
 return <section className="service-modal">
  <div className="service-resource-heading"><div><small dir="auto">{name}</small><h2>Organization teams</h2></div>
   <button className="button secondary" disabled={busy} onClick={close}>Close</button></div>
  <p>Assign ownership in each workspace under Teams &amp; ownership. Manage access controls permissions separately.</p>
  {error&&<p role="alert" className="editor-error">{error}</p>}
  {editing?<form className="editor-form" onSubmit={e=>{e.preventDefault();void save(editing);}}>
   <label>Team name<input required dir="auto" maxLength={160} value={editing.name} onChange={e=>edit({...editing,name:e.target.value})}/></label>
   <TeamFields value={editing} set={edit}/>
   <div className="editor-actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>{report('');edit(undefined);}}>Cancel</button>
    <button className="button primary" disabled={busy}>Save team</button></div>
  </form>:data?<>
   {data.manage&&<button className="button primary" onClick={()=>edit({kind:'team',name:'',fields:{},revision:0,links:[]})}>+ New team</button>}
   {!data.teams.length&&<p>No organization teams yet.</p>}
   {data.teams.map(t=><div className="team-row" key={t.id}><TeamProfile team={t}/>
    <CatalogHistory url={url+'/'+t.id+'/history'} entry={t} csrf={data.manage?csrf:null} refresh={async()=>setData(await pageRequest<NonNullable<Board['directory']>>(url))}/>
    {data.manage&&<button className="button secondary"  onClick={()=>edit(t)}>Edit team</button>}
   </div>)}
  </>:!error&&<p>Loading teams…</p>}
 </section>;
}
