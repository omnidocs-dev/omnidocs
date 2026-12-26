import {useEffect,useRef,useState,type ReactNode} from 'react';
import {BaseEdge,EdgeLabelRenderer,Controls,MarkerType,Position,ReactFlow, type EdgeProps,type ReactFlowInstance} from '@xyflow/react';
import {Play,Plus,ArrowCounterClockwise,LinkSimple} from '@phosphor-icons/react';
import {checkMachine,choices,readMachine,type Machine,type Transition} from '../shared/machine';
import {Variables,EventForm} from './MachineVariables';
import {simulationInput} from '../shared/machine-variables';
import type {Input,Entry} from '../shared/engineering';
import type {KnowledgeItem} from '../shared/knowledge';
import {SourceList} from './SourceList';
import {AddTransition,GuardField,StateRules} from './MachineFields';
import './machine.css';

type Props={space:string;entries:Entry[];items:KnowledgeItem[];value:Input;change?:(value:Input)=>void;index:Map<string,KnowledgeItem>;sources:()=>void};
const colors={amber:'#ffe4ab',mint:'#c8ebde',blue:'#dceaff',rose:'#ffdbd6'};
function EventEdge({sourceX:x,sourceY:y,targetX:u,targetY:v,data,markerEnd,label,style}:EdgeProps){
 const lane=Number(data?.lane);
 const back=u<x;
 const mid=Math.abs(y-v)>120&&!lane?(y+v)/2+(data?.paired?Math.sign(y-v)*Math.min(38,Math.abs(y-v)*.18):0):Math.min(y,v)-75-lane*45;
 const offset=lane*Number(data?.spacing);
 const bend=back?80:Math.min(90,(u-x)/2);
 const path=back?`M ${x} ${y} h 18 q 14 0 14 ${Math.sign(mid-y)*14} V ${mid-Math.sign(mid-y)*14} Q ${x+32} ${mid} ${x+18} ${mid} H ${u-18} Q ${u-32} ${mid} ${u-32} ${mid+Math.sign(v-mid)*14} V ${v-Math.sign(v-mid)*14} Q ${u-32} ${v} ${u-18} ${v} H ${u}`:'M '+x+' '+y+' C '+(x+bend)+' '+(y+offset)+' '+(u-bend)+' '+(v+offset)+' '+u+' '+v;
 const cx=(x+u)/2,cy=back?mid:(y+v)/2+offset*.75;
 return <>
  <BaseEdge path={path} markerEnd={markerEnd} style={style}/>
  <EdgeLabelRenderer>
   <div className="machine-event nodrag nopan" data-above={!!data?.above} style={{transform:`translate(-50%, -50%) translate(${cx}px,${cy}px)`}}>
    <button onClick={data?.inspect as ()=>void} aria-pressed={!!data?.active} dir="auto">{label}</button>
    {data?.links as ReactNode}
   </div>
  </EdgeLabelRenderer>
 </>;
}
const edgeTypes={event:EventEdge};
export function MachineCanvas(props:Props){
 const model=readMachine(props.value.fields.Definition);
 return model?<Canvas {...props} model={model}/>:<p role="alert">Invalid or oversized state machine.</p>;
}

