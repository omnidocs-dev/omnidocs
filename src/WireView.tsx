import {useEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {screenName,palette,container,overlays,type Box,type Wire,type Interaction} from '../shared/wireframe';
import {choices,guardResult,type Machine} from '../shared/machine';
import {simulationInput} from '../shared/machine-variables';
import {EventForm} from './MachineVariables';

export function geometry(b:Box,parent?:Box):CSSProperties{
 const flow=parent?.layout&&parent.layout!=='Free';
 return {position:flow?'relative':'absolute',left:flow?undefined:b.x,top:flow?undefined:b.y,width:b.fill?'100%':b.w,height:b.h,
 maxWidth:flow?'100%':b.fill?'calc(100% - '+Math.abs(b.x)*2+'px)':undefined,flex:flow&&parent.layout==='Row'&&b.fill?'1 1 0':'0 0 auto',minWidth:0,
 display:b.layout==='Grid'?'grid':flowLayout(b)?'flex':'block',flexDirection:b.layout==='Column'?'column':'row',gap:b.gap??8,
 gridTemplateColumns:'repeat('+(b.columns??2)+',minmax(0,1fr))',padding:flowLayout(b)?12:0};
}
function flowLayout(b:Box){return b.layout&&b.layout!=='Free';}
export const fieldKey=(b:Box)=>b.field||b.id;
const options=(b:Box)=>(b.data||'Option A,Option B,Option C').split(',').map(s=>s.trim());
export function control(b:Box,v:unknown,set:(x:unknown)=>void){
 const t=b.type,label=b.text+(b.required?' *':''),value=String(v??''),items=options(b);
 const props={'aria-label':b.text,value,onChange:(e:{target:{value:string}})=>set(e.target.value)};
 if(palette.Forms.includes(t)){
  if(t==='Checkbox'||t==='Switch')return <label><input type="checkbox" role={t==='Switch'?'switch':undefined} checked={!!v} onChange={e=>set(e.target.checked)}/> {label}</label>;
  return <div className="wf-form">{label}
   {t==='Radio'?<div>{items.map((s,i)=><label key={i}><input type="radio" checked={s===v} onChange={()=>set(s)}/>{s}</label>)}</div>:
    t==='File upload'?<input aria-label={b.text} type="file" onChange={e=>set(e.target.files?.[0]?.name)}/>:
    t==='Textarea'?<textarea {...props} maxLength={b.limit}/>:
    t==='Multi select'?<select multiple aria-label={b.text} value={Array.isArray(v)?v:[]} onChange={e=>set(Array.from(e.target.selectedOptions,o=>o.value))}>{items.map((s,i)=><option key={i}>{s}</option>)}</select>:
    t==='Select'?<select {...props}><option value="">Choose…</option>{items.map((s,i)=><option key={i}>{s}</option>)}</select>:
    <input {...props} type={t==='Date picker'?'date':t==='Time picker'?'time':b.format==='mobile'?'tel':b.format||'text'} placeholder={t==='OTP'?'_ _ _ _ _ _':b.data} maxLength={b.limit} onChange={e=>set(b.format==='number'&&e.target.value!==''?Number(e.target.value):e.target.value)}/>}
  </div>;
 }
 if(container(t))return null;
 const rows=(b.data||'Name,Status,Total\nAlex,Paid,140\nKim,Pending,85').split('\n');
 if(t==='Table'||t==='Data grid')return <table><tbody>{rows.map((r,i)=><tr key={i}>{t==='Data grid'&&<td><input type="checkbox"/></td>}{r.split(',').map((s,k)=><td key={k}>{s}</td>)}</tr>)}</tbody></table>;
 if(t.endsWith('chart')){
  const nums=(b.data||'3,5,4,8,7,10').split(',').slice(0,80).map(x=>Math.max(0,Math.min(100000,+x||0))),max=Math.max(1,...nums);
  let angle=0;
  const stops=nums.map((n,i)=>{const a=angle;angle+=n/Math.max(1,nums.reduce((a,b)=>a+b,0))*360;return 'hsl('+ (165+i*55)+' 42% 60%) '+a+'deg '+angle+'deg';});
  return <>{label}{t==='Pie chart'?<div style={{height:'80%',aspectRatio:1,borderRadius:'50%',background:'conic-gradient('+stops.join(',')+')'}}/>:<svg viewBox="0 0 100 52" width="100%" height="78%">{t==='Line chart'?<polyline fill="none" stroke="currentColor" strokeWidth="2" points={nums.map((n,i)=>[2+i*96/Math.max(1,nums.length-1),51-n/max*48].join(',')).join(' ')}/>:nums.map((n,i)=><rect key={i} x={i*100/nums.length} y={52-n/max*50} width={80/nums.length} height={n/max*50} fill="currentColor"/>)}</svg>}</>;
 }
 if(palette.Navigation.includes(t)||palette.Mobile.includes(t)||t==='List')return <div className="wf-nav" style={{flexDirection:['Sidebar','List'].includes(t)?'column':'row'}}>{(b.data?items:t==='Pagination'?['‹','1','2','3','›']:[label,'Overview','More']).map((s,i)=><button key={i} aria-pressed={v===s} onClick={()=>set(s)}>{s}</button>)}</div>;
 switch(t){
  case 'Divider':return <hr/>;
  case 'Progress':return <progress max={100} value={Number(b.data||65)}/>;
  case 'Skeleton':return <div className="wf-skeleton"/>;
  case 'Image':return <div className="wf-image">▧ {label}</div>;
  case 'Heading':return <strong style={{fontSize:'1.55em'}}>{label}</strong>;
  case 'KPI':return <>{label} <strong>{b.data||'1,240'}</strong></>;
  case 'Arrow':return <span style={{fontSize:28}}>⟶</span>;
  case 'Icon':case 'Avatar':return <span style={{fontSize:24}}>{b.data||'◉'}</span>;
  case 'Dropdown button':return <select {...props}><option value="">{label}</option>{items.map((s,i)=><option key={i}>{s}</option>)}</select>;
  case 'Button':case 'Icon button':return <button className="wf-btn">{t==='Icon button'?'＋ ':''}{label}</button>;
  default:return <span>{v===undefined?label:value}</span>;
 }
}
export function validation(b:Box,v:unknown){
 const s=String(v??'');
 if(!s.trim()||v===false)return b.required?b.error||b.text+' is required':'';
 if((b.limit&&s.length>b.limit)||(b.format==='mobile'&&!/^(?:09\d{9}|\+\d{8,15})$/.test(s))||(b.format==='email'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))||(b.format==='number'&&!Number.isFinite(Number(s)))||(b.type==='OTP'&&!/^\d{4,8}$/.test(s)))return b.error||'Invalid '+b.text;
 return '';
}
type Data=Record<string,unknown>;
export function Play({wire,machine,start,close}:{wire:Wire;machine?:Machine;start:string;close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [trail,go]=useState([start]),[state,move]=useState(machine?.initial||''),[json,write]=useState('{}'),[size,resize]=useState(0);
 const [visible,show]=useState<Record<string,boolean>>({}),[enabled,enable]=useState<Record<string,boolean>>({});
 const [log,record]=useState<string[]>([]),[fail,mock]=useState(false),[epoch,reset]=useState(0);
 const screen=wire.boxes.find(b=>b.id===trail.at(-1))??wire.boxes.find(b=>!b.parent)!;
 const active=(b:Box)=>!b.states?.length||b.states.includes(state);
 const allowed=(b:Box)=>(Object.hasOwn(enabled,b.id)?enabled[b.id]:true)&&(!b.enabled?.length||b.enabled.includes(state));
 const shown=(b:Box)=>active(b)&&(Object.hasOwn(visible,b.id)?visible[b.id]:!b.hidden&&!overlays.includes(b.type));
 const children=(b:Box)=>wire.boxes.filter(c=>c.parent===b.id&&shown(c));
 const controls=(b:Box):Box[]=>children(b).filter(allowed).flatMap(c=>[c,...controls(c)]);
 let values:Data={};
 let valid=true;
 try{const parsed=JSON.parse(json);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))values=parsed;else valid=false;}catch{valid=false;}
 for(const variable of machine?.variables??[])if(variable.default!==undefined&&!Object.hasOwn(values,variable.name))values[variable.name]=variable.default;

 function run(b:Box,on:Interaction['on'],data=values){
  if(!valid){record(['Enter a valid JSON object.']);return;}
  if(on!=='Load')automatic.current=0;
  const messages:string[]=[];
  let current=state;
  function fire(trigger:Interaction['on']):boolean{
   if(trigger==='Submit'){
    const errors=controls(screen).filter(c=>palette.Forms.includes(c.type)).map(c=>validation(c,data[fieldKey(c)])).filter(Boolean);
    if(errors.length){messages.push(...errors);return false;}
   }
   let skipped=false,ran=false;
   for(const a of b.events?.filter(a=>a.on===trigger)??[]){
    const id=a.target!,guard=guardResult(a.condition,data);
    if(guard!==true){skipped=true;messages.push(typeof guard==='string'?guard:'Condition failed · '+a.condition);continue;}
    ran=true;
    switch(a.do){
     case 'Navigate':
      if(!wire.boxes.some(x=>x.id===id&&!x.parent)){messages.push('Choose a destination');return false;}
      if(on==='Load'&&++automatic.current>16){messages.push('Automatic navigation loop stopped');return false;}
      go(t=>[...t,id]);break;
     case 'Back':go(t=>t.length>1?t.slice(0,-1):t);break;
     case 'Open':case 'Show':case 'Hide':case 'Close':show(v=>({...v,[id]:['Open','Show'].includes(a.do)}));break;
     case 'Enable':case 'Disable':enable(v=>({...v,[id]:a.do==='Enable'}));break;
     case 'Toast':messages.push(a.value||b.text);break;
     case 'Mock API':case 'Set data':
      if(a.do==='Mock API'&&fail){messages.push('Mock error');return false;}
      try{data={...data,...JSON.parse(a.value||'{}')};write(JSON.stringify(data));messages.push(a.do+' · OK');}catch{messages.push('Invalid JSON');return false;}
      break;
     case 'Transition':{
      if(!machine){messages.push('Missing machine');return false;}
      const input=simulationInput(machine.variables??[],JSON.stringify(data));
      const step=machine.transitions.find(t=>t.id===id);
      const option=choices(machine,current,input.data??{}).find(o=>o.event===step?.event.trim());
      if(input.error||!step||option?.step?.id!==id){messages.push(input.error||option?.reason||'Transition unavailable');return false;}
      current=step.to;move(current);messages.push(step.event+' → '+machine.states.find(s=>s.id===current)?.name);break;
     }
    }
   }
   return ran||!skipped;
  }
  const ok=fire(on);
  if(b.events?.some(a=>a.on===on&&['Transition','Mock API'].includes(a.do))||on==='Submit')fire(ok?'Success':'Error');
  if(messages.length)record(l=>[...messages,...l].slice(0,30));
  return data;
 }
 useEffect(()=>{dialog.current?.showModal();},[]);
 const last=useRef(''),automatic=useRef(0);
 useEffect(()=>{
  const key=screen.id+':'+epoch;
  if(last.current===key)return;
  last.current=key;
  let context=values;
  for(const b of [screen,...controls(screen)])if(b.events?.some(a=>a.on==='Load'))context=run(b,'Load',context)??context;
 },[screen.id,epoch]);
 function render(b:Box,p?:Box):ReactNode{
  const popup=overlays.includes(b.type),key=fieldKey(b);
  const click=()=>{
   const data=run(b,'Click');
   if(b.events?.some(a=>a.on==='Submit'))run(b,'Submit',data);
  };
  return <div key={b.id} dir={b.rtl===undefined?undefined:b.rtl?'rtl':'ltr'} className="wf-box" data-type={b.type} inert={!allowed(b)} style={{...geometry(b,p),...(!p?{position:'relative',left:0,top:0,width:size||b.w}:{}),...popup?{zIndex:5}:{} }}
   onClick={e=>{e.stopPropagation();click();}} onKeyDown={e=>{if(e.key==='Enter'&&b.type==='Input'){const submit=controls(screen).find(c=>c.events?.some(a=>a.on==='Submit'));if(submit)run(submit,'Submit');}}}>
   {control(b,Object.hasOwn(values,key)?values[key]:undefined,x=>{const data={...values,[key]:x};write(JSON.stringify(data));run(b,'Change',data);})}
   {children(b).map(c=>render(c,b))}
   {popup&&<button className="wf-dismiss" onClick={e=>{e.stopPropagation();show(v=>({...v,[b.id]:false}));}}>×</button>}
  </div>;
 }
 return <dialog className="wf-play" ref={dialog} onCancel={close}>
  <div className="wf-panel"><div className="wf-row"><b>Prototype</b><button onClick={close}>Exit preview</button></div>
   <select aria-label="Screen" value={screen.id} onChange={e=>go([...trail,e.target.value])}>{wire.boxes.filter(b=>!b.parent).map(b=><option key={b.id} value={b.id}>{screenName(wire,b)}</option>)}</select>
   <select aria-label="Preview width" value={size} onChange={e=>resize(+e.target.value)}>{[0,390,768,1440].map((n,i)=><option key={n} value={n}>{['Original','Mobile','Tablet','Desktop'][i]}</option>)}</select>
   <div className="wf-row"><button disabled={trail.length===1} onClick={()=>go(trail.slice(0,-1))}>Back</button><button onClick={()=>{go([start]);move(machine?.initial||'');write('{}');show({});enable({});record([]);mock(false);automatic.current=0;reset(epoch+1);}}>Reset</button></div>
   <label><input type="checkbox" checked={fail} onChange={()=>mock(!fail)}/> Simulate API error</label>
   {machine&&<label>Current state<select value={state} onChange={e=>move(e.target.value)}>{machine.states.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
   <b>Local data</b><EventForm vars={machine?.variables??[]} input={json} write={write}/>
   <div role="status">{log.map((s,i)=><p key={i}>{s}</p>)}</div>
  </div>
  <div className="wf-preview" data-style={wire.style} key={epoch}>{render(screen)}</div>
 </dialog>;
}
