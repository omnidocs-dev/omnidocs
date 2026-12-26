export type Moment={
 source:'architecture'|'proposal'|'page'|'catalog'|'git';
 kind:string;id:string;title:string;at:number;author:string;revision:number;label:string;
 pinned?:boolean;detail?:string;commit?:string
};
export const keyOf=(e:Moment)=>[e.source,e.id,e.revision,e.at].join('/');
export const series=(e:Moment)=>e.source==='architecture'?'architecture':e.source==='catalog'&&e.kind==='table'?'erd':e.source+'/'+e.id;
export function chronological(events:Moment[]){
 return [...events].sort((a,b)=>a.at-b.at||a.revision-b.revision||keyOf(a).localeCompare(keyOf(b)));
}
export function previous(events:Moment[],current:Moment){
 return [...events].reverse().find(e=>series(e)===series(current)&&(e.at<current.at||e.at===current.at&&e.revision<current.revision&&current.kind!=='table'));
}
export type Point={id:string;revision:number;updated:number;visible:boolean};
// Do not substitute an older accessible snapshot across a missing or denied revision.
export function asOf(points:Point[],time:number){
 const groups=new Map<string,Point[]>();
 for(const p of points){
  const list=groups.get(p.id)??[];list.push(p);groups.set(p.id,list);
 }
 const selected:Point[]=[];
 let incomplete=false;
 for(const list of groups.values()){
  list.sort((a,b)=>a.revision-b.revision);
  let index=list.length-1;
  while(index>=0&&list[index].updated>time)index--;
  if(index<0){if(list[0].revision!==1)incomplete=true;continue;}
  const point=list[index];
  if(!point.visible||list[index+1]&&list[index+1].revision!==point.revision+1&&point.updated!==time){incomplete=true;continue;}
  selected.push(point);
 }
 return {selected,incomplete};
}

export function scopedMoments(events:Moment[],kind?:string,focus?:string){
 return events.filter(event=>(!kind||event.kind===kind)&&(!focus||event.id===focus));
}
