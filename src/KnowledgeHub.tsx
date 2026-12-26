import {TimelineButton} from './time-machine/TimelineButton';
import {ReleaseBadge} from './ReleaseBadge';
import {operationKey,uniqueOperations} from '../shared/source-identity';
import {architectureReview} from '../shared/architecture-review';
import {Engineering} from './Engineering';
import {attachEntries,type Board} from '../shared/engineering';
import type {ReferenceEntry} from '../shared/reference';
import {useEffect,useMemo,useState} from 'react';
import {ArrowLeft,ArrowSquareOut,BookOpen,Graph,Heartbeat,Stack,TreeStructure} from '@phosphor-icons/react';
import {ReactFlow,Background,Controls,Position,MarkerType} from '@xyflow/react';
import {compileModel,type SourceFile} from '../shared/model';
import {knowledge,dependents,type KnowledgeItem} from '../shared/knowledge';
import {operationUrl,modelUrl,pageBase,pageUrl,type PageTree} from '../shared/pages';
import {pageRequest} from './page-client';
import {KnowledgeSearch} from './KnowledgeSearch';
import {CodeMappings} from './CodeMappings';
import './knowledge.css';

const tabs=[['catalog','Service catalog',Stack],['graph','Knowledge graph',Graph],['impact','Impact analysis',TreeStructure],['library','Decisions & APIs',BookOpen],['health','Documentation health',Heartbeat]] as const;
type Section=typeof tabs[number][0];
type Props={space:string;name:string;csrf:string;route:string[]};
type GraphData=ReturnType<typeof knowledge>;
export function useKnowledgeData(space:string,loaded?:ReturnType<typeof compileModel>){
 const [board,setBoard]=useState<Board>(),[boardError,setBoardError]=useState('');
 const [data,setData]=useState<{files:SourceFile[];tree:PageTree;entries:ReferenceEntry[];site?:string}>(),[error,report]=useState('');
 useEffect(()=>{
  let active=true;setBoard(undefined);setData(undefined);setBoardError('');report('');
  const url='/api/spaces/'+space;
  pageRequest<Board>(url+'/engineering').then(b=>{if(active)setBoard(b);}).catch(()=>{if(active)setBoardError('Engineering data unavailable.');});
  Promise.all([loaded?Promise.resolve({files:[]}):pageRequest<{files:SourceFile[]}>(url+'/workspace'),pageRequest<PageTree>(url+'/pages'),pageRequest<ReferenceEntry[]>(url+'/library'),pageRequest<{site:string}>(url+'/jira').catch(()=>undefined)]).then(([workspace,tree,entries,jira])=>{
   if(active)setData({files:workspace.files,tree,entries,site:jira?.site});
  }).catch(e=>{if(active)report(e.message);});
  return ()=>{active=false;};
 },[space,loaded]);
 const model=useMemo(()=>loaded??(data&&compileModel(data.files)),[data,loaded]);
 const graph=useMemo(()=>{
  if(!model||!data)return;
  const graph=knowledge(space,model,data.tree.pages,data.site,data.entries);
  for(const entry of data.entries)for(const op of uniqueOperations(entry.operations??[])){
   const page=graph.index.get(pageUrl(space,entry.id));
   if(!page)continue;
   const url=operationKey(space,entry.id,op.heading);
   const item={url,name:op.heading,kind:'operation',detail:page.name};
   graph.items.push(item);graph.index.set(url,item);
   graph.edges.push({from:page.url,to:url,kind:'contains',label:'Operation'});
   for(const to of op.refs)if(graph.index.has(to))graph.edges.push({from:url,to,kind:'reference',label:'Implementation'});
  }
  return attachEntries(graph,space,board?.entries??[]);
 },[model,data,space,board]);
 return {board,setBoard,boardError,data,error,model,graph};
}
export default function KnowledgeHub({space,name,csrf,route}:Props){
 const {board,setBoard,boardError,data,error,model,graph}=useKnowledgeData(space);
 const work=route[0]==='work';
 const [section,go]=useState<Section>('catalog'),[selected,select]=useState(''),[query,filter]=useState(''),[kind,setKind]=useState('');
 const services=graph?.items.filter(t=>['system','container','database','queue','external','component','code'].includes(t.kind))??[];
 const items=section==='catalog'?services:section==='impact'?graph?.items.filter(t=>!['page','view','connection','jira'].includes(t.kind))??[]:graph?.items??[];
 const visible=items.filter(t=>(!kind||t.kind===kind)&&[t.name,t.owner,t.technology,t.detail].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const current=visible.find(t=>t.url===selected)??visible[0];
 function pick(url:string){
  select(url);filter('');setKind('');
  if(section==='catalog'&&!services.some(s=>s.url===url))go('graph');
 }
 const entity=model?.entities.find(e=>modelUrl(space,'entity',e.id)===current?.url);
 const record=board?.entries.find(e=>current?.url==='#/space/'+space+'/knowledge/work/'+e.id);
 const page=data?.tree.pages.find(p=>current?.url===pageUrl(space,p.id));
 const overview=section==='library'||section==='health';
 return <div className="kh-shell">
  <header><a href={'#/space/'+space}><ArrowLeft/> {name}</a>{board&&<ReleaseBadge space={space} board={board}/>}<a href={pageBase(space)}><BookOpen/> Pages</a> {!work&&<TimelineButton space={space} initial={overview||page?'page':record?.kind??'architecture'} focus={overview?undefined:record?.id??page?.id} view={!overview&&current?.kind==='view'?model?.views.find(v=>modelUrl(space,'view',v.id)===current.url)?.id:undefined} title={overview?'Pages':record?.name??page?.title??'Architecture'}/>}<KnowledgeSearch space={{id:space,name}}/></header>
  <div className="kh-body">
   <nav><a aria-current={work?'page':undefined} href={'#/space/'+space+'/knowledge/work'}>My workspace &amp; engineering</a>{tabs.map(([id,label,Icon])=><button key={id} aria-pressed={!work&&section===id} onClick={()=>{if(work)location.hash='#/space/'+space+'/knowledge';go(id);setKind('');filter('');}}><Icon size={19}/>{label}</button>)}</nav>
   {boardError&&<p role="status">{boardError} <button onClick={()=>location.reload()}>Retry</button></p>}
   {!graph||!model||!data?<p>{error||'Reading the workspace…'}</p>:work?!board?(boardError?null:<p>Loading engineering…</p>):<Engineering key={route[1]} {...{space,csrf,graph}} board={board} pages={data.tree.pages} selected={route[1]} update={setBoard}/>:section==='library'?<main>
    <h1>Decisions &amp; APIs</h1>
    <p>Use the document type menu in <a style={{display:'inline'}} href={pageBase(space)}>Pages</a> to record an ADR or import an OpenAPI file. Publish to update this register.</p>
    <input type="search" aria-label="Search references" placeholder="Page, operation or model item…" value={query} onChange={event=>filter(event.target.value)}/>
    <select aria-label="Reference type" value={kind} onChange={e=>setKind(e.target.value)}>
     <option value="">All statuses ({data.entries.length})</option>
     {[...new Set(data.entries.map(e=>e.category))].map(c=><option key={c}>{c}</option>)}
    </select>
    {data.entries.filter(e=>!kind||e.category===kind).map(e=>{
     const url=pageUrl(space,e.id),item=graph.index.get(url);
     if(!item)return null;
     const targets=graph.edges.filter(edge=>edge.kind==='reference'&&edge.from===url&&edge.to.startsWith('#/space/'+space+'/')&&!edge.to.startsWith(pageBase(space)+'/'));
     const term=query.trim().toLowerCase();
     const pageMatches=item.name.toLowerCase().includes(term);
     const matches=targets.filter(edge=>pageMatches||[edge.label,graph.index.get(edge.to)?.name].join(' ').toLowerCase().includes(term));
     const operations=e.operations?.filter(op=>pageMatches||op.heading.toLowerCase().includes(term)||op.refs.some(ref=>matches.some(edge=>edge.to===ref)));
     if(!pageMatches&&!matches.length&&!operations?.length)return null;
     return <section key={url}>
      <a className="kh-entry" href={url}><strong>{item.name}</strong>{item.detail}</a>
      {operations?.map(op=><a className="kh-entry" key={op.index+':'+op.row} href={operationUrl(space,e.id,op.heading,op.index,op.row)}>{op.heading}</a>)}
      {matches.map(edge=><a className="kh-entry" key={edge.to} href={edge.to}>
       <strong>{graph.index.get(edge.to)?.name}</strong>{graph.index.get(edge.to)?.kind} · {edge.label}
      </a>)}
     </section>;
    })}
   </main>:section==='health'?<Health graph={graph} services={services} tree={data.tree} space={space}/>:<div className="kh-columns">
    <aside><input type="search" aria-label="Filter catalog" placeholder="Name, team, technology…" value={query} onChange={e=>filter(e.target.value)}/>
     <select aria-label="Item type" value={kind} onChange={e=>setKind(e.target.value)}><option value="">All types ({items.length})</option>
      {[...new Set(items.map(t=>t.kind))].sort().map(k=><option key={k}>{k}</option>)}
     </select>
     {!visible.length&&<p>No matching items.</p>}
     {visible.map(t=><button key={t.url} aria-pressed={current===t} onClick={()=>select(t.url)}><strong>{t.name}</strong><small>{t.kind} · {t.owner??t.technology??t.detail.slice(0,40)}</small></button>)}
    </aside>
    <main>
     {!current?<p>Choose an item from the workspace.</p>:<>
      <small>{current.kind} · {current.technology}</small>
      <h1 dir="auto">{current.name}</h1>
      <p dir="auto">{current.detail}</p>
      <div className="kh-actions"><a href={current.url} target={current.kind==='jira'?'_blank':undefined} rel="noreferrer">Open source <ArrowSquareOut/></a>
       {section!=='graph'&&<button onClick={()=>{pick(current.url);go('graph');}}>See connections</button>}
       {section!=='impact'&&entity&&<button onClick={()=>{pick(current.url);go('impact');}}>Analyze impact</button>}
      </div>
      {section==='graph'?<Neighborhood graph={graph} item={current} pick={pick}/>:section==='impact'?<Impact graph={graph} item={current} pick={pick}/>:<>
       <dl>{Object.entries({'Owner':current.owner??'Unassigned','Technology':current.technology??'Unspecified','Tags':entity?.tags.join(', '),...entity?.properties}).map(([k,v])=>v&&<div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
       <Connections graph={graph} item={current} pick={pick}/>
       {!!entity?.code.length&&<><h2>Linked code</h2><CodeMappings project={model.project} entity={entity}/></>}
      </>}
     </>}
    </main>
   </div>}
  </div>
 </div>;
}

type GraphProps={graph:GraphData;item:KnowledgeItem;pick:(url:string)=>void};
function Connections({graph,item,pick}:GraphProps){
 const edges=graph.edges.filter(e=>e.from===item.url||e.to===item.url);
 return <><h2>Connections ({edges.length})</h2>{edges.map((edge,i)=>{
  const outbound=edge.from===item.url;
  const target=graph.index.get(outbound?edge.to:edge.from)!;
  return <button className="kh-entry" key={i} onClick={()=>pick(target.url)}><b>{outbound?'→':'←'} {target.name}</b> {target.kind} · {edge.label}</button>;
 })}</>;
}
function Neighborhood(props:GraphProps){
 const {graph,item,pick}=props;
 const [filter,set]=useState('');
 const edges=graph.edges.filter(e=>(!filter||e.kind===filter)&&(e.from===item.url||e.to===item.url));
 const ids=[...new Set(edges.flatMap(e=>[e.from,e.to]).filter(id=>id!==item.url))];
 const inputs=ids.filter(id=>edges.some(e=>e.from===id)),outputs=ids.filter(id=>!inputs.includes(id));
 const columns=[inputs,[item.url],outputs];
 const nodes=columns.flatMap((column,x)=>column.map((url,i)=>{
  const t=graph.index.get(url)!;
  return {id:url,sourcePosition:Position.Right,targetPosition:Position.Left,position:{x:x*310,y:(i-(column.length-1)/2)*112},
   data:{label:<><strong>{t.name}</strong><small>{t.kind}</small></>},style:{background:x===1?'#ffde97':x===0?'#dcefe9':'#e4eafb',width:180,border:'1.6px solid #34322f',borderRadius:10}};
 }));
 return <>
  <select value={filter} aria-label="Connection type" onChange={e=>set(e.target.value)}>
   <option value="">All connections</option><option value="reference">Page references</option><option value="contains">Hierarchy</option>
   <option value="dependency">Dependencies</option><option value="shows">Views</option>
  </select>
  <div className="kh-graph"><ReactFlow key={item.url+filter} nodes={nodes} edges={edges.map((e,i)=>({id:String(i),source:e.from,target:e.to,label:e.label,markerEnd:{type:MarkerType.ArrowClosed}}))}
    nodesDraggable={false} nodesConnectable={false} onNodeClick={(_,node)=>pick(node.id)} fitView minZoom={0.05} maxZoom={1.5}>
    <Background/><Controls showInteractive={false}/>
   </ReactFlow></div>
  <Connections {...props}/>
 </>;
}
function Impact({graph,item,pick}:GraphProps){
 const impact=dependents(graph.edges,item.url);
 const contexts=new Set(graph.edges.filter(e=>['shows','reference'].includes(e.kind)&&(e.to===item.url||impact.has(e.to))).map(e=>e.from));
 for(const edge of graph.edges)if(edge.kind==='reference'&&contexts.has(edge.to)&&graph.index.get(edge.to)?.kind!=='page')contexts.add(edge.from);
 return <>
  <h2>Architecture review</h2>{architectureReview(graph,item.url).map(s=><p key={s}>{s}</p>)}
  <h2>{impact.size} potential dependents</h2>
  <p>Based on incoming relationships in the published model. A dependency does not guarantee a failure.</p>
  {[...impact].map(([id,depth])=><button className="kh-entry" key={id} onClick={()=>pick(id)}><b>{graph.index.get(id)?.name}</b>{depth===1?'Direct':depth+' hops'}</button>)}
  <h2>Related views and documents</h2>
  {[...contexts].map(id=><a className="kh-entry" key={id} href={id}>{graph.index.get(id)?.name}{graph.index.get(id)?.kind==='wireframe'&&<small>{graph.edges.find(e=>e.from===id&&e.to===item.url)?.label}</small>}</a>)}
 </>;
}
function Health({graph,services,tree,space}:{graph:GraphData;services:KnowledgeItem[];tree:PageTree;space:string}){
 const documented=new Set(graph.edges.filter(e=>e.kind==='reference'&&graph.index.get(e.from)?.kind==='page').map(e=>e.to));
 const gaps=services.filter(item=>!documented.has(item.url));
 const missing=services.filter(item=>!item.owner);
 const broken=tree.pages.filter(p=>!p.archived&&p.refs.some(url=>/^#\/space\/[^/]+\/(entity|view|relation)\//.test(url)&&!graph.index.has(url)));
 const outdated=tree.pages.filter(p=>!p.archived&&p.updated&&Number(p.updated)<Date.now()-90*86400000);
 return <main>
  <h1>Documentation health</h1>
  <p>Coverage counts services, components and code linked directly from pages you can access.</p>
  <dl><div><dt>Linked items</dt><dd>{services.length-gaps.length} / {services.length}</dd></div>
   <div><dt>Unassigned</dt><dd>{missing.length}</dd></div><div><dt>Updated over 90 days ago</dt><dd>{outdated.length}</dd></div></dl>
  <h2>Missing documentation links</h2>{gaps.map(t=><a className="kh-entry" key={t.url} href={t.url}>{t.name}</a>)}
  <h2>Missing owners</h2>{missing.map(t=><a className="kh-entry" key={t.url} href={t.url}>{t.name}</a>)}
  <h2>Pages with missing architecture targets ({broken.length})</h2>{broken.map(p=><a className="kh-entry" key={p.id} href={pageUrl(space,p.id)}>{p.title}</a>)}
  <h2>Review older pages</h2>{outdated.map(p=><a className="kh-entry" key={p.id} href={pageUrl(space,p.id)}>{p.title}</a>)}
 </main>;
}
