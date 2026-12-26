import {Component,useMemo,useState,type ReactNode} from 'react';
import {diffLines} from 'diff';
import {compileModel,type SourceFile} from '../../shared/model';
import {readLayoutState} from '../../shared/layout-state';
import {DiagramCanvas} from '../Canvas';
import {DatabaseMap} from '../EngineeringDiagrams';
import {MachineCanvas} from '../MachineCanvas';
import {Sequence} from '../Engineering';
import {WireCanvas} from '../WireCanvas';
import {WireSidebarProvider} from '../WireSidebar';
import type {Snapshot} from './sources';

export class PreviewBoundary extends Component<{children:ReactNode;fallback:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?this.props.fallback:this.props.children;}
}
const noop=()=>{};
function Architecture({files,initial}:{files:SourceFile[];initial?:string}){
 const model=useMemo(()=>compileModel(files),[files]);
 const layout=useMemo(()=>readLayoutState(files),[files]);
 const [id,choose]=useState(initial);
 const view=model.views.find(v=>v.id===id)??model.views.find(v=>v.id===model.project.home)??model.views[0];
 if(initial&&!model.views.some(v=>v.id===initial))return <p role="status">This view is absent from this architecture version.</p>;
 if(!view)return <pre>{files.map(f=>f.content).join('\n')}</pre>;
 return <><select aria-label="Snapshot view" value={view.id} onChange={event=>choose(event.target.value)}>
  {model.views.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}
 </select><div className="canvas-wrapper">
  <DiagramCanvas key={view.id} readOnly model={model} view={view} positions={new Map(Object.entries(layout.layouts))}
   connectionPorts={layout.connections} navigationRevision={0} selection={null} onEntity={noop} onRelation={noop} onLayoutSave={noop}/>
 </div></>;
}
export function Preview({data,space,view}:{data:Snapshot;space:string;view?:string}){
 const e=data.entry;
 const text=<pre>{data.text}</pre>;
 return <div className="tm-sheet">
  {data.notice&&<small>{data.notice}</small>}
  <PreviewBoundary fallback={text}>
   {data.files?<Architecture files={data.files} initial={view}/>:data.tables?
    <div className="record-canvas"><DatabaseMap space={space} tables={data.tables} open={noop}/></div>:
    e?.kind==='sequence'?<Sequence participants={e.links.map((url,i)=>({url,kind:'participant',name:data.names?.[i]||'Participant '+(i+1),detail:''}))} value={e.fields.Messages}/>:
    e?.kind==='machine'?<div className="record-canvas"><MachineCanvas space={space} entries={[]} items={[]} index={new Map()} value={e} sources={noop}/></div>:
    e?.wire?<div className="record-canvas"><WireSidebarProvider><WireCanvas value={e} space={space} entries={[]} items={[]}/></WireSidebarProvider></div>:text}
  </PreviewBoundary>
 </div>;
}
export function Changes({before,after}:{before:Snapshot;after:Snapshot}){
 const lines=useMemo(()=>diffLines(before.text,after.text,{maxEditLength:2500,timeout:600}),[before,after]);
 if(!lines)return <p>Large revision. Use side by side to inspect both snapshots.</p>;
 const delta=lines.filter(line=>line.added||line.removed);
 return <div className="tm-changes">
  {(before.notice||after.notice)&&<small>{before.notice} {after.notice}</small>}
  {!delta.length?<p>No visible text changes in these snapshots.</p>:lines.map((l,i)=>l.added?<ins key={i}>{l.value}</ins>:l.removed?<del key={i}>{l.value}</del>:
   <span key={i}>{l.value.length>650?l.value.slice(0,200)+'\n…\n'+l.value.slice(-200):l.value}</span>)}
 </div>;
}
