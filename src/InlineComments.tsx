import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ChatCircleText,ArrowRight} from '@phosphor-icons/react';
import type {Editor} from '@tiptap/core';
import type {Anchor,PageComment} from '../shared/pages';
import {locateQuote} from './PageEditor';

type Props={
 editor:Editor|null;selection:Anchor|null;comments:PageComment[];
 inline:Anchor|null;thread:string;onCompose:(anchor:Anchor)=>void;onOpen:(id:string)=>void;
};
type Point={x:number;y:number};
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(value,max));

function textRects(ed:Editor,anchor:Anchor){
 const match=locateQuote(ed.state.doc,anchor);
 if(!match)return [];
 const start=ed.view.domAtPos(match.from,1),end=ed.view.domAtPos(match.to,-1);
 const range=document.createRange();
 range.setStart(start.node,start.offset);
 range.setEnd(end.node,end.offset);
 return Array.from(range.getClientRects()).filter(rect=>rect.width>0&&rect.height>0);
}

// Keep the vertical segment in the paper margin, away from subsequent lines.
function connector(source:DOMRect,target:DOMRect,content:DOMRect){
 const x=source.right,y=source.bottom-1;
 if(target.left>source.right+30){
  const tx=target.left,ty=clamp(y,target.top+16,target.bottom-16);
  const bend=clamp(content.right+14,x+12,tx-14);
  return {x,y,tx,ty,d:`M${x} ${y} H${bend-10} C${bend+8} ${y} ${bend-8} ${ty} ${bend+10} ${ty} H${tx}`};
 }
 const left=source.left-content.left<content.right-source.right;
 const start=left?source.left:source.right;
 const edge=left?Math.min(content.left-12,target.left-9):Math.max(content.right+12,target.right+9);
 const tx=left?target.left:target.right;
 const above=target.top<source.top;
 const ty=above?target.bottom-18:target.top+18;
 const dx=left?-7:7,dy=above?-7:7;
 return {x:start,y,tx,ty,d:`M${start} ${y} H${edge-dx} Q${edge} ${y} ${edge} ${y+dy} V${ty-dy} Q${edge} ${ty} ${edge-dx} ${ty} H${tx}`};
}

