import {RepoFileIcon} from './RepoFileIcon';
import {useMemo,useRef,useState} from 'react';
import {CaretDown,CaretRight,Folder,FolderOpen,FileCode,GitBranch,BracketsCurly} from '@phosphor-icons/react';
import {visibleTree,type TreeNode} from '../shared/source-tree';
import type {CodeRow} from '../shared/code-coverage';
const height=36;
type Mode='repos'|'all'|'none';
export function SourceTree({roots,searching,selected,onPick,onPreview}:{roots:TreeNode[];searching:boolean;selected?:CodeRow;onPick:(row:CodeRow)=>void;onPreview:(file:NonNullable<TreeNode['preview']>)=>void}){
 const [mode,setMode]=useState<Mode>(searching?'all':'repos');
 const [exceptions,set]=useState(new Set<string>());
 const [top,scroll]=useState(0),[cursor,focus]=useState(0);
 const ref=useRef<HTMLDivElement>(null);
 const open=(n:TreeNode)=>(mode==='all'||mode==='repos'&&n.kind==='repo')!==exceptions.has(n.id);
 const list=useMemo(()=>visibleTree(roots,open),[roots,mode,exceptions]);
 const index=Math.max(0,Math.min(cursor,list.length-1));
 const start=Math.max(0,Math.min(list.length-20,Math.floor(top/height)-6));
 function toggle(n:TreeNode,expandOnly=false){
  if(n.row)return onPick(n.row);
  if(n.preview&&!expandOnly){
   onPreview(n.preview);
   return;
  }
  const next=new Set(exceptions);
  if(!next.delete(n.id))next.add(n.id);
  set(next);
 }
 function move(i:number){
  const el=ref.current;
  if(!el||i<0||i>=list.length)return;
  focus(i);
  if(i*height<=el.scrollTop)el.scrollTop=i*height;
  else if((i+1)*height>el.scrollTop+el.clientHeight)el.scrollTop=(i+1)*height-el.clientHeight;
  scroll(el.scrollTop);
 }
 function expand(m:Mode){setMode(m);set(new Set());move(0);}
 const total=roots.reduce((n,r)=>n+r.files,0);
 return <div className="intel-results">
 <div className="tree-bar"><strong>{total} {total===1?'file':'files'}</strong><button onClick={()=>expand('none')}>Collapse all</button><button onClick={()=>expand('all')}>Expand all</button></div>
 {!list.length?<p>No matching files or symbols.</p>:<div role="tree" ref={ref} tabIndex={0} aria-label="Repository files" aria-activedescendant={index>=start&&index<start+32?'source-node-'+index:undefined}
 onScroll={e=>scroll(e.currentTarget.scrollTop)} onKeyDown={e=>{
  const {item,parent}=list[index];
  switch(e.key){
   case 'ArrowDown':move(index+1);break;
   case 'ArrowUp':move(index-1);break;
   case 'Home':move(0);break;
   case 'End':move(list.length-1);break;
   case 'ArrowLeft':if(item.children.length&&open(item))toggle(item,true);else move(parent);break;
   case 'ArrowRight':if(item.children.length){if(open(item))move(index+1);else toggle(item,true);}break;
   case 'Enter':case ' ':toggle(item);break;
   default:return;
  }
  e.preventDefault();
 }}>
 <div style={{height:list.length*height,position:'relative'}}>
 {list.slice(start,start+32).map(({item:n,depth},offset)=>{
  const i=start+offset,r=n.row,expanded=open(n);
  const Icon=n.kind==='repo'?GitBranch:n.kind==='folder'?expanded?FolderOpen:Folder:n.kind==='file'?FileCode:BracketsCurly;
  const Arrow=expanded?CaretDown:CaretRight;
  return <button role="treeitem" tabIndex={-1} id={'source-node-'+i} key={n.id} aria-level={depth+1} aria-expanded={n.children.length?expanded:undefined}
   aria-selected={!!r&&r===selected} data-current={i===index} data-kind={n.kind}
   style={{top:i*height,height,paddingLeft:8+Math.min(depth,8)*15}} title={n.path+(n.preview?' · Preview file. Use the arrow to expand symbols.':'')+(n.warning?' · '+n.warning:'')}
   onClick={e=>{focus(i);ref.current?.focus({preventScroll:true});toggle(n,!!n.children.length&&!!(e.target as Element).closest('[data-expand]'));}}>
   <Arrow data-expand="" size={16} style={{visibility:n.children.length?'visible':'hidden'}}/>{n.kind==='file'?<RepoFileIcon path={n.path}/>:<Icon size={17}/>}
   <span>{n.label}</span>
   {r?<><small>{r.symbol.kind} · L{r.symbol.line}</small><em>{r.ignored?'Ignored':!r.eligible?r.state:r.entities.length?'Mapped':'Unmapped'}</em>{['added','changed'].includes(r.state)&&<small>{r.state}</small>}</>:
   <><small>{n.pathOnly&&!n.symbols?'Path only':n.warning?'⚠ Skipped':n.kind==='file'?n.symbols+(n.symbols===1?' symbol':' symbols'):n.files+(n.files===1?' file':' files')}</small><em title="Mapped / eligible symbols">{n.eligible?n.mapped+' / '+n.eligible:'—'}</em></>}
  </button>;
 })}
 </div></div>}
 </div>;
}