function Canvas({model:m,items,space,entries,value,change,index,sources}:Props & {model:Machine}){
 const [variablesOpen,showVariables]=useState(false);
 const vars=m.variables??[];
 const [section,sectionTo]=useState<'Details'|'Actions'|'Sources'>('Details');
 const canvas=useRef<HTMLDivElement>(null);
 const panel=useRef<HTMLElement>(null);
 const focusName=useRef(false);
 const [query,filter]=useState('');
 const [selected,select]=useState(m.initial);
 const [simulationEdge,showGuard]=useState<string>();
 const guardPanel=useRef<HTMLDivElement>(null);
 const [mode,setMode]=useState<'inspect'|'check'|'run'>('inspect');
 const [input,write]=useState('{}'),[history,record]=useState<Transition[]>([]);
 const [drag,move]=useState<{id:string;x:number;y:number}>();
 const [flow,init]=useState<ReactFlowInstance>();
 useEffect(()=>{
  if(!flow||!canvas.current)return;
  let frame=0;
  let width=canvas.current.clientWidth;
  const observer=new ResizeObserver(([entry])=>{
   if(width===entry.contentRect.width)return;
   width=entry.contentRect.width;
   cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>void flow.fitView({padding:.09,maxZoom:1.15}));
  });
  observer.observe(canvas.current);
  return ()=>{observer.disconnect();cancelAnimationFrame(frame);};
 },[flow]);
 const {states,transitions}=m;
 const state=states.find(s=>s.id===selected),edge=transitions.find(t=>t.id===selected);
 const item=state??edge;
 const {errors,warnings}=checkMachine(m,value.links.length);
 const running=mode==='run',editable=!!change&&!running;
 const inspected=transitions.find(t=>t.id===simulationEdge);
 // Preserve a run when editing an upcoming guard. Invalidate steps whose definition changed.
 useEffect(()=>{
  if(history.length&&(history[0].from!==m.initial||history.some(step=>
   JSON.stringify(step)!==JSON.stringify(transitions.find(t=>t.id===step.id)))))record([]);
 },[value.fields.Definition]);
 useEffect(()=>{
  if(!running){showGuard(undefined);return;}
  if(!simulationEdge)return;
  guardPanel.current?.scrollIntoView({block:'nearest'});
  guardPanel.current?.querySelector('input')?.focus({preventScroll:true});
 },[simulationEdge,running,!!change]);
 const current=history.at(-1)?.to??m.initial;
 const name=(id:string)=>states.find(s=>s.id===id)?.name;
 useEffect(()=>{
  panel.current?.scrollTo(0,0);
  if(focusName.current){
   panel.current?.querySelector<HTMLInputElement>('.machine-name')?.select();
   focusName.current=false;
  }
 },[selected,mode,section]);
 function inspect(id:string,focus=false){
  if(running){
   if(transitions.some(t=>t.id===id))showGuard(id);
   return;
  }
  filter('');sectionTo('Details');select(id);setMode('inspect');focusName.current=focus;
 }
 function badges(refs?:number[]){
  if(!refs?.length)return null;
  return <div className="machine-badges nodrag nopan nowheel">
   {refs.map(i=>{
    const url=value.links[i],source=index.get(url);
    if(!source)return <span key={i}><LinkSimple/>Unavailable source</span>;
    const kind=source.kind==='operation'?'API':source.kind==='table'?'ERD':source.kind==='view'?source.technology||'Diagram':source.kind;
    return <a key={i} href={url} onClick={e=>e.stopPropagation()} title={kind+' · '+source.name}>
     <LinkSimple weight="bold"/><span>{kind}</span><bdi>{source.name}</bdi>
    </a>;
   })}
  </div>;
 }
 function update(delta:Partial<Machine>,links=value.links){
  const Definition=JSON.stringify({...m,...delta});
  if(Definition.length>32000||delta.transitions?.some(t=>(t.guard?.length??0)>512)){
   alert('The diagram or guard is too large. Shorten it before saving.');return false;
  }
  change?.({...value,links,fields:{Definition}});
  return true;
 }
 function patch(delta:Record<string,unknown>,links=value.links){
  if(state)update({states:states.map(s=>s===state?{...s,...delta}:s)},links);
  if(edge)update({transitions:transitions.map(t=>t===edge?{...t,...delta}:t)},links);
 }
 function addState(){
  if(states.length>=150)return;
  const id=crypto.randomUUID();
  let n=states.length+1;
  while(states.some(s=>s.name==='State '+n))n++;
  const anchor=state??states.at(-1);
  const x=anchor?.x??0;
  let y=anchor?anchor.y+155:0;
  while(states.some(s=>Math.abs(s.x-x)<170&&Math.abs(s.y-y)<100))y+=155;
  update({states:[...states,{id,name:'State '+n,x,y}],initial:m.initial||id});
  inspect(id,true);
  requestAnimationFrame(()=>void flow?.fitView({padding:.09,maxZoom:1.15,duration:200}));
 }
 function connect(from:string,to:string,event?:string){
  if(transitions.length>=300)return;
  const id=crypto.randomUUID();
  let n=1;
  while(transitions.some(t=>t.from===from&&t.event==='Event '+n))n++;
  update({transitions:[...transitions,{id,from,to,event:event||'Event '+n}]});
  inspect(id,!event);
 }
 function remove(){
  if(state&&transitions.some(t=>t.from===selected||t.to===selected)&&!confirm('Delete this state and all its transitions?'))return;
  update({initial:selected===m.initial?'':m.initial,states:states.filter(s=>s!==state),
   transitions:transitions.filter(t=>t!==edge&&t.from!==selected&&t.to!==selected)});
  inspect(states.find(s=>s!==state)?.id??'');
 }
 const nodes=states.map(s=>{
  const active=running?current===s.id:selected===s.id;
  return {id:s.id,position:drag?.id===s.id?{x:drag.x,y:drag.y}:{x:s.x,y:s.y},
   sourcePosition:Position.Right,targetPosition:Position.Left,
   style:{background:colors[s.color??'amber'],borderRadius:15,width:176,border:s.final?'4px double #34322f':'1.6px solid #34322f',
    boxShadow:active?'0 0 0 4px #299680, 3px 6px #34322f33':'3px 4px #34322f30'},
   data:{label:<><small>{running&&active?'● CURRENT · ':''}{s.id===m.initial?'INITIAL':s.final?'FINAL':'STATE'}</small><strong dir="auto">{s.name||'Untitled'}</strong>{badges(s.refs)}</>}};
 });
 const linked=new Set([...states,...transitions].flatMap(item=>item.refs??[]));
 const unassigned=value.links.map((_,i)=>i).filter(i=>!linked.has(i));
 const edges=transitions.map((t,i)=>{
  const lane=transitions.slice(0,i).filter(p=>p.from===t.from&&p.to===t.to).length;
  const target=states.find(s=>s.id===t.to);
  const above=!lane&&target&&transitions.some(p=>p.from===t.from&&p.to!==t.to&&
   (states.find(s=>s.id===p.to)?.y??0)>target.y);
  const spacing=64+Math.max(0,...transitions.filter(p=>p.from===t.from&&p.to===t.to).map(p=>p.refs?.length??0))*40;
  const active=running?(simulationEdge??history.at(-1)?.id)===t.id:selected===t.id;
  const color=active?'#127961':'#655d52';
  return {id:t.id,source:t.from,target:t.to,type:'event',data:{lane,spacing,above,paired:transitions.some(p=>p.from===t.to&&p.to===t.from),active,inspect:()=>inspect(t.id),links:badges(t.refs)},animated:running&&history.at(-1)?.id===t.id,
   label:t.event.length>22?t.event.slice(0,21)+'…':t.event||'Event',style:{stroke:color,strokeWidth:active?3:1.7},
   markerEnd:{type:MarkerType.ArrowClosed,color,width:17,height:17}};
 });
 function field(label:string,key:string,text='',placeholder=''){
  if(!editable)return text?<div><small>{label}</small><div dir="auto" style={{whiteSpace:'pre-wrap'}}>{text}</div></div>:null;
  return <label>{label}<input className={key==='name'||key==='event'?'machine-name':undefined} dir="auto" maxLength={['name','event'].includes(key)?90:512} placeholder={placeholder} value={text} onChange={e=>patch({[key]:e.target.value})}/></label>;
 }
 const {data:context,error:inputError}=simulationInput(vars,input);
 return <>
  <div className="visual-bar machine-bar">
   {editable&&<><button className="visual-primary" disabled={states.length>=150} onClick={addState}><Plus/>Add state</button>
    <AddTransition model={m} selected={selected} connect={connect}/></>}
   <button onClick={()=>showVariables(true)}>Variables ({vars.length})</button>
   <button aria-pressed={mode==='check'} onClick={()=>setMode(mode==='check'?'inspect':'check')}>Validate · {errors.length} errors · {warnings.length} warnings</button>
   <button className={running?'':'visual-primary'} onClick={()=>{record([]);setMode(running?'inspect':errors.length?'check':'run');}}><Play/>{running?'Exit simulation':'Simulate'}</button>
  </div>
  {variablesOpen&&<Variables model={m} space={space} entries={entries} items={items} links={value.links} editable={!!change} update={update} close={()=>showVariables(false)}/>}
  {!!unassigned.length&&<div className="machine-wide-links"><strong>Diagram sources</strong>{badges(unassigned)}</div>}
  <div className="machine-body">
   <div ref={canvas} className="machine-map" data-editable={editable}>
    <ReactFlow nodes={nodes} edges={edges} edgeTypes={edgeTypes} fitView fitViewOptions={{padding:.09,maxZoom:1.15}}
     onInit={instance=>init(instance as unknown as ReactFlowInstance)} minZoom={.12} deleteKeyCode={null}
     nodesDraggable={editable} nodesConnectable={editable&&transitions.length<300} elementsSelectable={false}
     onNodeDrag={(_,node)=>move({id:node.id,...node.position})}
     onNodeDragStop={(_,node)=>{move(undefined);update({states:states.map(s=>s.id===node.id?{...s,...node.position}:s)});}}
     onConnect={({source,target})=>connect(source,target)}
     onNodeClick={(_,s)=>inspect(s.id)} onEdgeClick={(_,t)=>inspect(t.id)}>
     <Controls showInteractive={false}/>
    </ReactFlow>
   </div>
   <section ref={panel} className="machine-panel" aria-label="State machine tools">
    {running?<><h3>Simulator</h3><strong>Current · {name(current)}</strong>
     <EventForm vars={vars} input={input} write={write}/>
     {!context?<p role="alert">{inputError}</p>:choices(m,current,context).map(({event,step,reason})=>
      <button key={event} disabled={!step||!!errors.length} onClick={()=>{if(step){showGuard(undefined);record([...history,step]);}}}>{event} · {step?'→ '+name(step.to):reason}</button>)}
     {inspected?<div className="sim-guard" ref={guardPanel}>
      <strong>{inspected.event} · {name(inspected.from)} → {name(inspected.to)}</strong>
      {change?<GuardField open={()=>showVariables(true)} model={m} value={inspected.guard??''} set={guard=>update({
       transitions:transitions.map(t=>t===inspected?{...t,guard}:t)
      })}/>:<><div>Guard · {inspected.guard||'Always allowed'}</div><small>Open edit mode to change this condition.</small></>}
      {change&&history.some(t=>t.id===inspected.id)&&<small>Changing a past step resets this run.</small>}
      {change&&<small>Save the state machine to keep changes.</small>}
      <button onClick={()=>showGuard(undefined)}>Close guard</button>
     </div>:transitions.filter(t=>t.from===current&&t.guard).map(t=>
      <button className="sim-condition" key={t.id} onClick={()=>showGuard(t.id)}>
       <span>{t.event} if {t.guard}</span><b>{change?'Edit guard':'View guard'}</b>
      </button>)}
     {errors.map(error=><small key={error} role="alert">{error}</small>)}
     {!transitions.some(t=>t.from===current)&&<strong>{states.find(s=>s.id===current)?.final?'Final state':'No outgoing events'}</strong>}
     <button onClick={()=>{record([]);showGuard(undefined);}}><ArrowCounterClockwise/> Reset simulation</button>
     <h3>History</h3><div>{name(m.initial)}<small>{states.find(s=>s.id===m.initial)?.entry}</small></div>
     {history.map((t,i)=><div key={i}>{i+1}. {t.event} → {name(t.to)}
      <small>{[states.find(s=>s.id===t.from)?.exit,t.action,t.publish,states.find(s=>s.id===t.to)?.entry].filter(Boolean).join(' → ')}</small></div>)}
     <small>Actions and published events are shown only.</small></>:mode==='check'?<>
     <h3>Validation</h3>{!errors.length&&<strong>Ready to simulate</strong>}
     {errors.map(e=><div role="alert" key={e}>{e}</div>)}{warnings.map(w=><div key={w}>⚠ {w}</div>)}
     <button onClick={()=>setMode('inspect')}>Back to properties</button></>:<>
     {item&&<header className="machine-tabs">
      <h3>{state?'State':'Transition'} · <bdi>{state?.name||edge?.event||'Untitled'}</bdi></h3>
      <div>{(['Details','Actions','Sources'] as const).map(tab=>
       <button key={tab} aria-pressed={section===tab} onClick={()=>sectionTo(tab)}>{tab}{tab==='Sources'?' ('+(item.refs?.length??0)+')':''}</button>)}</div>
     </header>}
     {!item&&<small>Choose a state or transition on the canvas.</small>}
     {section==='Details'&&state&&<>
      {field('State name','name',state.name,'e.g. Awaiting approval')}
      {editable&&<>
       <div className="machine-flags">
        <label><input type="radio" checked={state.id===m.initial} onChange={()=>update({initial:state.id})}/> Initial state</label>
        <label><input type="checkbox" checked={!!state.final} onChange={e=>patch({final:e.target.checked})}/> Final state</label>
       </div>
       {state.final&&transitions.some(t=>t.from===state.id)&&<small role="alert">Remove outgoing transitions or clear Final state.</small>}
       <div className="machine-colors">{Object.entries(colors).map(([color,background])=><button key={color} aria-label={color} style={{background}} aria-pressed={(state.color??'amber')===color} onClick={()=>patch({color})}/>)}</div>
      </>}
      {field('Description','description',state.description,'What happens here?')}
      {editable?<StateRules model={m} value={state.rules??''} set={rules=>patch({rules})}/>:field('Rules','rules',state.rules)}
     </>}
     {section==='Details'&&edge&&<>
      {field('Event','event',edge.event,'e.g. Approve')}
      <div className="machine-endpoints">{(['from','to'] as const).map(k=><label key={k}>{k==='from'?'From':'To'}<select disabled={!editable} value={edge[k]} onChange={e=>patch({[k]:e.target.value})}>{states.map(s=><option key={s.id} value={s.id} disabled={k==='from'&&s.final}>{s.name||'Untitled'}</option>)}</select></label>)}</div>
      {editable?<GuardField open={()=>showVariables(true)} model={m} value={edge.guard??''} set={guard=>patch({guard})}/>:field('Guard','guard',edge.guard)}
     </>}
     {section==='Actions'&&item&&<>
      {state&&<>
       {field('Entry action','entry',state.entry,'e.g. Notify owner')}
       {field('Exit action','exit',state.exit,'e.g. Record completion')}
       {field('Timeout','timeout',state.timeout,'e.g. 24 hours')}
      </>}
      {edge&&<>
       {field('Action','action',edge.action,'e.g. Generate invoice')}
       {field('Actor','actor',edge.actor,'e.g. Payment service')}
       {field('Published event','publish',edge.publish,'e.g. OrderPaid')}
      </>}
      <small>Actions and timeouts are documentation only.</small>
     </>}
     {section==='Sources'&&item&&<><h3>Linked sources</h3>
      {!item.refs?.length&&<small>{editable?'Pick a source below to show it on the canvas.':'No linked sources.'}</small>}
      {item.refs?.map(i=>{
       const url=value.links[i],source=index.get(url);
       return <div key={url} className="machine-source">
        {source?<a href={url}><bdi>{source.name}</bdi><small>{source.kind}</small></a>:<span>Unavailable</span>}
        {editable&&<button aria-label={'Unlink '+(source?.name??'source')} onClick={()=>patch({refs:item.refs?.filter(r=>r!==i)})}>×</button>}
       </div>;
      })}
      {editable&&<SourceList key={selected} items={items.filter(i=>!item.refs?.includes(value.links.indexOf(i.url)))}
       query={query} filter={filter} choose={url=>{
        const position=value.links.indexOf(url);
        if(position<0&&value.links.length>=150){alert('Diagram link limit reached. Remove an unused link in Manage sources.');return;}
        const links=position<0?[...value.links,url]:value.links;
        patch({refs:[...item.refs??[],position<0?links.length-1:position]},links);
       }}/>}
      <button onClick={sources}>{editable?'Manage sources':'Diagram details'}</button>
     </>}
     {section==='Details'&&<>
      {state&&<><h3>Outgoing transitions</h3>
       {transitions.filter(t=>t.from===selected).map(t=><button key={t.id} onClick={()=>inspect(t.id)}>{t.event} → {name(t.to)}</button>)}
       {editable&&!state.final&&<small>Drag the right handle to a destination or use Add transition.</small>}
      </>}
      {editable&&item&&<button className="machine-delete" onClick={remove}>Delete {state?'state':'transition'}</button>}
     </>}
    </>}
   </section>
  </div>
 </>;
}
