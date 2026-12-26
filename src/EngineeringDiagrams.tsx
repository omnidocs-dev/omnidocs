import {labels,type Report} from '../shared/database/drift';
import type {useDrift} from './SchemaDrift';
import {editField,useDiagramMenu} from './DiagramMenu';
import {Key,Plus,X,Table,LinkSimple} from '@phosphor-icons/react';
import {SourceChooser} from './VisualSequence';
import {useEffect,useRef,useState} from 'react';
import {ReactFlow,useUpdateNodeInternals,Background,Controls,Handle,Position,MarkerType,type NodeProps} from '@xyflow/react';
import {dictionary,entryUrl,messages,type Entry,type Input} from '../shared/engineering';
import {readTables} from '../shared/ddl';

type NodeEditor={value:Input;set:(value:Input)=>void};
function TableNode({data,id}:NodeProps){
 const show=useDiagramMenu();
 const rows=String(data.columns||'').split('\n').filter(row=>row.trim());
 const review=data.review as Report|undefined;
 const editor=data.editor as NodeEditor|undefined;
 const reference=data.reference as ((column:string,type:string)=>void)|undefined;
 const refresh=useUpdateNodeInternals();
 useEffect(()=>refresh(id),[id,data.columns,refresh,!!editor]);
 function update(next:string[],removed?:string){
  if(!editor)return;
  const {value,set}=editor;
  const fields:Input['fields']={...value.fields,Columns:next.join('\n')};
  if(removed&&fields['Foreign keys'])fields['Foreign keys']=fields['Foreign keys'].split('\n').filter(line=>line.trim().split(/\s+/)[0]!==removed).join('\n');
  set({...value,fields});
 }
 function add(){
  let i=rows.length+1;
  while(rows.some(r=>r.trim().split(/\s+/)[0]==='column_'+i))i++;
  update([...rows,'column_'+i+' TEXT']);
  requestAnimationFrame(()=>{const input=document.querySelector<HTMLInputElement>('[data-column="'+rows.length+'"]');input?.focus();input?.select();});
 }
 return <section className={'eng-node visual-table'+(editor?' draft-table':'')}>
  <strong><Table size={17}/>{editor?<input className="nodrag" aria-label="Table name" placeholder="Table name" dir="auto" value={editor.value.name}
   onChange={e=>editor.set({...editor.value,name:e.target.value})}/>:String(data.name)}<small>{rows.length}</small></strong>
  {review&&<aside className="drift-tag" data-drift={review.status}>{labels[review.status]} · {review.rows.filter(r=>r.status!=='sync').length}</aside>}
  {rows.map((row,i)=>{
   const [name,...parts]=row.trim().split(/\s+/);
   const detail=row.trimStart().slice(name.length).trimStart(),pk=/\b(PK|PRIMARY KEY)\b/i.test(detail);
   function patch(column:string,type:string){
    if(!editor)return;
    const {value,set}=editor;
    const next=[...rows];next[i]=column+' '+type;
    const fields:Input['fields']={...value.fields,Columns:next.join('\n')};
    if(column!==name&&fields['Foreign keys']){
     fields['Foreign keys']=fields['Foreign keys'].split('\n').map(line=>line.split(/\s+/)[0]===name?column+line.slice(name.length):line).join('\n');
    }
    set({...value,fields});
   }
   const toggle=()=>patch(name,pk?detail.replace(/\b(PK|PRIMARY KEY)\b/i,'').trim():detail+' PK');
   const remove=()=>update(rows.filter((_,n)=>n!==i),name);
   const delta=review?.rows.find(r=>r.key==='Column '+name);
   return <div key={i} data-drift={delta?.status} title={delta&&labels[delta.status]} onContextMenu={e=>{
    const root=e.currentTarget;
    if(editor)show(e,name,[
     {label:'Rename column',run:()=>editField(root)},
     {label:'Edit type',run:()=>editField(root,'input[list]')},
     {label:pk?'Remove primary key':'Set primary key',run:toggle},
     {label:'Add column',run:add},
     {label:'Delete column',danger:true,run:remove}
    ]);
    else if(reference)show(e,String(data.name)+'.'+name,[
     {label:'Connect columns',run:()=>reference(name,parts[0]||'TEXT')}
    ]);
   }}>
    {data.overview===true?<>
     {(['left','right'] as const).map(side=><span key={side}>
      <Handle type="source" position={side==='right'?Position.Right:Position.Left} id={side+':'+name}/>
      <Handle type="target" position={side==='right'?Position.Right:Position.Left} id={side+':'+name}/>
     </span>)}
    </>:<Handle type={id==='draft'?'source':'target'} position={id==='draft'?Position.Right:Position.Left} id={name}/>}
    {editor?<div className="nodrag column-controls">
     <button title="Primary key" aria-label={'Primary key '+name} aria-pressed={pk} onClick={toggle}><Key size={16}/></button>
     <input className="column-name" data-column={i} aria-label={'Column '+(i+1)} value={name==='…'?'':name} placeholder="Column" onFocus={e=>e.target.select()} onChange={e=>patch(e.target.value.replace(/\s+/g,'_')||'…',detail)}/>
     <input aria-label={'Type '+(i+1)} list="column-types" placeholder="Type" value={detail} onFocus={e=>e.target.select()} onChange={e=>patch(name,e.target.value)}/>
     <button aria-label={'Delete column '+name} onClick={remove}><X size={14}/></button>
    </div>:<div className="column-display">{pk&&<Key size={14}/>}<b>{name}</b><span>{detail}</span>
     {reference&&<button className="nodrag" title="Create a foreign key to this column" aria-label={'Reference '+data.name+'.'+name} onClick={()=>reference(name,parts[0]||'TEXT')}><LinkSimple size={16}/></button>}
    </div>}
   </div>;
  })}
  {review?.rows.filter(r=>r.key.startsWith('Column ')&&r.design===undefined).map(r=>
   <aside key={r.key} className="drift-tag" data-drift={r.status}>{r.code===undefined?'−':'+'} {r.key.slice(7)} · {labels[r.status]}</aside>)}
  {editor&&<><datalist id="column-types">{['UUID','TEXT','BIGINT','INTEGER','BOOLEAN','TIMESTAMP','DATE','JSONB','DECIMAL(12,2)','VARCHAR(255)'].map(t=><option key={t} value={t}/>)}</datalist>
   <button className="nodrag add-column" onClick={add}><Plus size={16}/>Add column</button></>}
 </section>;
}
const nodeTypes={table:TableNode};
type EditorProps={controlsOnly?:boolean;mapOnly?:boolean;value:Input;set?:(next:Input)=>void;entries:Entry[];space:string};
export function TableMap({value,set,entries,space,controlsOnly,mapOnly}:EditorProps){
 const show=useDiagramMenu();
 const trigger=useRef<HTMLButtonElement>(null);
 const {fields}=value;
 const [sql,write]=useState(''),[error,report]=useState(''),[tables,choose]=useState<ReturnType<typeof readTables>>([]);
 const picker=useRef<HTMLDialogElement>(null);
 const [pending,selectKey]=useState<{target:Entry;column:string;type:string}>();
 const related=entries.filter(e=>e.kind==='table'&&value.links.includes(entryUrl(space,e.id)));
 const patch=(changes:Record<string,string>)=>set?.({...value,fields:{...fields,...changes}});
 let positions:Record<string,{x:number;y:number}>={};
 try{positions=JSON.parse(fields.Layout||'{}')??{};}catch{/* use defaults */}
 function reference(target:Entry,column:string,type:string,source?:string){
  const name=source??target.name.trim().replace(/\s+/g,'_')+'_'+column;
  const lines=fields.Columns?.split('\n').filter(Boolean)??[];
  const exists=lines.some(l=>l.trim().split(/\s+/)[0]===name);
  const fk=name+' → '+target.name+'.'+column+' ['+target.id+']';
  patch({Columns:(exists?lines:[...lines,name+' '+type]).join('\n'),'Foreign keys':[...new Set([...keys,fk])].join('\n')});
 }
 const nodes=[value,...related].map((t,i)=>{
  const id=i?t.id!:'draft',p=positions[id];
  return {id,type:'table',position:p&&Number.isFinite(p.x)&&Number.isFinite(p.y)?p:{x:i?440:0,y:i?(i-1)*240:30},data:{name:[t.fields.Database,t.fields.Schema,t.name||'Table'].filter(Boolean).join('.'),columns:t.fields.Columns,reference:i&&set&&mapOnly?(c:string,type:string)=>{selectKey({target:related[i-1],column:c,type});picker.current?.showModal();}:undefined,editor:!i&&set&&mapOnly?{value,set}:undefined}};
 });
 const keys=(fields['Foreign keys']||'').split('\n').filter(Boolean);
 const refs=dictionary(value,related).relations;
 const edges=refs.flatMap((r,i)=>r.target?[{id:String(i),source:'draft',sourceHandle:r.source,target:r.target,targetHandle:r.column,markerEnd:{type:MarkerType.ArrowClosed}}]:[]);
 return <>
  {!mapOnly&&<>
  {refs.some(r=>!r.target)&&<p role="alert">Unresolved or ambiguous foreign key. Link the table and drag between columns to reconnect.</p>}
  {set&&<details><summary>Extract tables from SQL</summary>
   <textarea placeholder="CREATE TABLE …" value={sql} onChange={e=>write(e.target.value)}/>
   <button type="button" onClick={()=>{try{choose(readTables(sql));report('');}catch(e){choose([]);report((e as Error).message);}}}>Read declarations</button>
   {error&&<p role="alert">{error}</p>}
   {tables.map(({name,...columns})=><button type="button" key={name} onClick={()=>set({...value,name,fields:{...fields,...columns}})}>Use {name}</button>)}
  </details>}
  {set&&<small>Link tables below. Drag from a column to a referenced column. Double-click a line to remove it.</small>}
  </>}
  {mapOnly&&set&&<><div className="visual-bar">
   <SourceChooser trigger={trigger} table items={entries.filter(e=>e.kind==='table'&&e.id!==value.id&&!value.links.includes(entryUrl(space,e.id))).map(e=>({name:e.name,kind:'table',url:entryUrl(space,e.id),detail:[e.fields.Database,e.fields.Schema].filter(Boolean).join('.')||e.fields.Columns.split('\n').length+' columns'}))}
    add={url=>set({...value,links:[...value.links,url]})}/>
   <span>{related.length} linked · {edges.length} {edges.length===1?'relationship':'relationships'}</span>
   <dialog className="source-chooser" aria-label="Connect columns" ref={picker} onClose={()=>selectKey(undefined)}>
    <div><strong>Connect columns</strong><button aria-label="Close picker" onClick={()=>picker.current?.close()}><X size={20}/></button></div>
    {pending&&<>
     <p>Choose a column in <bdi>{value.name||'this table'}</bdi> to reference <bdi>{pending.target.name}.{pending.column}</bdi>.</p>
     <section>{(fields.Columns||'').split('\n').filter(row=>row.trim()).map((line,i)=>{
      const [name,...parts]=line.trim().split(/\s+/);
      return <button key={i} onClick={()=>{reference(pending.target,pending.column,pending.type,name);picker.current?.close();}}>
       <LinkSimple size={17}/><span>{name}<small>{parts.join(' ')}</small></span>
      </button>;
     })}</section>
     <button className="visual-primary" onClick={()=>{reference(pending.target,pending.column,pending.type);picker.current?.close();}}>
      <Plus size={16}/>Use {pending.target.name.trim().replace(/\s+/g,'_')}_{pending.column}
     </button>
    </>}
   </dialog>
   {refs.some(r=>!r.target)&&<span role="alert">Unresolved key. Check Advanced.</span>}
  </div><div className="visual-hint">{related.length?'Drag between dots or click a link icon to create a foreign key. Double-click a line to remove it.':'Edit the table directly. Link another table to draw a relationship.'}</div></>}
  {!controlsOnly&&<div className="eng-flow" onContextMenu={e=>{
   if(!set||!mapOnly)return;
   const root=e.currentTarget;
   show(e,value.name||'Table',[
    {label:'Add column',run:()=>root.querySelector<HTMLButtonElement>('.draft-table .add-column')?.click()},
    {label:'Rename table',run:()=>editField(root,'.draft-table strong input')},
    {label:'Link table',run:()=>trigger.current?.click()}
   ]);
  }}><ReactFlow key={related.length+':'+!!set} fitViewOptions={{maxZoom:1.15,padding:0.25}} nodeTypes={nodeTypes} nodes={nodes} edges={edges} fitView minZoom={0.1} nodesDraggable={!!set} nodesConnectable={!!set}
   onNodesChange={changes=>{
    const moves=changes.filter(c=>c.type==='position'&&c.position);
    if(!moves.length)return;
    for(const move of moves)if(move.type==='position'&&move.position)positions[move.id]=move.position;
    patch({Layout:JSON.stringify(positions)});
   }}
   onEdgeContextMenu={(event,edge)=>set&&mapOnly&&show(event,keys[Number(edge.id)]||'Relationship',[
    {label:'Remove relationship',danger:true,run:()=>patch({'Foreign keys':keys.filter((_,i)=>String(i)!==edge.id).join('\n')})}
   ])}
   onEdgeDoubleClick={(_,e)=>patch({'Foreign keys':keys.filter((_,i)=>String(i)!==e.id).join('\n')})}
   onConnect={c=>{
    const target=related.find(t=>t.id===c.target);
    if(target&&c.sourceHandle&&c.targetHandle)patch({'Foreign keys':[...new Set([...keys,c.sourceHandle+' → '+target.name+'.'+c.targetHandle+' ['+target.id+']'])].join('\n')});
   }}><Background/><Controls showInteractive={false}/></ReactFlow></div>}
 </>;
}

