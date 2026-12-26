import {useEffect,useState} from 'react';
import {pageRequest} from './page-client';
import './organization-activity.css';

export function useActivity(resource:string|undefined,csrf:string){
 useEffect(()=>{
  if(!resource||!csrf)return;
  let interaction=Date.now(),sent=0;
  const ping=()=>{
   const now=Date.now();
   if(document.hidden||!document.hasFocus()||now-interaction>60000||now-sent<25000)return;
   sent=now;
   void pageRequest('/api/activity/pulse',csrf,{resource}).catch(()=>{});
  };
  const active=()=>{interaction=Date.now();ping();};
  const events=['pointerdown','keydown','wheel','touchstart','focus'];
  events.forEach(name=>window.addEventListener(name,active,{passive:true}));
  ping();
  const timer=setInterval(ping,5000);
  return ()=>{clearInterval(timer);events.forEach(name=>window.removeEventListener(name,active));};
 },[resource,csrf]);
}

type Counts={success:number;failed:number;changes:number};
type Member=Counts&{id:string;name:string;email:string;seen:number;online:boolean;duration:number};
type EventRow={space:string|null;revision:number|null;target:string|null;id:string;name:string|null;email:string|null;at:number;action:string;location:string;project:string|null;title:string|null};
type Report={members:Member[];totals:Counts;events:EventRow[];since:number;now:number;more:boolean};
function eventLocation(e:EventRow){
 const label=[e.project,e.location,e.title,e.revision?'v'+e.revision:null].filter(Boolean).join(' / ');
 if(!e.space||!e.target)return label;
 const path=e.action.startsWith('catalog.')?'knowledge/work':e.action.startsWith('page.')?'pages':e.action.startsWith('review.')?'proposal':'history';
 return <a href={'#/space/'+e.space+'/'+path+'/'+e.target} target="_blank" rel="noopener noreferrer">{label}</a>;
}
function duration(ms:number){
 const minutes=Math.floor(ms/60000);
 return minutes>=60?Math.floor(minutes/60)+'h '+minutes%60+'m':minutes?minutes+'m':Math.floor(ms/1000)+'s';
}
const time=(at:number)=>new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
export function OrganizationActivity({org,name,close}:{org:string;name:string;close:()=>void}){
 const [days,range]=useState(7),[member,choose]=useState(''),[offset,page]=useState(0);
 const [tab,view]=useState<'logins'|'changes'>('logins');
 const [data,set]=useState<Report>(),[error,report]=useState('');
 useEffect(()=>{
  let active=true,loading=false;
  set(undefined);report('');
  const load=async()=>{
   if(loading)return;
   loading=true;
   try{
    const result=await pageRequest<Report>('/api/organizations/'+org+'/activity?days='+days+'&tab='+tab+'&offset='+offset+(member?'&member='+member:''));
    if(active){set(result);report('');}
   }catch(e){if(active){set(undefined);report((e as Error).message);}}
   finally{loading=false;}
  };
  void load();
  const timer=setInterval(()=>{if(!document.hidden)void load();},30000);
  return ()=>{active=false;clearInterval(timer);};
 },[org,days,tab,member,offset]);
 const selected=data?.members.find(m=>m.id===member);
 const counts=selected??data?.totals;
 return <section className="service-modal org-report">
  <header className="service-resource-heading"><div><small>{name}</small><h2>Activity reports</h2></div>
   <button className="button secondary" onClick={close}>Close</button></header>
  <div className="report-controls"><label>Period <select value={days} onChange={e=>{range(Number(e.target.value));page(0);}}>
   {[1,7,30,90].map(n=><option key={n} value={n}>{n===1?'Today':'Last '+n+' days'} (UTC)</option>)}</select></label>
   <label>Member <select value={member} onChange={e=>{choose(e.target.value);page(0);}}>
    <option value="">All members</option>{data?.members.map(m=><option key={m.id} value={m.id}>{m.email}</option>)}</select></label></div>
  {error?<p role="alert">{error}</p>:!data?<p role="status">Loading activity…</p>:<>
   <div className="report-summary">
    <div>Online now<strong>{selected?(selected.online?'Yes':'No'):data.members.filter(m=>m.online).length}</strong></div>
    <div>Active time<strong>{duration(selected?.duration??data.members.reduce((n,m)=>n+m.duration,0))}</strong></div>
    <div>Signed in<strong>{counts?.success}</strong></div><div>Failed attempts<strong>{counts?.failed}</strong></div>
    <div>Changes<strong>{counts?.changes}</strong></div>
   </div>
   <h3>Member activity</h3>
   <div className="report-scroll"><table><thead><tr>{['Member','Status','Last active','Active time','Signed in','Failed','Changes'].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{data.members.filter(m=>!member||m.id===member).map(m=><tr key={m.id}>
     <td><button className="text-button" onClick={()=>{choose(m.id);page(0);}}>{m.name}</button><small>{m.email}</small></td>
     <td><span className={m.online?'online':''}>{m.online?'● Online':'Offline'}</span></td><td>{m.seen?time(m.seen):'—'}</td>
     <td>{duration(m.duration)}</td><td>{m.success}</td><td>{m.failed}</td><td>{m.changes}</td></tr>)}</tbody></table></div>
   <small>Active time estimates use of focused tabs in this organization. Online means activity reported within 75 seconds. Updated {time(data.now)}.</small>
   <div className="report-controls">{(['logins','changes'] as const).map(t=><button key={t} aria-pressed={tab===t} className={'button '+(tab===t?'primary':'secondary')} onClick={()=>{view(t);page(0);}}>{t==='logins'?'Sign-in history':'Change history'}</button>)}</div>
   {data.events.length?<div className="report-scroll"><table><thead><tr><th>Time</th><th>Member</th><th>{tab==='logins'?'Method':'Action'}</th><th>{tab==='logins'?'Result':'Project / Space / Item'}</th></tr></thead>
    <tbody>{data.events.map(e=><tr key={e.id}><td>{time(e.at)}</td><td>{e.email||'Unidentified'}</td>
     {tab==='logins'?<><td>{e.action.includes('.sso.')?'SSO':'Password'}</td><td>{e.action.endsWith('.success')?'Successful':'Failed'}</td></>:<><td>{e.action.replaceAll('.',' · ')}</td><td>{eventLocation(e)}</td></>}</tr>)}</tbody></table></div>:<p>No events in this period.</p>}
   {(offset>0||data.more)&&<div className="report-controls"><button disabled={!offset} onClick={()=>page(offset-50)}>Previous</button><span>Page {offset/50+1}</span><button disabled={!data.more} onClick={()=>page(offset+50)}>Next</button></div>}
   <small>{tab==='logins'?'Only attempts attributable to this organization are shown. Unidentified attempts have no verified member.':'Counts include published versions, catalog writes, reviews, comments and access changes. Drafts are excluded.'}</small>
  </>}
 </section>;
}
