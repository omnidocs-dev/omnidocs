import {useState} from 'react';
import {modules,type Kind} from '../shared/engineering';
import type {KnowledgeItem} from '../shared/knowledge';
import './source-list.css';

const titles:Record<string,string>={
 page:'Pages',operation:'API operations',view:'Diagrams',bpmn:'Processes',table:'ERD tables',
 system:'Systems',container:'Containers',component:'Components',code:'Code',person:'People',
 connection:'Connections',jira:'Jira issues',event:'Events'
};
function category(item:KnowledgeItem){
 const kind=item.kind==='view'&&item.technology==='bpmn'?'bpmn':item.kind;
 return titles[kind]??modules[kind as Kind]?.[0]??kind;
}
type Props={
 items:KnowledgeItem[];query:string;filter:(text:string)=>void;
 choose:(url:string)=>void;action?:string;empty?:string
};

export function SourceList({items,query,filter,choose,action='+',empty}:Props){
 const [group,setGroup]=useState('');
 const counts=new Map<string,number>();
 const groups=new Map<string,KnowledgeItem[]>();
 const term=query.trim().toLowerCase();
 for(const item of items){
  const title=category(item);
  counts.set(title,(counts.get(title)??0)+1);
  if(term&&![item.name,item.kind,title,item.detail,item.technology].some(v=>v?.toLowerCase().includes(term)))continue;
  if(!groups.has(title))groups.set(title,[]);
  groups.get(title)!.push(item);
 }
 const active=counts.has(group)?group:'';
 const names=[...counts.keys()].sort((a,b)=>a.localeCompare(b));
 const visible=names.filter(title=>(!active||active===title)&&groups.has(title));
 if(!items.length)return <small>{empty??'No other sources available in this space.'}</small>;
 return <div className="source-list">
  <select aria-label="Source type" value={active} onChange={e=>setGroup(e.target.value)}>
   <option value="">All sources ({items.length})</option>
   {names.map(name=><option key={name} value={name}>{name} ({counts.get(name)})</option>)}
  </select>
  <input type="search" aria-label="Find a source" placeholder="Filter sources…" value={query} onChange={e=>filter(e.target.value)}/>
  <div className="source-results" key={active+':'+term}>
   {visible.map(title=><SourceGroup key={title} title={title} items={groups.get(title)!} choose={choose} action={action}/>)}
   {!visible.length&&<small>No matching sources.</small>}
  </div>
 </div>;
}

function SourceGroup({title,items,choose,action}:Pick<Props,'items'|'choose'|'action'>&{title:string}){
 const [limit,show]=useState(12);
 return <section>
  <strong>{title} · {items.length}</strong>
  {items.sort((a,b)=>a.name.localeCompare(b.name)).slice(0,limit).map(item=>
   <button type="button" key={item.url} onClick={()=>choose(item.url)}>
    <span>{action}</span><span><bdi>{item.name}</bdi>
     {(item.kind==='operation'||item.technology)&&<small>{item.kind==='operation'?item.detail:item.technology}</small>}
    </span>
   </button>)}
  {items.length>limit&&<button type="button" onClick={()=>show(limit+40)}>Show more ({items.length-limit} remaining)</button>}
 </section>;
}