export function MessageEditor({value,names,set}:{value:string;names:string[];set:(s:string)=>void}){
 const lines=value?value.split('\n'):[];
 const [drag,start]=useState<number>();
 const save=(i:number,line:string)=>set(lines.map((l,n)=>n===i?line:l).join('\n'));
 return <section><h2>Message order</h2>
  {lines.map((line,i)=>{
   const m=messages(line)[0];
   return <div key={i} className="eng-message" draggable onDragStart={()=>start(i)} onDragEnd={()=>start(undefined)} onDragOver={e=>e.preventDefault()} onDrop={e=>{
    e.preventDefault();if(drag===undefined)return;const next=[...lines];next.splice(i,0,...next.splice(drag,1));set(next.join('\n'));start(undefined);
   }}><span title="Drag to reorder">⠿ {i+1}</span>
    {m&&m.type!=='group'?<>
     <select aria-label="Sender" value={m.from} onChange={e=>save(i,e.target.value+' '+m.type+' '+m.to+': '+m.label)}>{m.from>names.length&&<option disabled value={m.from}>Missing #{m.from}</option>}{names.map((n,j)=><option value={j+1} key={j}>{n}</option>)}</select>
     <select aria-label="Message kind" value={m.type} onChange={e=>save(i,m.from+' '+e.target.value+' '+m.to+': '+m.label)}>{['->','->>','-->'].map(t=><option key={t}>{t}</option>)}</select>
     <select aria-label="Receiver" value={m.to} onChange={e=>save(i,m.from+' '+m.type+' '+e.target.value+': '+m.label)}>{m.to>names.length&&<option disabled value={m.to}>Missing #{m.to}</option>}{names.map((n,j)=><option value={j+1} key={j}>{n}</option>)}</select>
     <input aria-label="Message" value={m.label} onChange={e=>save(i,m.from+' '+m.type+' '+m.to+': '+e.target.value)}/>
    </>:<input value={line} aria-label="Group" onChange={e=>save(i,e.target.value)}/>}
    <button type="button" onClick={()=>set(lines.filter((_,n)=>n!==i).join('\n'))}>Remove</button>
   </div>;
  })}
  <div className="kh-actions">{['1 -> 2: Request','alt success','else error','loop retry','timeout 5s','end'].map(t=><button type="button" key={t} disabled={names.length<2} onClick={()=>set([...lines,t].join('\n'))}>{t==='1 -> 2: Request'?'+ Add message':'+ '+t}</button>)}</div>
 </section>;
}

export function DatabaseMap({space,tables,open,drift}:{drift?:ReturnType<typeof useDrift>;space:string;tables:Entry[];open:(id:string)=>void}){
 const byUrl=new Map(tables.map(t=>[entryUrl(space,t.id),t]));
 const width=Math.ceil(Math.sqrt(tables.length));
 const heights=Array<number>(width).fill(0);
 const nodes=tables.map((t,i)=>{
  const col=i%width;
  const position={x:col*360,y:heights[col]};
  const review=drift?.reports.get(t.id);
  heights[col]+=130+44*t.fields.Columns.split('\n').length+(review?36+32*review.rows.filter(r=>r.key.startsWith('Column ')&&r.design===undefined).length:0);
  return {id:t.id,type:'table',position,style:{opacity:drift&&!drift.visible.has(t.id)?.18:1},data:{review,overview:true,name:[t.fields.Database,t.fields.Schema,t.name].filter(Boolean).join('.'),columns:t.fields.Columns}};
 });
 const relations=tables.flatMap(t=>dictionary(t,t.links.flatMap(url=>byUrl.get(url)??[])).relations.map(r=>({...r,origin:t.id})));
 const positions=new Map(nodes.map(n=>[n.id,n.position.x]));
 const edges=relations.flatMap((r,i)=>{
  if(!r.target)return [];
  const delta=positions.get(r.target)!-positions.get(r.origin)!;
  return [{id:String(i),source:r.origin,target:r.target,type:'smoothstep',
   sourceHandle:(delta<0?'left:':'right:')+r.source,targetHandle:(delta>0?'left:':'right:')+r.column,
   className:'drift-edge-'+(drift?.reports.get(r.origin)?.rows.find(x=>x.key==='Foreign keys')?.status??'none'),
   ariaLabel:r.label,markerEnd:{type:MarkerType.ArrowClosed}}];
 });
 return <>
  <p>{tables.length} tables · {edges.length} relationships · Select a table to inspect it.</p>
  {relations.length>edges.length&&<p role="status">{relations.length-edges.length} unresolved foreign keys</p>}
  <div className="eng-flow"><ReactFlow nodeTypes={nodeTypes} nodes={nodes} edges={edges} fitView minZoom={0.05}
   nodesDraggable={false} nodesConnectable={false} onNodeClick={(_,node)=>open(node.id)}>
   <Background/><Controls showInteractive={false}/>
  </ReactFlow></div>
 </>;
}
