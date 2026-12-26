import {createContext,useCallback,useContext,useEffect,useRef,useState,type MouseEvent as ReactMouseEvent,type PointerEvent} from 'react';
import {createPortal} from 'react-dom';
import {CanvasContextMenu,type ContextAction} from './CanvasContextMenu';

type Show=(event:ReactMouseEvent|MouseEvent,title:string,actions:ContextAction[])=>void;
export const DiagramMenu=createContext<Show>(()=>{});
export const useDiagramMenu=()=>useContext(DiagramMenu);

export function useCanvasActions(value:unknown,editable:boolean){
 const [menu,set]=useState<{x:number;y:number;title:string;actions:ContextAction[]}>();
 const close=useCallback(()=>set(undefined),[]);
 useEffect(()=>close(),[value,editable,close]);
 useEffect(()=>{
  if(!menu)return;
  window.addEventListener('resize',close);
  window.addEventListener('hashchange',close);
  return()=>{window.removeEventListener('resize',close);window.removeEventListener('hashchange',close);};
 },[menu,close]);
 // Some column inputs select their entire value on focus, including on a right click.
 const initialSelection=useRef<{field:HTMLInputElement;selected:boolean} | null>(null);
 function rememberSelection(event:PointerEvent){
  const field=event.target;
  initialSelection.current=field instanceof HTMLInputElement
   ?{field,selected:field===document.activeElement&&field.selectionStart!==field.selectionEnd}:null;
 }
 const show:Show=(event,title,actions)=>{
  const el=event.target;
  if(!actions.length||!(el instanceof Element)||el.closest('dialog,textarea,select,[contenteditable=true]'))return;
  const before=initialSelection.current;
  if(el instanceof HTMLInputElement && (before?.field===el?before.selected:el.selectionStart!==el.selectionEnd))return;
  event.preventDefault();
  event.stopPropagation();
  set({title,actions,x:event.clientX,y:event.clientY});
 };
 return {show,rememberSelection,popup:menu&&createPortal(<CanvasContextMenu {...menu} onClose={close}/>,document.body)};
}

export function editField(root:Element,selector='input'){
 const field=root.querySelector<HTMLInputElement>(selector);
 field?.focus();
 field?.select();
}
