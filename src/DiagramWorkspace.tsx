import {TimelineButton} from './time-machine/TimelineButton';
import {useDrift} from './SchemaDrift';
import {DatabaseImport} from './DatabaseImport';
import {CatalogHistory} from './CatalogHistory';
import {WireTeam} from './WireTeam';
import {WireCanvas} from './WireCanvas';
import {starterWire} from '../shared/wireframe';
import {starter,readMachine} from '../shared/machine';
import {MachineCanvas} from './MachineCanvas';
import {FrameCorners,FlowArrow} from '@phosphor-icons/react';
import {DiagramMenu,useCanvasActions} from './DiagramMenu';
import {useEffect,useState,useRef,type ReactNode} from 'react';
import {ArrowUUpLeft,ArrowUUpRight,Database,ArrowsLeftRight,X,Plus,NotePencil} from '@phosphor-icons/react';
import {useKnowledgeData} from './KnowledgeHub';
import {type Board,type Input,recordInput,entryUrl} from '../shared/engineering';
import type {knowledge} from '../shared/knowledge';
import type {Model} from '../shared/model';
import {diagramUrl} from './ExplorerViews';
import {VisualSequence} from './VisualSequence';
import {Editor,participant} from './Engineering';
import {DatabaseMap,TableMap} from './EngineeringDiagrams';
import {pageRequest} from './page-client';


type Props={wirePage?:string;model:Model;space:string;csrf:string|null;kind:'table'|'sequence'|'machine'|'wireframe';id?:string;startEditing:boolean;toolbar:ReactNode;expandButton:ReactNode;
 inspector:boolean;setInspector:(shown:boolean)=>void;onSaved:()=>void};

export default function DiagramWorkspace(props:Props){
 const {board,graph,setBoard,error,boardError}=useKnowledgeData(props.space,props.model);
 if(!board||!graph)return <main className="main-workspace">{props.toolbar}
  <p className="workspace-editor" role="status">{error||boardError||'Loading diagram…'}</p>
 </main>;
 return <Diagram key={props.kind+props.id+props.startEditing} {...props} board={board} graph={graph} update={setBoard}/>;
}

