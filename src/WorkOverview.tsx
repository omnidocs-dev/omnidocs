import {useEffect,useState} from 'react';
import {ArrowUpRight,FileText,GitPullRequest,NotePencil,TreeStructure,ClipboardText} from '@phosphor-icons/react';
import type {Dashboard,DashboardDay} from '../shared/dashboard';
import {pageRequest} from './page-client';

const tabs={
 recent:['Recent updates','Published pages and model changes will appear here.'],
 drafts:['My drafts','Your saved page drafts will appear here.'],
 reviews:['Review requests','No review requests waiting for you.'],
 watching:['Watching','Watch a page to keep track of its latest version here.'],
};
const icons={page:FileText,model:TreeStructure,draft:NotePencil,review:ClipboardText,proposal:GitPullRequest};
const labels={page:'Page',model:'Model',draft:'Draft',review:'Page review',proposal:'Model proposal'};
type Tab=keyof typeof tabs;

function Activity({days}:{days:DashboardDay[]}){
 const pages=days.reduce((n,d)=>n+d.pages,0),models=days.reduce((n,d)=>n+d.models,0);
 const peak=Math.max(1,...days.map(d=>d.pages+d.models));
 return <section className="work-activity" aria-label="Activity across your spaces">
  <h2>Last 7 days</h2>
  <div className="work-legend"><span>{pages} page {pages===1?'save':'saves'}</span><span>{models} model {models===1?'save':'saves'}</span></div>
  <div className="work-bars">{days.map(d=>{
   const date=new Date(d.start+43200000);
   const summary=date.toLocaleDateString('en',{month:'short',day:'numeric'})+' · '+d.pages+' page saves · '+d.models+' model saves';
   return <div key={d.start} title={summary} role="img" aria-label={summary}>
    <div><b>{d.pages+d.models||'–'}</b><i style={{height:60*d.models/peak}}/><i style={{height:60*d.pages/peak}}/></div>
    {date.toLocaleDateString('en',{weekday:'short'})}
   </div>;
  })}</div>
 </section>;
}

export function WorkOverview({refresh}:{refresh:object}){
 const [data,setData]=useState<Dashboard>(),[failed,setFailed]=useState(false),[retry,setRetry]=useState(0);
 const [tab,setTab]=useState<Tab>('recent'),[limit,setLimit]=useState(3);
 useEffect(()=>{
  let active=true;
  setFailed(false);
  setData(undefined);
  pageRequest<Dashboard>('/api/dashboard?offset='+new Date().getTimezoneOffset())
   .then(result=>{if(active)setData(result);}).catch(()=>{if(active)setFailed(true);});
  return ()=>{active=false;};
 },[refresh,retry]);
 if(!data)return <div className="work-loading" role="status">{failed?<>Couldn’t load your overview. <button className="button secondary" onClick={()=>setRetry(retry+1)}>Retry</button></>:'Loading your overview…'}</div>;
 const {items,total}=data.feeds[tab];
 return <section className="work-overview" aria-label="Your work">
  <div className="work-feed">
   <div className="work-tabs" role="group" aria-label="Activity filters">
    {(Object.keys(tabs) as Tab[]).map(key=><button key={key} aria-pressed={tab===key} onClick={()=>{setTab(key);setLimit(3);}}>
     {tabs[key][0]}{key!=='recent'&&<small>{data.feeds[key].total}</small>}
    </button>)}
   </div>
   {!items.length&&<p className="work-empty">{tabs[tab][1]}</p>}
   {items.slice(0,limit).map(item=>{
    const Icon=icons[item.kind],date=new Date(item.updated);
    return <a className="work-row" key={item.href} href={item.href}>
     <Icon size={24} weight="duotone"/>
     <span><strong dir="auto">{item.title}</strong><span>{labels[item.kind]} · <bdi>{item.space}</bdi>{item.actor&&<> · <bdi>{item.actor}</bdi></>}</span></span>
     <time dateTime={date.toISOString()} title={date.toLocaleString()}>{date.toDateString()===new Date().toDateString()?date.toLocaleTimeString('en',{hour:'numeric',minute:'2-digit'}):date.toLocaleDateString('en',{month:'short',day:'numeric',...(date.getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{})})}</time>
     <ArrowUpRight size={16}/>
    </a>;
   })}
   {items.length>3&&<button className="work-more" onClick={()=>setLimit(limit===3?items.length:3)}>{limit===3?'Show '+(total>items.length?'latest ':'all ')+items.length:'Show less'}</button>}
  </div>
  <Activity days={data.days}/>
 </section>;
}
