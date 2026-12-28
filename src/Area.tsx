import {createContext,useContext,useState,useRef,useEffect} from 'react';
import {Handle,Position,NodeResizer} from '@xyflow/react';
import {CaretDown,CaretRight,DotsThree,BoundingBox} from '@phosphor-icons/react';
import {portSides} from '../shared/connection-ports';
import type {Area} from '../shared/c4-groups';
import './areas.css';

export type Rect={x:number;y:number;width:number;height:number};
export const AreaActions=createContext({
 edit:false,toggle:(_id:string)=>{},open:(_id:string)=>{},resize:(_id:string)=>{},start:()=>{}
});
export function AreaBox({area,folded,count,selected}:{area:Area;folded:boolean;count:number;selected:boolean}){
 const actions=useContext(AreaActions);
 return <div className="deployment-frame c4-area" data-tone={area.tone} data-folded={folded}>
  {actions.edit&&!folded&&<NodeResizer isVisible={selected} minWidth={310} minHeight={160}
   onResizeStart={actions.start} onResizeEnd={()=>actions.resize(area.id)}/>}
  {portSides.flatMap(side=>{
   const position=Position[({left:'Left',right:'Right',top:'Top',bottom:'Bottom'} as const)[side]];
   return [...(['source','target'] as const).map(type=><Handle key={type+side} id={type+'-'+side} type={type} position={position} isConnectable={false}/>),
    ...[0,1,2].map(slot=><Handle key={side+slot} id={'port-'+side+'-'+slot} type="source" position={position} isConnectable={false}
     style={{[side==='left'||side==='right'?'top':'left']:(25+slot*25)+'%'}}/>)];
  })}
  <div className="area-heading" onDoubleClick={e=>{e.stopPropagation();actions.toggle(area.id);}}>
   <button className="nodrag" aria-label={(folded?'Expand ':'Collapse ')+area.name} aria-expanded={!folded}
    onDoubleClick={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();if(e.detail<2)actions.toggle(area.id);}}>
    {folded?<CaretRight/>:<CaretDown/>}</button>
   <strong dir="auto" title={area.name}>{area.name}</strong><span>{count} {count===1?'item':'items'}</span>
   {actions.edit&&<button className="nodrag" aria-label={'Edit group '+area.name} onClick={()=>actions.open(area.id)}><DotsThree weight="bold"/></button>}
  </div>
  <p dir="auto">{area.description}</p>
 </div>;
}

export function AreaTools({edit,any,selected,draw,create,all,undo,redo}:{edit:boolean;any:boolean;selected:boolean;
 draw:(rect:Rect)=>void;create:()=>void;all:(value:boolean|undefined)=>void;undo?:()=>void;redo?:()=>void}){
 const [show,setShow]=useState(false),[drawing,setDrawing]=useState(false);
 const [rect,setRect]=useState<Rect>(),start=useRef<{x:number;y:number}|undefined>(undefined);
 const root=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  function cancel(e:KeyboardEvent){if(e.key==='Escape'){setDrawing(false);setShow(false);setRect(undefined);}}
  function outside(e:PointerEvent){if(!root.current?.contains(e.target as Node))setShow(false);}
  document.addEventListener('keydown',cancel);document.addEventListener('pointerdown',outside);
  return ()=>{document.removeEventListener('keydown',cancel);document.removeEventListener('pointerdown',outside);};
 },[]);
 if(!any&&!edit)return null;
 return <div ref={root}>
  <button className="canvas-link-labels area-button" aria-expanded={show} onClick={()=>setShow(!show)} aria-label="Groups"><BoundingBox size={17}/><span>Groups</span></button>
  {show&&<div className="area-menu" onClick={()=>setShow(false)}>
   {edit&&<>
    <button onClick={()=>setDrawing(true)}>Add group · Draw area</button>
    <button disabled={!selected} onClick={create}>Group selection　⌘/Ctrl G</button>
    <button disabled={!undo} onClick={undo}>Undo group change</button>
    <button disabled={!redo} onClick={redo}>Redo group change</button>
   </>}
   {any&&<><button onClick={()=>all(true)}>Collapse all groups</button><button onClick={()=>all(false)}>Expand all groups</button><button onClick={()=>all(undefined)}>Use designer defaults</button></>}
  </div>}
  {edit&&drawing&&<div className="area-draw" onPointerDown={e=>{
    e.currentTarget.setPointerCapture(e.pointerId);start.current={x:e.clientX,y:e.clientY};
   }} onPointerMove={e=>{
    const a=start.current;if(!a)return;
    setRect({x:Math.min(a.x,e.clientX),y:Math.min(a.y,e.clientY),width:Math.abs(e.clientX-a.x),height:Math.abs(e.clientY-a.y)});
   }} onPointerCancel={()=>{setDrawing(false);setRect(undefined);start.current=undefined;}}
   onPointerUp={e=>{setDrawing(false);draw(rect??{x:e.clientX,y:e.clientY,width:0,height:0});setRect(undefined);start.current=undefined;}}>
   <span>Drag to draw a group · Esc to cancel</span>
   {rect&&<div style={{position:'fixed',left:rect.x,top:rect.y,width:rect.width,height:rect.height}}/>}
  </div>}
 </div>;
}

export function AreaForm({initial,existing,close,save,remove,fit}:{initial:Area;existing:boolean;close:()=>void;save:(a:Area)=>void;remove:()=>void;fit:()=>void}){
 const [value,set]=useState(initial);
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{dialog.current?.showModal();},[]);
 return <dialog ref={dialog} className="area-dialog" onCancel={close}>
  <form onSubmit={e=>{e.preventDefault();if(value.name.trim())save({...value,name:value.name.trim()});}}>
   <strong>{existing?'Edit group':'New group'}</strong>
   <label>Name<input autoFocus required maxLength={120} value={value.name} onChange={e=>set({...value,name:e.target.value})}/></label>
   <label>Description<textarea maxLength={512} value={value.description} onChange={e=>set({...value,description:e.target.value})}/></label>
   <label>Background and border<select value={value.tone} onChange={e=>set({...value,tone:e.target.value as Area['tone']})}>
    {['blue','sage','amber','neutral'].map(t=><option key={t}>{t}</option>)}</select></label>
   <label><input type="checkbox" checked={value.collapsed} onChange={e=>set({...value,collapsed:e.target.checked})}/> Collapsed by default</label>
   {existing&&<div><button type="button" className="button" onClick={fit}>Fit to content</button><button type="button" className="button" onClick={remove}>Ungroup</button></div>}
   <div><button className="button" type="button" onClick={close}>Cancel</button><button className="button primary" disabled={!value.name.trim()}>{existing?'Save group':'Create group'}</button></div>
  </form>
 </dialog>;
}
