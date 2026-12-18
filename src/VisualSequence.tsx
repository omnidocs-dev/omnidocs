import {editField,useDiagramMenu} from './DiagramMenu';
import {useState,useRef,useEffect} from 'react';
import {BlockPicker,SequenceBlocks} from './SequenceBlocks';
import {scanFrames} from '../shared/sequence-blocks';
import {BracketsCurly,ArrowsSplit,ArrowDown,ArrowUp,ArrowBendUpLeft,ArrowRight,ArrowBendDownRight,Database,UserCircle,Stack,Plus,X,DotsSixVertical,Lightning,MagnifyingGlass} from '@phosphor-icons/react';
import {messages,remapSequence,type Input} from '../shared/engineering';
import type {KnowledgeItem} from '../shared/knowledge';
import './diagram-tools.css';

type Change=(v:Input)=>void;
export function SourceChooser({items,add,table=false,trigger}:{trigger?:React.Ref<HTMLButtonElement>;items:KnowledgeItem[];add:(url:string)=>void;table?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 const [query,filter]=useState('');
 const label=table?'Link table':'Add participant';
 const matches=items.filter(i=>(i.name+' '+i.kind+' '+i.detail).toLowerCase().includes(query.trim().toLowerCase()));
 return <>
  <button ref={trigger} className="visual-primary" onClick={()=>{filter('');ref.current?.showModal();}}><Plus size={16} weight="bold"/>{label}</button>
  <dialog ref={ref} className="source-chooser" aria-label={label}>
   <div><strong>{label}</strong><button aria-label="Close picker" onClick={()=>ref.current?.close()}><X size={20}/></button></div>
   <label><MagnifyingGlass size={18}/><input autoFocus type="search" aria-label="Search sources" placeholder={table?'Find a table…':'Search services, APIs, pages…'} value={query} onChange={e=>filter(e.target.value)}/></label>
   <section>{matches.slice(0,100).map(i=><button key={i.url} onClick={()=>{add(i.url);ref.current?.close();}}>
    {table?<Database size={22}/>:<Stack size={22}/>}<span><bdi>{i.name}</bdi><small>{i.kind}{i.kind==='operation'||table?' · '+i.detail.slice(0,85):''}</small></span><Plus size={18}/>
   </button>)}
   {!matches.length&&<p>{table&&!items.length?'Create and save another table first.':'No matching sources.'}</p>}</section>
  </dialog>
 </>;
}

const kinds=[['->','Call',ArrowRight],['-->','Reply',ArrowBendDownRight],['->>','Event',Lightning]] as const;
export function VisualSequence({value,people,items,change}:{value:Input;people:KnowledgeItem[];items:KnowledgeItem[];change?:Change}){
 const show=useDiagramMenu();
 const trigger=useRef<HTMLButtonElement>(null);
 const participantAction={label:'Add participant',run:()=>trigger.current?.click()};
 const [sender,choose]=useState<number>(),[kind,select]=useState<string>('->'),[problem,report]=useState('');
 const drag=useRef<number|undefined>(undefined),focus=useRef<number|undefined>(undefined),sheet=useRef<HTMLDivElement>(null);
 const text=value.fields.Messages??'',lines=text?text.split('\n'):[];
 const rows=messages(text);
 const {frames,error:structureError}=scanFrames(lines);
 const [picker,pick]=useState<{at:number;wrap?:boolean;preset?:'alt'|'loop'|'note'}>();
 const [active,activate]=useState<number>();
 const destination=[...frames.values()].flatMap(f=>f.branches).find(b=>b.start===active);
 function target(at?:number){
  activate(at);choose(undefined);report('');
  if(at!==undefined)sheet.current?.querySelector<HTMLButtonElement>('.actor')?.focus({preventScroll:true});
 }
 function restructure(list:string[]){target();write(list);}
 function drop(end:number){
  const i=drag.current;
  drag.current=undefined;
  if(i===undefined)return;
  const next=lines.slice(),line=next.splice(i,1)[0];
  next.splice(i<end?end-1:end,0,line);
  restructure(next);
 }
 let number=0;
 const order=rows.map(row=>row&&row.type!=='group'?++number:0);
 const count=people.length;
 useEffect(()=>{choose(undefined);report('');},[count]);
 const slots=Math.max(2,count);
 const sources=items.filter(i=>!value.links.includes(i.url));
 const write=(list:string[])=>{report('');change?.({...value,fields:{...value.fields,Messages:list.join('\n')}});};
 const replace=(i:number,line:string)=>write(lines.map((l,n)=>n===i?line:l));
 function add(url:string){
  report('');choose(undefined);
  change?.({...value,links:[...value.links,url]});
  requestAnimationFrame(()=>{const el=sheet.current;if(el)el.scrollLeft=el.scrollWidth;});
 }
 function remove(index:number){
  const next=value.links.filter((_,n)=>n!==index);
  const updated=text.trim()?remapSequence(text,value.links,next):'';
  if(updated===undefined){report('Remove or redirect messages using this participant first.');return;}
  choose(undefined);report('');
  change?.({...value,links:next,fields:{...value.fields,Messages:updated}});
 }
 function append(from:number,to:number,type:string,at=destination?.end??lines.length){
  focus.current=at;choose(undefined);
  const next=lines.slice();
  next.splice(at,0,from+' '+type+' '+to+': '+(type==='->'?'Request':type==='-->'?'Response':'Event'));restructure(next);
 }
 useEffect(()=>{
  if(focus.current===undefined)return;
  const input=sheet.current?.querySelector<HTMLInputElement>('[data-msg="'+focus.current+'"]');
  input?.focus();input?.select();input?.scrollIntoView({block:'center',inline:'nearest'});focus.current=undefined;
 },[text]);
 function move(i:number,j:number){
  if(j<0||j>=lines.length||i===j)return;
  const next=[...lines];next.splice(j,0,...next.splice(i,1));restructure(next);
 }
 const center=(index:number)=>(index-.5)*100/slots+'%';
 return <>
  {change&&<div className="visual-bar">
   <SourceChooser trigger={trigger} items={sources} add={add}/>
   <div className="message-types">{kinds.map(([op,name,Icon])=><button key={op} aria-pressed={kind===op} onClick={()=>select(op)}><Icon size={16}/>{name}</button>)}</div>
   <button className="logic-button" onClick={()=>pick({at:destination?.end??lines.length})}><ArrowsSplit size={17}/>Logic</button>
   {(sender||destination)&&<button onClick={()=>target()}>Cancel</button>}
  </div>}
  {picker&&change&&<BlockPicker target={picker} lines={lines} close={()=>pick(undefined)} insert={(next,at)=>{
   pick(undefined);write(next);target(at);
   requestAnimationFrame(()=>sheet.current?.querySelector('[data-active="true"]')?.scrollIntoView({block:'center'}));
  }}/>}
  {change&&<div className="visual-hint" role="status">{problem||structureError||<>
   {destination&&<strong>Inside {lines[destination.start]} · </strong>}{(count<2?'Choose two participants to start.':sender?'Choose a receiver for '+people[sender-1]?.name+'.':'Click a sender, then a receiver. Edit messages on the arrows.')}</>}</div>}
  <div className="lifelines" ref={sheet} onContextMenu={e=>{
   if(!change)return;
   const at=destination?.end??lines.length;
   show(e,destination?lines[destination.start]:'Sequence',[
    participantAction,
    {label:'Add message',disabled:count<2,run:()=>append(sender??1,sender===2?1:2,kind)},
    {label:'Add condition',run:()=>pick({at,preset:'alt'})},
    {label:'Add loop',run:()=>pick({at,preset:'loop'})},
    {label:'Add note',run:()=>pick({at,preset:'note'})},
    {label:'All logic blocks',run:()=>pick({at})}
   ]);
  }}>
   <div className="lifeline-grid" style={{minWidth:slots*196}}>
    {people.map((p,i)=><i key={p.url} className="life-line" style={{left:center(i+1)}}/>)}
    <div className="life-heads">
     {people.map((p,i)=><div className="life-head" key={p.url} onContextMenu={e=>change&&show(e,p.name,[
      ...sender?[{label:'Send here',run:()=>append(sender,i+1,kind)}]:[],
      {label:'Send from here',disabled:count<2,run:()=>choose(i+1)},
      {label:'Self call',disabled:count<2,run:()=>append(i+1,i+1,'->')},
      participantAction,
      {label:'Remove participant',danger:true,run:()=>remove(i)}
     ])}>
      <button className="actor" aria-label={'Participant '+(i+1)+' '+p.name} aria-pressed={sender===i+1} disabled={!change||count<2}
       onClick={()=>sender?append(sender,i+1,kind):choose(i+1)}>
       <span>{['person','user','actor'].includes(p.kind)?<UserCircle size={23}/>:['table','database'].includes(p.kind)?<Database size={23}/>:<Stack size={23}/>}</span>
       <span><small>{i+1} · {p.kind}</small><strong dir="auto">{p.name}</strong></span>
      </button>
      {change&&<button className="actor-remove" aria-label={'Remove '+p.name} onClick={()=>remove(i)}><X size={13}/></button>}
     </div>)}
     {change&&count<2&&Array.from({length:2-count},(_,i)=><div className="life-head empty" key={i}><SourceChooser items={sources} add={add}/></div>)}
    </div>
    {change&&!count&&<div className="quick-sources"><strong>Start with a workspace source</strong>
     {sources.slice(0,6).map(i=><button key={i.url} onClick={()=>add(i.url)}><Plus size={14}/><bdi>{i.name}</bdi></button>)}</div>}
    <SequenceBlocks lines={lines} frames={frames} editing={!!change} active={destination?.start} target={target} write={restructure} insert={at=>pick({at})} drop={drop} row={i=>{
     const line=lines[i];
     const row=rows[i],valid=row&&row.type!=='group'&&row.to<=count&&row.from<=count;
     const self=valid&&row.to===row.from;
     const direction=valid&&row.to<row.from?'reverse':'';
     return <div key={i} className="message-track" onContextMenu={e=>{
      if(!change)return;
      const root=e.currentTarget;
      const at=i+1;
      show(e,valid?'Message '+order[i]:'Line '+at,[
       {label:'Edit message',run:()=>editField(root)},
       ...valid?[
        {label:'Add reply',run:()=>append(row.to,row.from,'-->',at)},
        {label:'Insert message after',run:()=>append(row.from,row.to,'->',at)},
        {label:'Wrap in logic',run:()=>pick({at:i,wrap:true})},
        {label:'Reverse direction',disabled:self,run:()=>replace(i,row.to+' '+row.type+' '+row.from+': '+row.label)},
        ...kinds.filter(([op])=>op!==row.type).map(([op,name])=>({label:'Change to '+name,run:()=>replace(i,row.from+' '+op+' '+row.to+': '+row.label)}))
       ]:[],
       {label:'Insert logic after',run:()=>pick({at})},
       {label:'Delete message',danger:true,run:()=>restructure(lines.filter((_,n)=>n!==i))}
      ]);
     }} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();if(drag.current!==undefined)move(drag.current,i);drag.current=undefined;}}>
      {valid?<div className={'signal '+direction+(self?' self':'')} data-type={row.type}
       style={{left:center(Math.min(row.from,row.to)),width:self?'72px':Math.abs(row.to-row.from)*100/slots+'%'}}>
       <div className="signal-label"><small>{order[i]}</small>
        {change?<input dir="auto" aria-label={'Message '+order[i]} data-msg={i} placeholder="Message" value={row.label} onChange={e=>replace(i,row.from+' '+row.type+' '+row.to+': '+e.target.value)}/>:<bdi title={row.label}>{row.label}</bdi>}
       </div>
      </div>:<div className="group-line">{change?<input aria-label={'Line '+(i+1)} value={line} onChange={e=>replace(i,e.target.value)}/>:line}</div>}
      {change&&<div className="signal-tools">
       <span title="Drag to reorder" draggable onDragStart={()=>{drag.current=i;}} onDragEnd={()=>{drag.current=undefined;}}><DotsSixVertical/></span>
       <button aria-label="Move up" disabled={!i} onClick={()=>move(i,i-1)}><ArrowUp/></button>
       <button aria-label="Move down" disabled={i===lines.length-1} onClick={()=>move(i,i+1)}><ArrowDown/></button>
       {valid&&<button aria-label="Wrap in logic" title="Wrap messages in a block" onClick={()=>pick({at:i,wrap:true})}><BracketsCurly/></button>}
       {valid&&<button title="Switch between call, reply and event" aria-label="Change message kind" onClick={()=>replace(i,row.from+' '+kinds[(kinds.findIndex(k=>k[0]===row.type)+1)%3][0]+' '+row.to+': '+row.label)}>{row.type}</button>}
       {valid&&<button aria-label="Add reply"  title="Add reply" onClick={()=>append(row.to,row.from,'-->',i+1)}><ArrowBendUpLeft/></button>}
       <button aria-label="Delete message" onClick={()=>restructure(lines.filter((_,n)=>n!==i))}><X/></button>
      </div>}
     </div>;
    }}/>
    {change&&count>=2&&<button className="quick-message" onClick={()=>append(1,2,kind)}><Plus size={16}/> {kind==='->'?'Add message':kind==='-->'?'Add reply':'Add event'} · 1 → 2{destination?' in '+lines[destination.start]:''}</button>}
   </div>
  </div>
 </>;
}
