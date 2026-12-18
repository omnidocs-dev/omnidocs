import {useState} from 'react';
import {modelUrl} from '../shared/pages';
import {recordInput,type Board,type Entry} from '../shared/engineering';
import {pageRequest} from './page-client';
import {diagramUrl} from './ExplorerViews';

export function CodeDiagramLinks({space,entity,csrf}:{space:string;entity:string;csrf:string|null}){
 const [board,load]=useState<Board>(),[busy,wait]=useState(false),[error,report]=useState('');
 const endpoint='/api/spaces/'+space+'/engineering';
 const url=modelUrl(space,'entity',entity);
 async function refresh(entry?:Entry){
  if(busy)return;
  wait(true);report('');
  try{
   if(entry&&csrf){
    // Append only. Existing sequence messages address participants by their position.
    const input=recordInput.parse({...entry,links:[...entry.links,url]});
    await pageRequest(endpoint,csrf,input);
    load(undefined);
   }
   load(await pageRequest<Board>(endpoint));
  }catch(e){report((e as Error).message);}
  finally{wait(false);}
 }
 const diagrams=board?.entries.filter(e=>e.kind==='table'||e.kind==='sequence');
 return <details className="code-info" onToggle={e=>{if(e.currentTarget.open&&!board)void refresh();}}>
  <summary>Sequence &amp; ERD links</summary>
  {busy&&<small>Loading…</small>}
  {error&&<p role="alert">{error} <button disabled={busy} onClick={()=>void refresh()}>Refresh</button></p>}
  {diagrams?.length===0&&<small>No diagrams in this workspace.</small>}
  {diagrams?.map(entry=>{
   const linked=entry.links.includes(url);
   const editable=csrf&&board?.editable&&!board.disabled?.some(k=>k==='*'||k===entry.kind);
   if(!linked&&!editable)return null;
   return <div key={entry.id} className="code-linked-diagram">
    <a href={diagramUrl(space,entry.kind==='table'?'table':'sequence',entry.id)}>{entry.name}</a>
    {linked?<small>Linked</small>:<button disabled={busy||!!entry.missing?.length||!!error} onClick={()=>void refresh(entry)}>{entry.kind==='sequence'?'Add participant':'Link table'}</button>}
   </div>;
  })}
 </details>;
}
