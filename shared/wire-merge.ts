import type {Input} from './engineering.ts';
import {wireProblem,type Box} from './wireframe.ts';

// Never combine incompatible index spaces. A source change can reassign every binding.
export function mergeWire(base:Input,local:Input,remote:Input):Input|undefined{
 if(!base.wire||!local.wire||!remote.wire||base.id!==local.id||base.id!==remote.id)return;
 const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
 if(!same(base.links,local.links)||!same(base.links,remote.links))return;
 let conflict=false;
 function merge<T>(original:T,a:T,b:T){
  if(same(original,a))return b;
  if(!same(original,b)&&!same(a,b))conflict=true;
  return a;
 }
 const toMap=(boxes:Box[])=>new Map(boxes.map(b=>[b.id,b]));
 const before=toMap(base.wire.boxes),mine=toMap(local.wire.boxes),theirs=toMap(remote.wire.boxes);
 const order=(list:Map<string,Box>)=>[...list.keys()].filter(id=>before.has(id)&&mine.has(id)&&theirs.has(id));
 const ordering=merge(order(before),order(mine),order(theirs));
 const ids=same(ordering,order(mine))?new Set([...mine.keys(),...theirs.keys()]):new Set([...theirs.keys(),...mine.keys()]);
 const boxes=[...ids].flatMap(id=>merge(before.get(id),mine.get(id),theirs.get(id))??[]);
 const wire={...local.wire,boxes,folders:merge(base.wire.folders,local.wire.folders,remote.wire.folders),style:merge(base.wire.style,local.wire.style,remote.wire.style),machine:merge(base.wire.machine,local.wire.machine,remote.wire.machine)};
 const name=merge(base.name,local.name,remote.name);
 if(!conflict&&!wireProblem(wire,base.links.length))return {...local,name,wire,revision:remote.revision};
}