function Diagram({wirePage,graph,space,csrf,board,update,kind,id,startEditing,toolbar,expandButton,inspector,setInspector,onSaved}:Props & {
 graph:ReturnType<typeof knowledge>;board:Board;update:(board:Board)=>void
}){
 const [editing,edit]=useState<Input>(),[busy,wait]=useState(false),[error,report]=useState('');
 const [past,history]=useState<Input[]>([]),[future,redo]=useState<Input[]>([]);
 function change(next:Input){
  if(busy||!editing)return;
  history(list=>[...list.slice(-49),editing]);redo([]);edit(next);report('');
 }
 const initial=useRef<Input|undefined>(undefined);
 const saved=useRef(false);
 function start(value:Input){history([]);redo([]);initial.current=value;saved.current=false;report('');edit(value);setInspector(false);}
 const items=board.entries.filter(e=>e.kind===kind).sort((a,b)=>a.name.localeCompare(b.name));
 const current=items.find(e=>e.id===id);
 const editable=!!csrf&&board.editable&&!board.disabled?.includes('*')&&!board.disabled?.includes(kind);
 const wire=kind==='wireframe',machine=kind==='machine',table=kind==='table',title=wire?'Wireframes':machine?'State machines':table?'ERD':'Sequence diagrams';
 const drift=useDrift({space,entries:table?items:[],csrf,editable,refresh:async()=>{
  const next=await pageRequest<Board>('/api/spaces/'+space+'/engineering');update(next);onSaved();return next.entries;
 }});
 const creating=():Input=>({kind,wire:wire?starterWire():undefined,name:'',revision:0,links:[],fields:machine?{Definition:JSON.stringify(starter())}:table?{Columns:'id UUID PK'}:{}});
 useEffect(()=>{
  if(startEditing&&editable&&(!id||current))start(current??creating());
 },[startEditing,editable,id]);
 const open=(target:string)=>{location.hash=diagramUrl(space,kind,target);};
 useEffect(()=>{
  if(!editing)return;
  function leave(e:Event){if(!saved.current&&(busy||!confirm('Discard diagram edits?')))e.preventDefault();}
  function warn(e:BeforeUnloadEvent){e.preventDefault();e.returnValue=true;}
  window.addEventListener('omnidocs:before-route',leave);
  window.addEventListener('beforeunload',warn);
  return ()=>{window.removeEventListener('omnidocs:before-route',leave);window.removeEventListener('beforeunload',warn);};
 },[editing,busy]);
 async function save(input:Input){
  if(!csrf||busy)return;
  if(!input.name.trim()){report('Enter a '+label+' name.');return;}
  if(table&&input.fields.Columns?.split('\n').some(row=>row.startsWith('… '))){report('Enter a name for each column.');return;}
  if(table){
   const names=input.fields.Columns?.split('\n').map(row=>row.trim().split(/\s+/)[0]).filter(Boolean)??[];
   if(!names.length){report('Add a column to the table.');return;}
   if(new Set(names).size!==names.length){report('Give each column a unique name.');return;}
  }
  const result=recordInput.safeParse(input);
  if(!result.success){report(result.error.issues[0].message);return;}
  const payload=result.data;
  const base='/api/spaces/'+space+'/engineering';
  wait(true);report('');
  try{
   const result=await pageRequest<{id:string}>(base+'?returnId=1',csrf,payload);
   saved.current=true;edit(undefined);onSaved();
   try{update(await pageRequest<Board>(base));open(result.id);}
   catch{report('Saved. Reload to see the updated diagram.');}
  }catch(e){report((e as Error).message);}
  finally{wait(false);}
 }
 const value=editing??current;
 const Icon=wire?FrameCorners:machine?FlowArrow:table?Database:ArrowsLeftRight;
 const label=wire?'wireframe':machine?'state machine':table?'table':'sequence';
 const cancel=()=>{if(!busy){
  saved.current=true;edit(undefined);report('');
  if(startEditing)location.hash=diagramUrl(space,kind,id);
 }};
 const {show,rememberSelection,popup}=useCanvasActions(value,editable&&!busy);
 const create={label:'New '+label,run:()=>start(creating())};
 function itemActions(target:string){
  return [{label:'Open '+label,run:()=>open(target)},...editable?[
   {label:'Edit '+label,run:()=>{location.hash=diagramUrl(space,kind,target)+'/edit';}},create]:[]];
 }
 const links=value?.links??[];
 return <>
  <main className="main-workspace">
   {toolbar}
   <div className="view-header">
    <div><div className="view-eyebrow"><span className="view-type-icon"><Icon size={14}/></span>{title}</div>
     <h1>{editing?<input className="diagram-title" dir="auto" aria-label="Diagram name" placeholder={wire?'Name your wireframe…':machine?'Name your state machine…':table?'Name your table…':'Name your sequence…'} value={editing.name} onChange={e=>change({...editing,name:e.target.value})}/>:<span className="view-title-text" dir="auto">{value?.name||title}</span>}
      <span className="view-badge">{wire?'Prototype':machine?'Lifecycle':table?'Data model':'Interaction'}</span>
      <TimelineButton space={space} initial={kind} focus={current?.id} title={current?.name||title}/></h1>
    </div>
   </div>
   <div className="workspace-editor bpmn-workspace-actions">
    {editing?<>
     <button key="save" type="button" onClick={()=>void save(editing)} className="editor-save" disabled={busy}>Save {label}</button>
     <button disabled={busy} onClick={cancel}>Discard changes</button>
     <button title="Undo" aria-label="Undo diagram change" disabled={!past.length||busy} onClick={()=>{redo([...future,editing]);edit(past.at(-1));history(past.slice(0,-1));report('');}}><ArrowUUpLeft size={17}/></button>
     <button title="Redo" aria-label="Redo diagram change" disabled={!future.length||busy} onClick={()=>{history([...past,editing]);edit(future.at(-1));redo(future.slice(0,-1));report('');}}><ArrowUUpRight size={17}/></button>
     {wire&&editing.id&&!busy&&<WireTeam base={initial.current!} space={space} draft={editing}
      apply={(merged,base)=>{start(merged);initial.current=base;}}
      copy={()=>void save({...editing,id:undefined,revision:0,name:editing.name.slice(0,150)+' (copy)'})}/>}
     {!wire&&<button aria-pressed={inspector} onClick={()=>setInspector(!inspector)}>Advanced</button>}
    </>:editable&&<>
     {current&&<button onClick={()=>start(current)}><NotePencil size={17}/>Edit {label}</button>}
     {table&&csrf&&<DatabaseImport key={space} space={space} csrf={csrf} existing={items} saved={()=>{
      onSaved();
      if(current)location.hash=diagramUrl(space,'table');
      else void pageRequest<Board>('/api/spaces/'+space+'/engineering').then(update).catch(()=>report('Imported. Reload to view the tables.'));
     }}/>}
     <button onClick={()=>start(creating())}><Plus size={17}/>New {label}</button>
    </>}
    {table&&!value&&items.length>0&&drift.controls}
    {!editing&&current&&<CatalogHistory url={'/api/spaces/'+space+'/engineering/'+current.id+'/history'} entry={current} csrf={editable?csrf:null} refresh={async()=>{update(await pageRequest<Board>('/api/spaces/'+space+'/engineering'));onSaved();}}/>}
    {error&&<span role="alert">{error}</span>}
   </div>
   <DiagramMenu.Provider value={show}>
   <div className="canvas-wrapper record-canvas" onPointerDownCapture={rememberSelection} onContextMenu={e=>{
    if(busy||wire&&value)return;
    const node=(e.target as Element).closest<HTMLElement>('.react-flow__node')?.dataset.id;
    if(!value&&node){show(e,'Table',itemActions(node));return;}
    show(e,value?.name||title,editing?[
     {label:'Advanced',run:()=>setInspector(true)},
     {label:'Save '+label,run:()=>void save(editing)}
    ]:[
     ...editable&&current?[{label:'Edit '+label,run:()=>start(current)}]:[],
     ...editable?[create]:[],
     ...current?[{label:'Diagram details',run:()=>setInspector(true)}]:[]
    ]);
   }}>
    {expandButton}
    {table&&!value&&drift.bar}
    {value?wire?<WireCanvas wirePage={wirePage} key={value.id??'new'} value={value} entries={board.entries} space={space} items={graph.items.filter(i=>i.url!==entryUrl(space,value.id??''))} change={editing&&!busy?change:undefined}/>:machine?<MachineCanvas entries={board.entries} space={space} key={value.id??'new'} value={value} change={editing&&!busy?change:undefined} items={graph.items.filter(i=>i.url!==entryUrl(space,value.id??''))} index={graph.index} sources={()=>setInspector(true)}/>:table?<TableMap mapOnly value={value} set={editing&&!busy?change:undefined} space={space} entries={board.entries}/>:
     <VisualSequence value={value} people={links.map(l=>participant(graph,l))} items={graph.items.filter(i=>i.url!==entryUrl(space,value.id??''))} change={editing&&!busy?change:undefined}/>
    :id?<p role="alert">This diagram is unavailable.</p>:!items.length?<p>No {wire?'wireframes':machine?'state machines':table?'tables':'sequences'} yet.</p>:
     table?<DatabaseMap space={space} tables={items} open={drift.active?drift.open:open} drift={drift.active?drift:undefined}/>:<div className="sequence-list">{items.map(e=>
      <button className="view-link" key={e.id} onContextMenu={event=>show(event,e.name,itemActions(e.id))} onClick={()=>open(e.id)}><Icon size={18}/><span dir="auto">{e.name}</span><small>{wire?e.wire?.boxes.filter(b=>!b.parent).length+' screens':machine?(readMachine(e.fields.Definition)?.states.length??0)+' states':e.links.length+' participants'}</small></button>)}</div>}
   </div>
   </DiagramMenu.Provider>{popup}
   <div className="canvas-footer"><div className="legend">{wire?'Wireframes · Shift + click to select multiple · Space + drag to pan':machine?'State machine · Initial → Event → Final':table?'ERD · Foreign key → referenced column':'Sequence · Call →   Reply ⇢   Event ↠'}</div></div>
  </main>
  <aside className="inspector record-inspector" style={!wire&&inspector?undefined:{display:'none'}}>
   <div className="inspector-top"><span>{editing?'Properties':'Diagram details'}</span><button className="icon-button" aria-label="Close details" onClick={()=>setInspector(false)}><X size={17}/></button></div>
   <div className="record-properties eng">
    {editing&&csrf&&!wire?<Editor initial={initial.current!} canvas={{value:editing,set:change}} entries={board.entries} central={false} sources={board.sources}
     {...{space,graph,csrf,busy,save,cancel}}/>:<>
     <h2>{current?(machine?'Linked sources':table?'Columns':'Participants'):title}</h2>
     {current&&table&&<pre>{current.fields.Columns}</pre>}
     {current&&<a className="text-button" href={entryUrl(space,current.id)}>Details &amp; links ↗</a>}
     {current&&table&&<h3>Linked sources</h3>}
     {current?links.map((url,i)=><a key={url} className="view-link" href={url}>{i+1}. {graph.index.get(url)?.name??'Unavailable'}</a>):
      items.map(item=><button className="view-link" key={item.id} onClick={()=>open(item.id)}>{item.name}</button>)}
    </>}
   </div>
  </aside>
 </>;
}
