// The persisted message list stays line based. Branch boundaries are exclusive.
export const fragments={
 alt:{name:'If / else',hint:'Alternative paths',branch:'else'},
 opt:{name:'Optional',hint:'Run only if true'},
 loop:{name:'Loop',hint:'Repeat while true'},
 par:{name:'Parallel',hint:'Concurrent paths',branch:'and'},
 break:{name:'Break',hint:'Exit the interaction'},
 critical:{name:'Critical',hint:'Protected operation',branch:'option'},
 timeout:{name:'Timeout',hint:'Time limit'},
 group:{name:'Group',hint:'Named section'},
} as const;
export type Fragment=keyof typeof fragments;
export type Branch={start:number;end:number};
export type Frame={kind:Fragment;start:number;end:number;branches:Branch[]};
export function branchTag(kind:Fragment){
 const spec=fragments[kind];
 return 'branch' in spec?spec.branch:undefined;
}
export function directive(raw:string){
 const parts=raw.trim().match(/^(\S+)(?:\s+(.*))?$/);
 if(!parts)return;
 const [,tag,label='']=parts;
 if(Object.hasOwn(fragments,tag))return {tag,label,kind:'open' as const};
 if(['else','and','option'].includes(tag))return {tag,label,kind:'branch' as const};
 if(tag==='note'||tag==='ref')return {tag,label,kind:'annotation' as const};
 if(tag==='end'&&!label)return {tag,label,kind:'close' as const};
}
export function scanFrames(lines:string[]){
 const stack:Frame[]=[],frames=new Map<number,Frame>();
 let error:string|undefined;
 for(const [i,line] of lines.entries()){
  const d=directive(line);
  if(!d)continue;
  const parent=stack.at(-1);
  if(!d.label&&d.kind!=='close'&&d.kind!=='branch')error??='Enter a label for '+d.tag+' on line '+(i+1)+'.';
  if(d.kind==='open'){
   stack.push({kind:d.tag as Fragment,start:i,end:i,branches:[{start:i,end:i}]});
  }else if(d.kind==='branch'){
   if(!parent||branchTag(parent.kind)!==d.tag){
    error??='Unexpected '+d.tag+' on line '+(i+1)+'. Use it inside '+({else:'alt',and:'par',option:'critical'}[d.tag])+'.';
    continue;
   }
   parent.branches.at(-1)!.end=i;
   parent.branches.push({start:i,end:i});
  }else if(d.kind==='close'){
   if(!parent){error??='Unexpected end on line '+(i+1)+'.';continue;}
   parent.branches.at(-1)!.end=i;
   parent.end=i;
   frames.set(parent.start,parent);
   stack.pop();
  }
 }
 const unclosed=stack.at(-1);
 if(unclosed)error??='Close '+unclosed.kind+' from line '+(unclosed.start+1)+' with end.';
 return {frames,error};
}

export function unwrapFrame(lines:string[],frame:Frame){
 const markers=new Set([...frame.branches.map(b=>b.start),frame.end]);
 return lines.filter((_,i)=>!markers.has(i));
}

// Only wrap whole sibling items. Crossing a branch separator would change meaning.
export function wrapLines(lines:string[],start:number,end:number,kind:Fragment,label:string,alternate?:string){
 const next=[...lines];
 const branch=branchTag(kind);
 const body=next.slice(start,end);
 if(scanFrames(body).error)throw Error('Select whole blocks within the same branch.');
 next.splice(start,end-start,kind+' '+label,...body,...(branch&&alternate?[branch+' '+alternate]:[]),'end');
 return next;
}
