import {useEffect,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import {ArrowsOutSimple,Play as PlayIcon,Stack,Lock,LockOpen,Eye,EyeSlash} from '@phosphor-icons/react';
import {positionCopies,cloneLayers,container,createBox,frame,palette,subtree,type Box,type Wire} from '../shared/wireframe';
import {arrange,fitGroups,groupPath,hitLayer,isGroup,makeGroup,resizeGroup,splitGroup} from '../shared/wire-groups';
import {useDiagramMenu} from './DiagramMenu';
import {entryUrl} from '../shared/engineering';
import {readMachine} from '../shared/machine';
import {control,geometry,Play} from './WireView';
import {useWireSidebar} from './WireSidebar';
import {WirePages} from './WirePages';
import {WirePanel,type StudioProps} from './WirePanel';
import './wire.css';

const presets={Mobile:[390,844],Tablet:[768,1024],Desktop:[1440,900]};
const clamp=(z:number)=>Math.min(3,Math.max(.08,z));
export function WireCanvas(props:StudioProps & {wirePage?:string}){
 const {value,change,space,entries,items}=props;
 const wire=value.wire!,boxes=wire.boxes,frames=boxes.filter(b=>!b.parent);
 const [selection,select]=useState<string[]>([]),[tab,panel]=useState('Design'),[left,sidebar]=useState(change?'Insert':'Layers');
 const [view,viewpoint]=useState({x:40,y:48,z:.75}),[preview,play]=useState(false),[snap,grid]=useState(true),[search,filter]=useState('');
 const menu=useDiagramMenu();
 const [marquee,mark]=useState<number[]>(),[folded,fold]=useState<string[]>([]);
 const [multi,setMulti]=useState(false);
 const [hint,explain]=useState('');
 const [connection,link]=useState<number[]>();
 const [draft,drag]=useState<Box[]>(),[guides,guide]=useState<number[]>([]);
 const viewport=useRef<HTMLDivElement>(null),pan=useRef(false),clipboard=useRef<{layers:Box[];links:string[]}|undefined>(undefined);
 const selected=boxes.filter(b=>selection.includes(b.id)),b=boxes.find(x=>x.id===selection.at(-1))??frames[0],root=frame(b,boxes);
 const path=groupPath(boxes,b),scope=path.at(-1);
 const parent=boxes.find(c=>c.id===b.parent);
 const free=!parent?.layout||parent.layout==='Free';
 const machineEntry=entries.find(e=>entryUrl(space,e.id)===value.links[wire.machine??-1]);
 const machine=machineEntry&&readMachine(machineEntry.fields.Definition);
 const names=new Map(items.map(item=>[item.url,item.name]));
 const drawn=draft??boxes;
 const children=(id?:string)=>drawn.filter(c=>c.parent===id);
 const locked=(c:Box):boolean=>!!c.locked||!!(c.parent&&locked(boxes.find(x=>x.id===c.parent)!));
 function commit(w:Wire,links=value.links){
  const used=new Set([w.machine,...w.boxes.flatMap(c=>c.links?.map(l=>l.ref)??[])]);
  const next=links.filter((_,i)=>used.has(i)),index=(i:number)=>next.indexOf(links[i]);
  change?.({...value,links:next,wire:{...w,machine:w.machine===undefined?undefined:index(w.machine),boxes:w.boxes.map(c=>c.links?.length?{...c,links:c.links.map(l=>({...l,ref:index(l.ref)}))}:c)}});
 }
 function update(list:Box[]){commit({...wire,boxes:fitGroups(list)});}
 useEffect(()=>{explain('');},[selection]);
 function additive(e:{shiftKey:boolean;metaKey:boolean;ctrlKey:boolean}){
  return multi||e.shiftKey||e.metaKey||e.ctrlKey;
 }
 function toggle(c:Box){
  if(selection.includes(c.id)){select(selection.filter(id=>id!==c.id));return;}
  if(selected.length===1&&(!b.parent||b.id===c.parent)){select([c.id]);return;}
  if(selected.some(x=>x.parent!==c.parent)){
   explain('Choose layers in the same frame or container. Clear to start a new selection.');
   return;
  }
  select([...selection,c.id]);
 }
 function enter(c:Box){
  select([c.id]);panel('Design');
  fold(old=>old.filter(id=>!groupPath(boxes,c).some(g=>g.id===id)));
 }
 function exitGroup(){select(scope?[scope.id]:[]);}
 function hit(c:Box,deep=false){return deep?c:hitLayer(boxes,c,scope?.id);}

 function patch(p:Partial<Box>,target=b){
  if(isGroup(target)){
   if(p.w!==undefined||p.h!==undefined){update(resizeGroup(boxes,target,Math.max(16,p.w??target.w),Math.max(16,p.h??target.h)));return;}
   p={...p,group:true};
  }
  const shared=Object.fromEntries(Object.entries(p).filter(([k])=>['text','data','format','limit','required','error'].includes(k)));
  update(boxes.map(c=>c.id===target.id?{...c,...p}:target.symbol&&target.symbol===c.symbol?{...c,...shared}:c));
 }
 const round=(n:number)=>snap?Math.round(n/8)*8:Math.round(n);
 function fit(list=frames){
  const el=viewport.current;if(!el||!list.length)return;
  const x=Math.min(...list.map(c=>c.x)),y=Math.min(...list.map(c=>c.y)),w=Math.max(...list.map(c=>c.x+c.w))-x,h=Math.max(...list.map(c=>c.y+c.h))-y;
  const z=clamp(Math.min((el.clientWidth-72)/w,(el.clientHeight-100)/h,1));
  viewpoint({x:(el.clientWidth-w*z)/2-x*z,y:(el.clientHeight-h*z)/2-y*z+10,z});
 }
 function focusBox(c:Box){enter(c);fit([frame(c,boxes)]);}
 useEffect(()=>{
  const id=requestAnimationFrame(()=>{
   const requested=props.wirePage&&frames.find(f=>encodeURIComponent(f.id)===props.wirePage);
   if(requested)focusBox(requested);else fit();
  });
  return ()=>cancelAnimationFrame(id);
 },[props.wirePage,value.id]);
 const pages={wire,current:root,editable:!!change,commit,
  focus:(c:Box)=>{setMulti(false);focusBox(c);sidebar('Layers');},
  create:(type:string,folder?:string)=>insert(type,root,undefined,undefined,folder??'')};
 useWireSidebar({...pages,id:value.id??'new',name:value.name||'Untitled wireframe'});
 function zoom(factor:number,x=(viewport.current?.clientWidth??0)/2,y=(viewport.current?.clientHeight??0)/2){
  viewpoint(v=>{const z=clamp(v.z*factor);return {z,x:x-(x-v.x)*z/v.z,y:y-(y-v.y)*z/v.z};});
 }
 useEffect(()=>{
  const el=viewport.current!;
  function wheel(e:WheelEvent){
   e.preventDefault();const r=el.getBoundingClientRect();
   if(e.ctrlKey||e.metaKey)zoom(Math.exp(-e.deltaY*.01),e.clientX-r.left,e.clientY-r.top);
   else viewpoint(v=>({...v,x:v.x-e.deltaX,y:v.y-e.deltaY}));
  }
  el.addEventListener('wheel',wheel,{passive:false});return ()=>el.removeEventListener('wheel',wheel);
 },[]);
 function insert(type:string,parent=container(b.type)?b:boxes.find(c=>c.id===b.parent)!,x?:number,y?:number,folder=root.folder){
  const preset=presets[type as keyof typeof presets];
  const screen=!!preset||type==='Frame';
  if(!screen&&locked(parent))return;
  const last=children(parent.id).at(-1);
  const c=createBox(screen?'Frame':type,screen?undefined:parent.id,x??(screen?Math.max(...frames.map(f=>f.x+f.w))+96:24),y??(screen?root.y:last?last.y+last.h+12:24));
  if(screen){c.folder=folder||undefined;[c.w,c.h]=preset??presets.Mobile;c.text=type+' '+(frames.length+1);fit([c]);}
  else if(x===undefined&&c.y+c.h>parent.h)c.y=24;
  update([...boxes,c]);select([c.id]);panel('Design');
 }
 function copy(){
  if(!selected.length){clipboard.current=undefined;return;}
  clipboard.current={layers:subtree(boxes,selection),links:value.links};
 }
 function paste(duplicate=false){
  const clip=clipboard.current;if(!clip)return;
  const links=[...new Set([...value.links,...clip.links])];
  const list=cloneLayers(clip.layers,duplicate?undefined:container(b.type)?b.id:b.parent).map(c=>({...c,links:c.links?.map(l=>({...l,ref:links.indexOf(clip.links[l.ref])}))}));
  const top=list.filter(c=>!list.some(x=>x.id===c.parent));
  for(const copy of top)if(copy.folder&&!wire.folders?.some(f=>f.id===copy.folder))copy.folder=undefined;
  positionCopies(top,boxes);
  if(top.some(c=>c.parent&&!boxes.some(x=>x.id===c.parent&&!locked(x))))return;
  commit({...wire,boxes:[...boxes,...list]},links);select(top.map(c=>c.id));if(!top[0].parent)fit(top);
 }
 function remove(){
  const gone=new Set(subtree(boxes,selection).map(c=>c.id));
  if(!frames.some(c=>!gone.has(c.id))||boxes.some(c=>gone.has(c.id)&&locked(c)))return;
  update(boxes.filter(c=>!gone.has(c.id)).map(c=>({...c,events:c.events?.filter(a=>!a.target||a.do==='Transition'||!gone.has(a.target))})));select([]);
 }
 const reason=selected.length<2?'Shift-click two layers or drag across them inside a frame.':
  !parent||selected.some(c=>c.parent!==b.parent)?'Select layers inside the same parent.':
  selected.some(locked)?'Unlock selected layers first.':!free?'Use Free layout to group positioned layers.':'';
 const groupable=!reason;
 const canSplit=selected.length===1&&b.type==='Container'&&!locked(b);
 function group(){
  if(reason){if(selected.length<2)setMulti(true);explain(selected.length<2?'Click layers to select them, then press Group.':reason);return;}
  const layers=selected.map(c=>c.fill?{...c,w:Math.max(16,parent!.w-2*Math.abs(c.x))}:c);
  const result=makeGroup(boxes,layers);
  if(!result)return;
  setMulti(false);update(result.next);select([result.g.id]);sidebar('Layers');panel('Design');
 }
 function ungroup(){
  if(!canSplit){explain('Select an unlocked group to ungroup it.');return;}
  update(splitGroup(boxes,b));select(children(b.id).map(c=>c.id));
 }
 function lockSelection(){
  if(!selected.length)return;
  const lock=selected.some(c=>!c.locked);
  update(boxes.map(c=>selected.includes(c)?{...c,locked:lock}:c));
 }
 function order(c:Box,offset:number){
  const next=children(c.parent)[children(c.parent).indexOf(c)+offset];
  if(!next||locked(c)||locked(next))return;
  update(boxes.map(x=>x===c?next:x===next?c:x));
 }
 useEffect(()=>{
  function key(e:KeyboardEvent){
   if(preview||(e.target as Element)?.closest('input,textarea,select,[contenteditable=true]'))return;
   if(e.code==='Space'){pan.current=true;e.preventDefault();return;}
   if(!change)return;
   const k=e.key.toLowerCase(),mod=e.metaKey||e.ctrlKey;
   if(mod&&k==='z')document.querySelector<HTMLButtonElement>('[aria-label="'+(e.shiftKey?'Redo':'Undo')+' diagram change"]')?.click();
   else if(mod&&k==='c')copy();
   else if(mod&&k==='v')paste();
   else if(mod&&k==='d'){copy();paste(true);}
   else if(mod&&k==='g')e.shiftKey?ungroup():group();
   else if(k==='delete'||k==='backspace')remove();
   else if(mod&&e.shiftKey&&k==='l')lockSelection();
   else if(k==='escape'){setMulti(false);exitGroup();}
   else if(k==='enter'&&isGroup(b)&&children(b.id).length)enter(children(b.id)[0]);
   else if(k.startsWith('arrow')){
    const d=e.shiftKey?8:1;update(boxes.map(c=>selected.includes(c)&&!locked(c)?{...c,x:c.x+(k==='arrowright'?d:k==='arrowleft'?-d:0),y:c.y+(k==='arrowdown'?d:k==='arrowup'?-d:0)}:c));
   }else return;
   e.preventDefault();
  }
  const up=()=>{pan.current=false;};
  window.addEventListener('keydown',key);window.addEventListener('keyup',up);window.addEventListener('blur',up);
  return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('keyup',up);window.removeEventListener('blur',up);};
 });
 function begin(e:PointerEvent,raw?:Box,resize=false){
  const c=raw&&hit(raw,resize||e.altKey||((e.metaKey||e.ctrlKey)&&!selected.length));

  if(e.button===2)return;
  e.stopPropagation();e.preventDefault();
  const moving=pan.current||!c||e.button===1;
  const sweep=c&&change&&!moving&&!resize&&!c.parent&&!(e.target as Element).closest('.wf-title');
  let ids=selection;
  if(!raw&&!pan.current&&e.button===0)select([]);

  if(c&&!moving){
   if(!resize&&additive(e)&&!sweep){toggle(c);return;}
   ids=selection.includes(c.id)?selection:[c.id];
   select(ids);if(!change||locked(c))return;
  }
  const startX=e.clientX,startY=e.clientY;
  let pending:Box[]|undefined;
  function move(ev:globalThis.PointerEvent){
   const dx=ev.clientX-startX,dy=ev.clientY-startY;
   if(Math.hypot(dx,dy)<3&&!pending)return;
   if(sweep&&c){
    const r=viewport.current!.getBoundingClientRect();
    const x=Math.min(startX,ev.clientX),y=Math.min(startY,ev.clientY),w=Math.abs(dx),h=Math.abs(dy);
    mark([x-r.left,y-r.top,w,h]);
    const hits=new Set<string>();
    for(const node of viewport.current!.querySelectorAll<HTMLElement>('[data-layer]')){
     const rect=node.getBoundingClientRect();
     if(rect.left<x+w&&rect.right>x&&rect.top<y+h&&rect.bottom>y)hits.add(node.dataset.layer!);
    }
    select(children(c.id).filter(k=>hits.has(k.id)&&!locked(k)).map(k=>k.id));
    return;
   }
   if(moving||!c){viewpoint({...view,x:view.x+dx,y:view.y+dy});return;}
   const x=dx===0?c.x:round(c.x+dx/view.z),y=dy===0?c.y:round(c.y+dy/view.z);
   const peers=children(c.parent).filter(p=>!ids.includes(p.id));
   const gx=snap&&dx!==0?peers.find(p=>Math.abs(p.x-x)<5)?.x:undefined,gy=snap&&dy!==0?peers.find(p=>Math.abs(p.y-y)<5)?.y:undefined;
   guide(resize?[]:[gx??NaN,gy??NaN]);
   pending=resize&&isGroup(c)?resizeGroup(boxes,c,Math.max(16,round(c.w+dx/view.z)),Math.max(16,round(c.h+dy/view.z))):boxes.map(p=>resize?p.id===c.id?{...p,w:Math.max(16,round(p.w+dx/view.z)),h:Math.max(16,round(p.h+dy/view.z)),fill:false}:p:
    ids.includes(p.id)&&!locked(p)&&p.parent===c.parent?{...p,x:p.x+(gx??x)-c.x,y:p.y+(gy??y)-c.y}:p);
   drag(pending);
  }
  function finish(ev:globalThis.PointerEvent){
   window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',finish);window.removeEventListener('pointercancel',finish);
   mark(undefined);drag(undefined);guide([]);
   if(ev.type!=='pointerup')return;
   if(pending)update(pending);
   else if(c&&!moving&&!sweep&&ids.length>1)select([c.id]);
  }
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',finish);window.addEventListener('pointercancel',finish);
 }
 function connect(e:PointerEvent,c:Box){
  e.stopPropagation();e.preventDefault();
  const x=e.clientX,y=e.clientY,r=viewport.current!.getBoundingClientRect();
  function move(ev:globalThis.PointerEvent){
   link([x-r.left,y-r.top,ev.clientX-r.left,ev.clientY-r.top]);
  }
  function finish(ev:globalThis.PointerEvent){
   window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',finish);window.removeEventListener('pointercancel',finish);link(undefined);
   if(ev.type==='pointercancel')return;
   const dest=document.elementFromPoint(ev.clientX,ev.clientY)?.closest<HTMLElement>('[data-type=Frame]')?.dataset.layer;
   if(dest&&dest!==frame(c,boxes).id)patch({events:[...c.events??[],{on:'Click',do:'Navigate',target:dest}]},c);
   panel('Flow');
  }
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',finish);window.addEventListener('pointercancel',finish);
 }
 function context(e:React.MouseEvent,c:Box){
  if(!change)return;
  e.stopPropagation();
  const target=hit(c);
  if(!selection.includes(target.id)){
   select([target.id]);
   menu(e,target.text,[
    ...(isGroup(target)&&!locked(target)?[{label:'Ungroup',run:()=>{update(splitGroup(boxes,target));select(children(target.id).map(k=>k.id));}}]:[]),
    {label:target.locked?'Unlock':'Lock',run:()=>patch({locked:!target.locked},target)}
   ]);return;
  }
  menu(e,b.text,[
   ...(groupable?[{label:'Group',run:group}]:[]),
   ...(canSplit?[{label:'Ungroup',run:ungroup}]:[]),
   {label:selected.some(k=>!k.locked)?'Lock':'Unlock',run:lockSelection},
   {label:'Duplicate',run:()=>{copy();paste(true);}},
   {label:'Delete',run:remove}
  ]);
 }
 function render(c:Box,p?:Box):ReactNode{
  if(c.hidden)return null;
  const chosen=selection.includes(c.id);
  const badges=[...c.links?.map(l=>(names.get(value.links[l.ref])||'Unavailable')+(l.path?' · '+l.path:''))??[],
   ...(c.events??[]).map(a=>a.do==='Transition'?machine?.transitions.find(t=>t.id===a.target)?.event||'Transition':a.do==='Navigate'?'→ '+(boxes.find(x=>x.id===a.target)?.text||'?'):a.do),
   ...[...new Set([...c.states??[],...c.enabled??[]])].map(id=>machine?.states.find(s=>s.id===id)?.name||'?')];
  return <div key={c.id} data-layer={c.id} data-type={c.type} dir={c.rtl===undefined?undefined:c.rtl?'rtl':'ltr'} className={'wf-box'+(chosen?' chosen':'')} style={geometry(c,p)} onPointerDown={e=>begin(e,c)}
   data-group={isGroup(c)||undefined} onContextMenu={e=>context(e,c)}
   onDoubleClick={e=>{
    e.stopPropagation();
    if(additive(e))return;
    const target=hit(c);
    if(isGroup(target)){
     const child=target===c?children(c.id)[0]:hitLayer(boxes,c,target.id);
     if(child)enter(child);
    }else if(!scope)focusBox(c);
   }}
   onDragOver={e=>{if(container(c.type))e.preventDefault();}} onDrop={e=>{
    if(!container(c.type)||!change)return;
    e.preventDefault();e.stopPropagation();const type=e.dataTransfer.getData('application/wire');
    if(Object.values(palette).flat().includes(type)){const r=e.currentTarget.getBoundingClientRect();insert(type,c,round((e.clientX-r.left)/view.z),round((e.clientY-r.top)/view.z));}
   }}>
   {isGroup(c)&&chosen&&<b className="wf-group-name">{c.text} · {children(c.id).length}</b>}
   {!p&&<b className="wf-title">{c.text} · {c.w} × {c.h}</b>}
   {!container(c.type)&&<div className="wf-static" inert>{control(c,undefined,()=>{})}</div>}
   {children(c.id).map(k=>render(k,c))}
   {!!badges.length&&<span className="wf-tag" title={badges.join(' / ')}>↗ {badges.join(' · ')}</span>}
   {chosen&&change&&!multi&&selected.length===1&&!locked(c)&&<button className="wf-connect" title="Drag to another frame or click to edit interactions" onPointerDown={e=>connect(e,c)}>→</button>}
   {chosen&&change&&!multi&&selected.length===1&&!locked(c)&&<i className="wf-handle" onPointerDown={e=>begin(e,c,true)}/>}
   {chosen&&Number.isFinite(guides[0])&&<i className="wf-guide vertical"/>}
   {chosen&&Number.isFinite(guides[1])&&<i className="wf-guide"/>}
  </div>;
 }
 function layers(parent?:string,depth=0):ReactNode{
  return (parent?children(parent):[root]).map(c=><div key={c.id}><div className="wf-layer" style={{paddingLeft:depth*8}}>
   {change&&c.parent&&<input className="wf-pick" type="checkbox" aria-label={'Select '+(c.text||c.type)} checked={selection.includes(c.id)} onChange={()=>toggle(c)}/>}
   {isGroup(c)&&<button aria-label={'Toggle '+c.text} aria-expanded={!folded.includes(c.id)} onClick={()=>fold(folded.includes(c.id)?folded.filter(id=>id!==c.id):[...folded,c.id])}>{folded.includes(c.id)?'▸':'▾'}</button>}
   <button style={{flex:1,textAlign:'start',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}} aria-pressed={selection.includes(c.id)} onClick={e=>additive(e)?toggle(c):focusBox(c)}>{c.symbol?'◇ ':c.parent?'':'▣ '}{c.text||c.type}</button>
   {change&&<><button title="Lock layer" onClick={()=>patch({locked:!c.locked},c)}>{c.locked?<Lock/>:<LockOpen/>}</button><button title="Hide layer" onClick={()=>patch({hidden:!c.hidden},c)}>{c.hidden?<EyeSlash/>:<Eye/>}</button></>}
  </div>{!folded.includes(c.id)&&layers(c.id,depth+1)}</div>);
 }
 const symbols=boxes.filter((c,i)=>c.symbol&&boxes.findIndex(x=>x.symbol===c.symbol)===i);
 return <div className="wf-studio">
  <div className="wf-tools">
   {change&&<><select aria-label="Add frame" value="" onChange={e=>insert(e.target.value)}><option disabled value="">＋ Frame</option>{Object.keys(presets).map(t=><option key={t}>{t}</option>)}</select>
   <select aria-label="Visual style" value={wire.style} onChange={e=>commit({...wire,style:e.target.value as Wire['style']})}>{['Sketch','Clean','Wireframe'].map(t=><option key={t}>{t}</option>)}</select>
   <button aria-pressed={multi} className="wf-multi" onClick={()=>{setMulti(!multi);explain('');}}>Multi-select</button>
   <div className="wf-group-tools">
    <button className="wf-group" data-ready={groupable} title={reason||'Group selection · ⌘/Ctrl G'} onClick={group}><Stack/> Group</button>
    <button data-ready={canSplit} title="Ungroup · ⌘/Ctrl Shift G" onClick={ungroup}>Ungroup</button>
   </div>
   <button aria-pressed={snap} onClick={()=>grid(!snap)}>Snap</button></>}
   <button onClick={()=>zoom(.8)}>−</button><button onClick={()=>zoom(1/view.z)}>{Math.round(view.z*100)}%</button><button onClick={()=>zoom(1.25)}>＋</button>
   <button title="Fit all" onClick={()=>fit()}><ArrowsOutSimple/> Fit</button>
   <button className="wf-run" onClick={()=>play(true)}><PlayIcon weight="fill"/> Play</button>
  </div>
  {change&&<div className="wf-selection">
   <button onClick={()=>select([root.id])}>{root.text}</button>
   {path.map(g=><button key={g.id} onClick={()=>select([g.id])}>› {g.text}</button>)}
   <span role="status">{selected.length>0&&<strong>{selected.length} selected · </strong>}{hint||(selected.length>1?reason||'Ready to group':multi?'Click each layer to add or remove it':scope?'Editing inside group · Esc to exit':isGroup(b)?'Double-click a member to edit it':'Use Multi-select or tick layers to group')}</span>
   {selected.length>0&&<button onClick={()=>select([])}>Clear</button>}
   {scope&&<button onClick={exitGroup}>Exit group</button>}
   {selected.length>0&&<button onClick={lockSelection}>{selected.every(c=>c.locked)?'Unlock':'Lock'}</button>}
   {groupable&&<select aria-label="Align and distribute" value="" onChange={e=>{
    const [axis,mode]=e.target.value.split('-');update(arrange(boxes,selected,axis as 'x'|'y',mode as Parameters<typeof arrange>[3]));
   }}><option disabled value="">Align &amp; distribute</option>
    {(['Left','Center horizontally','Right','Top','Center vertically','Bottom','Space horizontally','Space vertically']).map((name,i)=><option key={name} disabled={i>5&&selected.length<3} value={['x-start','x-center','x-end','y-start','y-center','y-end','x-space','y-space'][i]}>{name}</option>)}
   </select>}
  </div>}
  <div className="wf-body">
   <div className="wf-panel wf-library">
    <WirePages {...pages}/>
    <div className="wf-row">{change&&<button aria-pressed={left==='Insert'} onClick={()=>sidebar('Insert')}>＋ Insert</button>}<button aria-pressed={left==='Layers'} onClick={()=>sidebar('Layers')}><Stack/> Layers</button></div>
    {!change||left==='Layers'?<>{layers()}{change&&<div className="wf-row"><button onClick={()=>order(b,-1)}>↑ Earlier</button><button onClick={()=>order(b,1)}>↓ Later</button></div>}</>:<>
     <input type="search" placeholder="Find a component" value={search} onChange={e=>filter(e.target.value)}/>
     {!!symbols.length&&<><b>Reusable</b>{symbols.map(c=><button key={c.id} onClick={()=>{clipboard.current={layers:[c],links:value.links};paste();}}>◇ {c.text}</button>)}</>}
     {Object.entries(palette).map(([title,list])=>{
      const visible=list.filter(t=>t.toLowerCase().includes(search.toLowerCase()));
      return visible.length?<div key={title}><b>{title}</b><div className="wf-grid">{visible.map(t=><button key={t} draggable onDragStart={e=>e.dataTransfer.setData('application/wire',t)} onClick={()=>insert(t)}>{t}</button>)}</div></div>:null;
     })}
    </>}
   </div>
   <div className="wf-viewport" ref={viewport} onPointerDown={e=>begin(e)} data-style={wire.style}>
    <div className="wf-world" style={{transform:'translate('+view.x+'px,'+view.y+'px) scale('+view.z+')'}}>
     <svg width="1" height="1" style={{overflow:'visible',position:'absolute'}}>{drawn.flatMap(c=>c.events?.map((a,i)=>{
      const from=frame(c,drawn),to=drawn.find(t=>t.id===a.target);if(a.do!=='Navigate'||!to||from===to)return null;
      const right=from.x<to.x,x=from.x+(right?from.w:0),y=from.y+from.h/2,end=to.x+(right?0:to.w),ey=to.y+to.h/2;
      return <g key={c.id+i} stroke="#117864" strokeWidth="3" fill="none"><path d={'M'+x+' '+y+' C'+(x+end)/2+' '+y+' '+(x+end)/2+' '+ey+' '+end+' '+ey}/><circle cx={end} cy={ey} r="5" fill="#117864"/></g>;
     })??[])}</svg>
     {children().map(c=>render(c))}
    </div>
    {marquee&&<div className="wf-marquee" style={{left:marquee[0],top:marquee[1],width:marquee[2],height:marquee[3]}}/>}
    {connection&&<svg className="wf-connection"><line x1={connection[0]} y1={connection[1]} x2={connection[2]} y2={connection[3]} stroke="#12816b" strokeWidth="3" strokeDasharray="5 3"/></svg>}
    {change&&!!selected.length&&<div className="wf-floating" onPointerDown={e=>e.stopPropagation()}>
     <button onClick={()=>{copy();paste(true);}}>Duplicate</button><button onClick={remove}>Delete</button>
    </div>}
   </div>
   <div className="wf-panel wf-inspect">
    <div className="wf-tabs">{['Design','Links','Flow','Impact','History'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>panel(t)}>{t}</button>)}</div>
    <WirePanel {...props} change={locked(b)&&!b.locked&&tab!=='History'?undefined:change} {...{tab,b,machine,patch,commit,focusBox}}/>
   </div>
  </div>
  {preview&&<Play wire={wire} machine={machine} start={root.id} close={()=>play(false)}/>}
 </div>;
}
