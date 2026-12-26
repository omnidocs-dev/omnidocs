import {useLayoutEffect,useRef} from 'react';
import {columnKey,type Cue,type frameDelta} from './frame-delta';
import {Preview} from './Preview';
import type {Snapshot} from './sources';

const labels={added:'+ Added',removed:'− Removed',changed:'~ Changed'};
type Delta=ReturnType<typeof frameDelta>;

export function Frame({space,data,view,delta,from,leaving}:{space:string;data:Snapshot;view?:string;delta?:Delta;from?:string;leaving?:boolean}){
 const ref=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  const root=ref.current;
  if(!root||!delta)return;
  const tones=new Map(delta.cues.map(c=>[c.key,c.tone]));
  const tagged=new Set<Element>();
  function paint(el:Element,key:string){
   const tone=tones.get(key);
   if(!tone||!!leaving!==(tone==='removed')||tagged.has(el))return;
   el.setAttribute('data-tm',tone);
   tagged.add(el);
  }
  // Flow mounts edges and nodes asynchronously after measuring the viewport.
  function scan(){
   root!.querySelectorAll<HTMLElement>('.react-flow__node[data-id]').forEach(node=>{
    const id=node.dataset.id!;
    paint(node,'node:'+id);
    node.querySelectorAll('.column-display').forEach(row=>paint(row,columnKey(id,row.querySelector('b')?.textContent||'')));
   });
   root!.querySelectorAll<SVGElement>('.react-flow__edge[data-id]').forEach(el=>paint(el,'edge:'+el.dataset.id));
   root!.querySelectorAll<HTMLElement>('[data-layer]').forEach(el=>paint(el,'layer:'+el.dataset.layer));
   root!.querySelectorAll('svg[aria-label="Sequence diagram"] > g:has(path,rect)').forEach((el,i)=>paint(el,'message:'+i));
  }
  scan();
  const observer=new MutationObserver(scan);
  observer.observe(root,{childList:true,subtree:true});
  return ()=>{observer.disconnect();tagged.forEach(el=>el.removeAttribute('data-tm'));};
 },[delta,leaving,data]);
 const plain=!data.files&&!data.tables&&!data.entry?.wire&&!['machine','sequence'].includes(data.entry?.kind||'');
 return <div ref={ref} className="tm-frame">
  {delta&&<div className="tm-summary" role="status">
   <strong>{leaving?'Removing…':'Since '+from}</strong>
   {!delta.cues.length&&(delta.lines?'Text updated':'No visible changes')}
   {delta.cues.map((c:Cue,i)=><span key={i} data-tm={c.tone} title={c.name}>{labels[c.tone]} <bdi>{c.name}</bdi></span>)}
  </div>}
  {plain&&delta?.lines&&!leaving?<div className="tm-sheet">
   {data.notice&&<small>{data.notice}</small>}
   <pre>{delta.lines.map((l,i)=>l.added?<ins key={i} data-tm="added">{l.value}</ins>:l.removed?<del key={i} data-tm="removed">{l.value}</del>:l.value)}</pre>
  </div>:<Preview space={space} data={data} view={view}/>}
 </div>;
}
