import {useEffect,useState,type ReactNode,type DragEvent} from 'react';
import {FolderSimple,FolderSimplePlus,FilePlus,FileText,CaretRight,CaretDown} from '@phosphor-icons/react';
import {folderPath,folderProblem,removeFolder,type Wire,type Box} from '../shared/wireframe';

type Props={wire:Wire;current:Box;editable:boolean;commit:(wire:Wire)=>void;focus:(box:Box)=>void;create:(preset:string,folder?:string)=>void};
type Target={kind:'folder'|'page';id:string};
const mime='application/x-omnidocs-page';
export function WirePages({wire,current,editable,commit,focus,create}:Props){
 const folders=wire.folders??[],pages=wire.boxes.filter(b=>!b.parent);
 const [active,pick]=useState<string>(),[closed,fold]=useState<string[]>([]),[error,report]=useState('');
 const [mode,edit]=useState<'folder'|'page'|'rename'|'move'|'remove'>(),[name,write]=useState('');
 const [over,highlight]=useState<string>();
 const selected=folders.find(f=>f.id===active);
 const dest=selected?.id??(active===''?undefined:current.folder);
 const target:Target=selected?{kind:'folder',id:selected.id}:{kind:'page',id:current.id};
 const title=selected?.name??current.text;
 function reveal(id?:string,w=wire){
  const chain=folderPath(w,id);
  fold(prev=>prev.filter(key=>!chain.some(f=>f.id===key)));
 }
 useEffect(()=>{pick(undefined);reveal(current.folder);edit(undefined);report('');},[current.id,current.folder,editable]);
 function open(action?:typeof mode){
  write(action==='rename'?title:'');edit(action);report('');
 }
 function save(next:Wire){
  const issue=folderProblem(next);
  if(issue){report(issue);return false;}
  commit(next);open();return true;
 }
 function move(item:Target,parent?:string){
  const next=item.kind==='folder'?{...wire,folders:folders.map(f=>f.id===item.id?{...f,parent}:f)}:
   {...wire,boxes:wire.boxes.map(b=>b.id===item.id&&!b.parent?{...b,folder:parent}:b)};
  if(save(next))reveal(parent,next);
 }
 function submit(){
  const text=name.trim();
  if(!text)return;
  if(mode==='rename'){
   save(selected?{...wire,folders:folders.map(f=>f===selected?{...f,name:text}:f)}:
    {...wire,boxes:wire.boxes.map(b=>b.id===current.id?{...b,text}:b)});
  }else{
   const fresh={id:crypto.randomUUID(),parent:dest,name:text};
   const next={...wire,folders:[...folders,fresh]};
   if(save(next)){pick(fresh.id);reveal(fresh.id,next);}
  }
 }
 function drag(e:DragEvent,item:Target){
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData(mime,JSON.stringify(item));
 }
 function drop(id=''){
  return {
   'data-over':over===id,
   onDragOver:(e:DragEvent)=>{if(editable&&e.dataTransfer.types.includes(mime)){e.preventDefault();highlight(id);}},
   onDragLeave:()=>highlight(undefined),
   onDrop:(e:DragEvent)=>{
    e.preventDefault();highlight(undefined);
    if(!editable)return;
    try{
     const item=JSON.parse(e.dataTransfer.getData(mime));
     if(item&&(item.kind==='folder'||item.kind==='page')&&typeof item.id==='string')move(item,id||undefined);
    }catch{report('Drag a page or folder here.');}
   }
  };
 }
 function tree(parent?:string):ReactNode{
  return <>
   {folders.filter(f=>f.parent===parent).map(f=>{
    const collapsed=closed.includes(f.id);
    return <div key={f.id}>
     <div className="wf-folder" {...drop(f.id)}>
      <button aria-expanded={!collapsed} aria-label={'Toggle folder '+f.name} onClick={()=>fold(collapsed?closed.filter(id=>id!==f.id):[...closed,f.id])}>{collapsed?<CaretRight/>:<CaretDown/>}</button>
      <button className="wf-file" title={f.name} draggable={editable} onDragStart={e=>drag(e,{kind:'folder',id:f.id})}
       aria-pressed={selected===f} onClick={()=>{pick(f.id);open();reveal(f.id);}}><FolderSimple/><bdi>{f.name}</bdi></button>
     </div>
     {!collapsed&&<div className="wf-branch">{tree(f.id)}</div>}
    </div>;
   })}
   {pages.filter(p=>p.folder===parent).map(p=><button key={p.id} className="wf-file" title={p.text} aria-pressed={active!==''
    &&!selected&&p.id===current.id} draggable={editable} onDragStart={e=>drag(e,{kind:'page',id:p.id})}
    onClick={()=>{pick(undefined);open();focus(p);}}><FileText/><bdi>{p.text}</bdi></button>)}
  </>;
 }
 return <section className="wf-pages" aria-label="Wireframe pages">
  <button className="wf-root" {...drop()} aria-pressed={active===''} onClick={()=>{pick('');open();}}>Pages · {pages.length}</button>
  <div className="wf-tree">{tree()}</div>
  {editable&&<>
   <small dir="auto">In {folderPath(wire,dest).map(f=>f.name).join(' / ')||'Pages'}</small>
   <div className="wf-row">
    <button onClick={()=>open('folder')}><FolderSimplePlus/> Folder</button>
    <button onClick={()=>open('page')}><FilePlus/> Page</button>
   </div>
   {active!==''&&<div className="wf-page-actions">
    <button onClick={()=>open('rename')}>Rename</button>
    <button onClick={()=>open('move')}>Move</button>
    {selected&&<button onClick={()=>open('remove')}>Remove</button>}
   </div>}
   {mode&&<div className="wf-page-edit">
    {(mode==='folder'||mode==='rename')&&<>
     <input autoFocus dir="auto" aria-label="Name" placeholder="Folder name" value={name} maxLength={mode==='rename'&&!selected?4000:120}
      onChange={e=>write(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();submit();}if(e.key==='Escape')open();}}/>
     <button disabled={!name.trim()} onClick={submit}>{mode==='folder'?'Create folder':'Apply name'}</button>
    </>}
    {mode==='page'&&['Mobile','Tablet','Desktop'].map(p=><button key={p} onClick={()=>{reveal(dest);create(p,dest);open();}}>{p}</button>)}
    {mode==='move'&&<label>Move {title} to<select aria-label="Move to" value="choose" onChange={e=>move(target,e.target.value||undefined)}>
     <option disabled value="choose">Choose folder…</option><option value="">Pages</option>
     {folders.filter(f=>!selected||!folderPath(wire,f.id).includes(selected)).map(f=><option key={f.id} value={f.id}>{folderPath(wire,f.id).map(a=>a.name).join(' / ')}</option>)}
    </select></label>}
    {mode==='remove'&&selected&&<>Keep all pages and move contents up one level?
     <button onClick={()=>{save(removeFolder(wire,selected.id));pick(selected.parent??'');}}>Remove folder</button></>}
    <button onClick={()=>open()}>Cancel</button>
   </div>}
   {error&&<em role="alert">{error}</em>}
  </>}
 </section>;
}