export function InlineComments({editor,selection,comments,inline,thread,onCompose,onOpen}:Props){
 const [hover,setHover]=useState(''),[icon,place]=useState<Point>(),[line,draw]=useState<ReturnType<typeof connector>>();
 const card=useRef<HTMLDivElement>(null),host=useRef<HTMLDivElement>(null);
 const timer=useRef<number|undefined>(undefined);
 const preview=comments.find(c=>c.id===hover&&!c.resolved&&c.anchor);
 const active=preview??comments.find(c=>c.id===thread&&!c.resolved);
 const anchor=preview?.anchor??inline??active?.anchor;
 function keep(){window.clearTimeout(timer.current);}
 function hide(){keep();timer.current=window.setTimeout(()=>setHover(''),380);}

 useEffect(()=>{
  const main=host.current!.closest('.pg-main')!;
  function enter(event:Event){
   const el=(event.target as Element).closest<HTMLElement>('.pg-highlight');
   if(!el?.dataset.thread||inline||selection)return;
   keep();setHover(el.dataset.thread);
  }
  function exit(event:Event){
   if((event.target as Element).closest('.pg-highlight'))hide();
  }
  function escape(event:KeyboardEvent){if(event.key==='Escape')setHover('');}
  main.addEventListener('mouseover',enter);
  main.addEventListener('mouseout',exit);
  window.addEventListener('keydown',escape);
  return ()=>{
   keep();main.removeEventListener('mouseover',enter);main.removeEventListener('mouseout',exit);
   window.removeEventListener('keydown',escape);
  };
 },[inline,selection]);
 useEffect(()=>{setHover('');},[selection,thread,inline]);

 useLayoutEffect(()=>{
  if(!selection&&!anchor){place(undefined);draw(undefined);return;}
  const main=host.current!.closest<HTMLElement>('.pg-main')!;
  const panel=main.parentElement!.querySelector<HTMLElement>('.pg-panel');
  let frame=0,positioned=false;
  function update(){
   const ed=editor;
   if(!ed||ed.isDestroyed){draw(undefined);return;}
   const box=main.getBoundingClientRect();
   const top=Math.max(box.top,0),bottom=Math.min(box.bottom,innerHeight);
   const visible=(rect:DOMRect)=>rect.bottom>top&&rect.top<bottom;
   const last=selection&&textRects(ed,selection).filter(visible).at(-1);
   place(last?{x:clamp(last.right-16,box.left+6,box.right-42),y:last.top-44>top?last.top-44:last.bottom+5}:undefined);
   const target=card.current??(inline?panel?.querySelector('form .pg-quote, form textarea'):document.getElementById('thread-'+thread));
   if(!target||!anchor){draw(undefined);return;}
   const fragments=textRects(ed,anchor);
   if(panel&&!preview&&fragments.length&&!fragments.some(visible)&&!positioned){
    main.scrollTop+=fragments[0].top-top-(bottom-top)/3;
    positioned=true;
    schedule();return;
   }
   positioned=true;
   const source=fragments.filter(visible).at(-1);
   if(card.current){
    card.current.style.visibility=source?'visible':'hidden';
    if(!source){draw(undefined);return;}
    const {width,height}=card.current.getBoundingClientRect();
    const left=box.right-width-14;
    const beside=left>source.right+32;
    const above=source.bottom+height+28>bottom&&source.top-height-24>top;
    const y=beside?source.top-18:above?source.top-height-22:source.bottom+22;
    card.current.style.left=left+'px';
    card.current.style.top=clamp(y,top+6,bottom-height-6)+'px';
   }
   const rect=target.getBoundingClientRect();
   const bounds=panel&&!card.current?panel.getBoundingClientRect():null;
   if(!source||!rect.width||bounds&&(rect.bottom<=bounds.top||rect.top>=bounds.bottom||bounds.top<=source.top&&bounds.left<=source.right)){
    draw(undefined);return;
   }
   draw(connector(source,rect,ed.view.dom.getBoundingClientRect()));
  }
  function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(update);}
  update();schedule();
  const observer=new ResizeObserver(schedule);
  observer.observe(main);observer.observe(main.querySelector('.pg-content')!);
  if(panel)observer.observe(panel.querySelector('fieldset')!);
  if(card.current)observer.observe(card.current);
  window.addEventListener('scroll',schedule,true);window.addEventListener('resize',schedule);
  return ()=>{
   cancelAnimationFrame(frame);observer.disconnect();
   window.removeEventListener('scroll',schedule,true);window.removeEventListener('resize',schedule);
  };
 },[editor,selection,anchor,thread,inline,preview]);
 return <div ref={host}>
  {icon&&selection&&<button className="pg-comment-add" title="Comment on selection" aria-label="Comment on selection"
   style={{left:icon.x,top:icon.y}} onMouseDown={e=>e.preventDefault()} onClick={()=>onCompose(selection)}>
   <ChatCircleText size={23} weight="duotone"/>
  </button>}
  {line&&<svg className="pg-connector" aria-hidden="true">
   <path d={line.d} stroke="var(--pg-paper)" strokeWidth="5"/>
   <path d={line.d} stroke="currentColor" strokeWidth="2"/>
   <circle cx={line.x} cy={line.y} r="3.5"/><circle cx={line.tx} cy={line.ty} r="4"/>
  </svg>}
  {preview&&<div className="pg-comment-card" ref={card} onMouseEnter={keep} onMouseLeave={hide} onFocus={keep} onBlur={hide}>
   <strong dir="auto">{preview.author}</strong><small>{new Date(Number(preview.created)).toLocaleString()}</small>
   <p dir="auto">{preview.body}</p>
   {comments.filter(c=>c.reply===preview.id).map(c=><blockquote key={c.id}><strong dir="auto">{c.author}</strong><p dir="auto">{c.body}</p></blockquote>)}
   <button onClick={()=>{setHover('');onOpen(preview.id);}}>Open thread <ArrowRight/></button>
  </div>}
 </div>;
}
