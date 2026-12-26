import {lazy,Suspense,useState} from 'react';
import {createPortal} from 'react-dom';
import {ClockCounterClockwise} from '@phosphor-icons/react';
import './trigger.css';

const TimeMachine=lazy(()=>import('./TimeMachine'));
export type TimelineTarget={space:string;initial?:string;focus?:string;view?:string;title:string};
export function TimelineButton(target:TimelineTarget){
 const [open,setOpen]=useState(false);
 const key=JSON.stringify([target.space,target.initial,target.focus,target.view]);
 return <>
  <button type="button" className="tm-trigger" aria-haspopup="dialog" title={'Time Machine · '+target.title} onClick={()=>setOpen(true)}>
   <ClockCounterClockwise size={17} weight="bold"/>Time Machine
  </button>
  {open&&createPortal(<Suspense fallback={null}><TimeMachine key={key} {...target} close={()=>setOpen(false)}/></Suspense>,document.body)}
 </>;
}
