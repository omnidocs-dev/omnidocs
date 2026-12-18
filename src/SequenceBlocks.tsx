import {editField,useDiagramMenu} from './DiagramMenu';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowsSplit,Plus,X,ArrowUp,ArrowDown,BracketsCurly,NotePencil} from '@phosphor-icons/react';
import {fragments,branchTag,directive,wrapLines,unwrapFrame,type Fragment,type Frame} from '../shared/sequence-blocks';
import './sequence-blocks.css';

type Target={at:number;wrap?:boolean;preset?:Insert};
type Insert=Fragment|'note'|'ref';
const choices={...fragments,note:{name:'Note',hint:'Explain a step'},ref:{name:'Reference',hint:'Name another interaction'}};
const examples:Record<Insert,string>={alt:'Payment accepted',opt:'Receipt requested',loop:'While retries < 3',par:'Reserve stock',break:'Order cancelled',critical:'Commit payment',timeout:'5 seconds',group:'Checkout',note:'Add context…',ref:'Authentication'};
const branchLabels={else:'Otherwise',and:'Parallel task',option:'Exception'};
export function BlockPicker({target,lines,close,insert}:{target:Target;lines:string[];close:()=>void;insert:(lines:string[],branch?:number)=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const [type,select]=useState<Insert>(target.preset??'alt'),[label,rename]=useState(''),[other,branch]=useState(''),[end,until]=useState(target.at+1),[error,report]=useState('');
 const block=type!=='ref'&&type!=='note'?type:undefined;
 const tag=block&&branchTag(block);
 useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
 return <dialog ref={ref} className="source-chooser fragment-picker" aria-label="Sequence logic" onCancel={close}>
  <div><strong>{target.wrap?'Wrap messages':'Insert logic'}</strong><button aria-label="Close logic" onClick={close}><X size={20}/></button></div>
  <form onSubmit={e=>{
   e.preventDefault();
   const text=label.trim();
   if(!text){report('Enter a condition or label.');return;}
   if(!block){
    const next=[...lines];next.splice(target.at,0,type+' '+text);insert(next);return;
   }
   try{insert(wrapLines(lines,target.at,target.wrap?end:target.at,block,text,tag?other.trim()||branchLabels[tag]:undefined),target.at);}
   catch(e){report((e as Error).message);}
  }}>
   <div className="fragment-grid">
    {(Object.keys(choices) as Insert[]).filter(t=>!target.wrap||t!=='note'&&t!=='ref').map(t=>
     <button type="button" key={t} aria-pressed={type===t} onClick={()=>{select(t);branch('');report('');}}>
      <b>{t}</b><span>{choices[t].name}<small>{choices[t].hint}</small></span>
     </button>)}
   </div>
   <label>{type==='note'||type==='ref'||type==='group'?'Label':type==='par'?'First path':'Condition'}
    <input required autoFocus dir="auto" placeholder={examples[type]} value={label} onChange={e=>rename(e.target.value)}/>
   </label>
   {tag&&<label>{tag==='else'?'Else':tag==='and'?'Second path':'Exception'}<input dir="auto" placeholder={branchLabels[tag]} value={other} onChange={e=>branch(e.target.value)}/></label>}
   {target.wrap&&<label>Through message<select value={end} onChange={e=>until(Number(e.target.value))}>
    {lines.map((l,i)=>i>=target.at&&!directive(l)&&<option key={i} value={i+1}>{i+1}. {l.slice(0,55)}</option>)}
   </select></label>}
   {error&&<p role="alert">{error}</p>}
   <button type="submit" className="visual-primary"><Plus/> {target.wrap?'Wrap selection':'Insert '+choices[type].name}</button>
  </form>
 </dialog>;
}

type FrameProps={lines:string[];frames:Map<number,Frame>;editing:boolean;active?:number;write:(next:string[])=>void;
 target:(at?:number)=>void;insert:(at:number)=>void;drop:(end:number)=>void;row:(i:number)=>ReactNode};
export function SequenceBlocks({lines,frames,editing,active,write,target,insert,drop,row}:FrameProps){
 const show=useDiagramMenu();
 function update(i:number,line:string){const next=[...lines];next[i]=line;write(next);}
 function title(i:number){
  const d=directive(lines[i])!;
  const name=d.tag==='alt'?'if':d.tag;
  return <><b>{name}</b>{editing?<input dir="auto" aria-label={name+' label '+(i+1)} placeholder={name==='else'?'Otherwise':'Enter label'} value={lines[i].trimStart().slice(d.tag.length+1)} onChange={e=>update(i,d.tag+' '+e.target.value)}/>:<strong dir="auto">{d.label}</strong>}</>;
 }
 function shift(frame:Frame,direction:number){
  const {start,end}=frame;
  const next=lines.slice();
  const adjacent=direction<0?start-1:end+1;
  if(adjacent<0||adjacent>=lines.length)return;
  const neighbor=direction<0?byEnd.get(adjacent):frames.get(adjacent);
  const marker=directive(lines[adjacent]);
  if(!neighbor&&marker&&marker.kind!=='annotation')return;
  const moved=next.splice(start,end-start+1);
  next.splice(start+direction*(neighbor?neighbor.end-neighbor.start+1:1),0,...moved);
  write(next);
 }
 const byEnd=new Map([...frames.values()].map(f=>[f.end,f]));
 const drawn=new Map<number,ReactNode>();
 function range(start:number,end:number){
  const content:ReactNode[]=[];
  for(let i=start;i<end;i++){
   const frame=frames.get(i);
   if(frame){content.push(drawn.get(i));i=frame.end;continue;}
   if(directive(lines[i])?.kind==='annotation'){
    content.push(<div className="seq-annotation" key={i} onContextMenu={e=>{
     const root=e.currentTarget;
     if(editing)show(e,'Annotation',[
      {label:'Edit label',run:()=>editField(root)},
      {label:'Insert logic after',run:()=>insert(i+1)},
      {label:'Remove annotation',danger:true,run:()=>write(lines.filter((_,n)=>n!==i))}
     ]);
    }}><NotePencil size={16}/>{title(i)}
     {editing&&<button aria-label="Remove annotation" onClick={()=>write(lines.filter((_,n)=>n!==i))}><X/></button>}</div>);
   }else content.push(row(i));
  }
  return content;
 }
 // scanFrames returns inner frames first, so deeply nested input needs no recursion.
 for(const frame of frames.values()){
  const {kind,start,end,branches}=frame,tag=branchTag(kind);
  function addBranch(){
   if(!tag)return;
   const next=lines.slice();next.splice(end,0,tag+' '+branchLabels[tag]);write(next);target(end);
  }
  const addLabel=tag==='else'?'Add else branch':tag==='and'?'Add parallel path':'Add exception';
  drawn.set(start,<section key={start} className="seq-frame" data-kind={kind} aria-label={fragments[kind].name}>
   {branches.map((part,n)=><div className="seq-branch" key={part.start} onContextMenu={e=>{
    if(!editing)return;
    const root=e.currentTarget;
    show(e,lines[part.start],[
     {label:'Edit label',run:()=>editField(root)},
     {label:'Add message here',run:()=>target(part.start)},
     {label:'Add nested block',run:()=>insert(part.end)},
     ...tag?[{label:addLabel,run:addBranch}]:[],
     ...n?[{label:'Merge with previous branch',run:()=>write(lines.filter((_,i)=>i!==part.start))}]:[],
     {label:'Unwrap and keep messages',run:()=>write(unwrapFrame(lines,frame))}
    ]);
   }} data-active={editing&&active===part.start}
    onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();drop(part.end);}}>
    <div className="seq-condition">{title(part.start)}
     {editing&&(n===0?<div>
      <button title="Move block up" aria-label="Move block up" onClick={()=>shift(frame,-1)}><ArrowUp/></button>
      <button title="Move block down" aria-label="Move block down" onClick={()=>shift(frame,1)}><ArrowDown/></button>
      <button title="Remove block and keep messages" onClick={()=>write(unwrapFrame(lines,frame))}>Unwrap</button>
     </div>:<button aria-label="Merge with previous branch" title="Keep messages in previous branch" onClick={()=>write(lines.filter((_,i)=>i!==part.start))}>Merge</button>)}
    </div>
    {range(part.start+1,part.end)}
    {editing&&<div className="seq-add">
     <button aria-pressed={active===part.start} onClick={()=>target(part.start)}><Plus/>Message</button>
     <button onClick={()=>insert(part.end)}><BracketsCurly/>Nested block</button>
    </div>}
   </div>)}
   {tag&&editing&&<button className="seq-another" onClick={addBranch}><ArrowsSplit/>{addLabel}</button>}
  </section>);
 }
 return <>{range(0,lines.length)}</>;
}
