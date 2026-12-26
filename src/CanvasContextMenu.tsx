import {useLayoutEffect, useRef} from 'react';
import {ArrowRight, DotsThree, Trash, type Icon} from '@phosphor-icons/react';

export type ContextAction = {
 quick?:Icon;
 icon?:Icon;
 section?:'level'|'code'|'links'|'view';
 inspect?:boolean;
 label:string;
 run:()=>void;
 disabled?:boolean;
 title?:string;
 danger?:boolean;
};
type MenuProps={
 x:number;y:number;title:string;symbol?:Icon;subtitle?:string;
 actions:ContextAction[];onClose:()=>void;
};
const order={level:1,code:2,links:3,view:4};
const group=(action:ContextAction)=>action.danger?5:action.section?order[action.section]:0;

export function CanvasContextMenu({x,y,title,symbol:Symbol=DotsThree,subtitle,actions,onClose}:MenuProps) {
 const ref=useRef<HTMLDivElement>(null);
 const closeRef=useRef(onClose);
 useLayoutEffect(()=>{closeRef.current=onClose;});
 const items=[...actions].sort((a,b)=>group(a)-group(b));
 useLayoutEffect(()=>{
  const menu=ref.current!;
  const place=()=>{
   menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px';
   menu.style.top=Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))+'px';
  };
  place();
  const observer=new ResizeObserver(place);
  observer.observe(menu);
  window.addEventListener('resize',place);
  menu.scrollTop=0;
  (menu.querySelector<HTMLButtonElement>('button:enabled')??menu).focus({preventScroll:true});
  const close=(event:PointerEvent)=>{if(!menu.contains(event.target as Node))closeRef.current();};
  const escape=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.stopPropagation();closeRef.current();}
  };
  document.addEventListener('pointerdown',close,true);
  document.addEventListener('keydown',escape,true);
  return()=>{
   observer.disconnect();
   window.removeEventListener('resize',place);
   document.removeEventListener('pointerdown',close,true);
   document.removeEventListener('keydown',escape,true);
  };
 },[x,y,title]);
 return <div ref={ref} className="canvas-context-menu" role="menu" tabIndex={-1} aria-label={title} style={{left:x,top:y}}
  onContextMenu={event=>event.preventDefault()}
  onKeyDown={event=>{
   if(event.key==='Tab'){onClose();return;}
   if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
   event.preventDefault();
   const buttons=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')];
   const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
   buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();
  }}>
  <div className="canvas-menu-heading" aria-hidden="true">
   <span><Symbol size={20} weight="duotone"/></span>
   <div>{subtitle&&<small>{subtitle}</small>}<strong title={title} dir="auto">{title}</strong></div>
  </div>
  {items.map((action,i)=>{
   const Glyph=action.quick??action.icon??(action.danger?Trash:ArrowRight);
   return <button key={action.label} type="button" role="menuitem" tabIndex={-1}
    data-divider={i>0&&group(items[i-1])!==group(action)||undefined}
    className={action.danger?'danger':''} disabled={action.disabled} title={action.title}
    onClick={()=>{onClose();action.run();}}>
    <Glyph aria-hidden="true" size={17} weight="bold"/>{action.label}
   </button>;
  })}
 </div>;
}
