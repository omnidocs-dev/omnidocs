import {z} from 'zod';
import {parseGuard} from './machine-variables.ts';

export const palette={
 Layout:['Frame','Container','Grid','Row','Column','Divider'],
 Navigation:['Navbar','Sidebar','Tabs','Breadcrumb','Pagination'],
 Forms:['Input','Textarea','Select','Checkbox','Radio','Switch','Date picker','Time picker','Multi select','File upload','OTP'],
 Actions:['Button','Icon button','Dropdown button'],
 Data:['Table','Data grid','List','Card','Badge','Avatar'],
 Feedback:['Alert','Toast','Progress','Skeleton','Tooltip','Modal','Drawer','Popover','Confirmation'],
 Content:['Text','Heading','Image','Icon','Line chart','Bar chart','Pie chart','KPI'],
 Mobile:['Bottom navigation','App bar','Bottom sheet'],
 Notes:['Sticky note','Arrow','Callout']
};
export const overlays=['Modal','Drawer','Popover','Confirmation','Bottom sheet'];
export const container=(type:string)=>['Frame','Container','Grid','Row','Column','Card',...overlays].includes(type);
const id=z.string().min(1).max(120), short=z.string().max(200),coord=z.number().int().min(-100000).max(100000);
export const triggers=['Click','Change','Submit','Load','Success','Error'] as const;
export const actions=['Navigate','Back','Open','Close','Show','Hide','Enable','Disable','Toast','Transition','Mock API','Set data'] as const;
export const targeted=['Navigate','Open','Close','Show','Hide','Enable','Disable'];
const action=z.object({on:z.enum(triggers),do:z.enum(actions),target:id.optional(),condition:z.string().max(500).optional(),value:z.string().max(5000).optional()});
const ref=z.number().int().nonnegative();
const box=z.object({
 id,parent:id.optional(),folder:id.optional(),type:z.enum(Object.values(palette).flat()),text:z.string().max(4000),x:coord,y:coord,w:z.number().int().min(16).max(8000),h:z.number().int().min(16).max(8000),
 layout:z.enum(['Free','Row','Column','Grid']).optional(),gap:z.number().int().min(0).max(200).optional(),columns:z.number().int().min(1).max(12).optional(),
 fill:z.boolean().optional(),rtl:z.boolean().optional(),hidden:z.boolean().optional(),group:z.boolean().optional(),locked:z.boolean().optional(),symbol:id.optional(),
 links:z.array(z.object({ref,path:short.optional(),datatype:short.optional()})).max(150).optional(),
 states:z.array(id).optional(),enabled:z.array(id).optional(),events:z.array(action).max(40).optional(),
 field:short.optional(),format:z.enum(['text','number','email','mobile','password']).optional(),required:z.boolean().optional(),limit:z.number().int().positive().max(10000).optional(),error:short.optional(),data:z.string().max(5000).optional()
});
const folder=z.object({id,parent:id.optional(),name:z.string().trim().min(1).max(120)});
export type WireFolder=z.infer<typeof folder>;
export const wireSchema=z.object({folders:z.array(folder).max(500).optional(),version:z.literal(1),style:z.enum(['Sketch','Clean','Wireframe']),machine:ref.optional(),boxes:z.array(box).min(1).max(1500)});
export type Wire=z.infer<typeof wireSchema>;
export type Box=z.infer<typeof box>;
export type Interaction=z.infer<typeof action>;
export function frame(b:Box,boxes:Box[]){
 const seen=new Set<string>();
 while(b.parent){
  if(seen.has(b.id))break;
  seen.add(b.id);
  const p=boxes.find(x=>x.id===b.parent);
  if(!p)break;
  b=p;
 }
 return b;
}
export function folderPath(w:Wire,key?:string){
 const chain:WireFolder[]=[];
 while(key&&chain.length<16){
  const item=w.folders?.find(f=>f.id===key);
  if(!item)break;
  chain.unshift(item);key=item.parent;
 }
 return chain;
}
export function screenName(w:Wire,b:Box){
 const screen=frame(b,w.boxes);
 return [...folderPath(w,screen.folder).map(f=>f.name),screen.text].join(' / ');
}
export function folderProblem(w:Wire){
 const folders=w.folders??[];
 if(folders.length>500)return 'Limit of 500 folders reached.';
 const byId=new Map(folders.map(f=>[f.id,f]));
 if(byId.size!==folders.length)return 'Duplicate folder ID';
 for(const f of folders){
  let current=f,depth=1;
  while(current.parent){
   const parent=byId.get(current.parent);
   if(!parent)return 'Missing parent folder';
   if(++depth>16)return 'A folder cannot contain itself or exceed 16 levels.';
   current=parent;
  }
 }
 if(w.boxes.some(b=>b.folder&&(b.parent||!byId.has(b.folder))))return 'Invalid screen folder';
}
export function removeFolder(w:Wire,id:string):Wire{
 const folder=w.folders?.find(f=>f.id===id);
 if(!folder)return w;
 return {...w,folders:w.folders!.filter(f=>f.id!==id).map(f=>f.parent===id?{...f,parent:folder.parent}:f),
  boxes:w.boxes.map(b=>b.folder===id?{...b,folder:folder.parent}:b)};
}
export function wireProblem(w:Wire,count:number){
 if(new TextEncoder().encode(JSON.stringify(w)).length>1000000)return 'Split this wireframe into smaller documents.';
 const issue=folderProblem(w);if(issue)return issue;
 const byId=new Map(w.boxes.map(b=>[b.id,b]));
 if(byId.size!==w.boxes.length)return 'Duplicate layer ID';
 if(w.machine!==undefined&&w.machine>=count)return 'Unknown state machine';
 for(const b of w.boxes){
  if((b.type==='Frame')===!!b.parent)return 'Place controls inside a frame';
  let p=b,depth=0;
  while(p.parent){
   const next=byId.get(p.parent);
   if(!next||!container(next.type)||++depth>16)return 'Invalid layer nesting';
   p=next;
  }
  if(b.links?.some(l=>l.ref>=count))return 'Missing source';
  for(const a of b.events??[]){
   if(!parseGuard(a.condition||''))return 'Invalid condition on '+b.text;
   if(targeted.includes(a.do)){
    const target=byId.get(a.target||'');
    if(!target||a.do==='Navigate'&&target.parent)return 'Choose a destination for '+b.text;
   }
   if(a.do==='Transition'&&(w.machine===undefined||!a.target))return 'Choose a transition for '+b.text;
   if(a.do==='Set data'||a.do==='Mock API'){
    try{const data=JSON.parse(a.value||'{}');if(!data||Array.isArray(data)||typeof data!=='object')throw Error();}
    catch{return 'Enter a JSON object for '+b.text;}
   }
  }
 }
}
export function createBox(type:string,parent?:string,x=0,y=0):Box{
 const big=container(type),data=palette.Data.includes(type)||type.includes('chart');
 return {id:crypto.randomUUID(),type,parent,x,y,text:type==='Frame'?'Screen':type,w:type==='Frame'?390:big||data?320:type==='Icon'||type==='Avatar'?48:200,h:type==='Frame'?844:big?200:type==='Divider'?16:data&&!['Avatar','Badge','KPI'].includes(type)?144:palette.Forms.includes(type)?72:48,
 layout:type==='Grid'||type==='Row'||type==='Column'?type:undefined};
}
export function starterWire():Wire{return {version:1,style:'Sketch',boxes:[createBox('Frame')]};}
export function subtree(boxes:Box[],ids:string[]){
 const set=new Set(ids);
 for(let i=0;i<16;i++)for(const b of boxes)if(b.parent&&set.has(b.parent))set.add(b.id);
 return boxes.filter(b=>set.has(b.id));
}
export function cloneLayers(boxes:Box[],parent?:string){
 const keys=new Map(boxes.map(b=>[b.id,crypto.randomUUID()]));
 return boxes.map(b=>{
  const nested=b.parent&&keys.has(b.parent);
  return {...b,id:keys.get(b.id)!,parent:nested?keys.get(b.parent!):b.parent?parent??b.parent:undefined,x:b.x+(nested?0:b.parent?16:b.w+48),y:b.y+(nested||!b.parent?0:16),
   events:b.events?.map(a=>({...a,target:a.do!=='Transition'&&a.target?keys.get(a.target)??a.target:a.target}))};
 });
}
export function usages(w:Wire,ref:number){
 return w.boxes.flatMap(b=>{
  const paths=b.links?.filter(l=>l.ref===ref).map(l=>l.path||'')??[];
  if(w.machine===ref&&(b.states?.length||b.enabled?.length||b.events?.some(a=>a.do==='Transition')))paths.push('State machine');
  return paths.map(path=>[screenName(w,b),b.parent?b.text:'',path].filter(Boolean).join(' → '));
 });
}

// Keep copies together and prefer the next free row in the same frame.
export function positionCopies(top:Box[],boxes:Box[]){
 const parent=top[0]?.parent;
 if(!top.length||top.some(c=>c.parent!==parent))return;
 const peers=boxes.filter(c=>c.parent===parent),p=boxes.find(c=>c.id===parent);
 if(p?.layout&&p.layout!=='Free')return;
 const x=Math.min(...top.map(c=>c.x)),y=Math.min(...top.map(c=>c.y));
 const w=Math.max(...top.map(c=>c.x+c.w))-x,h=Math.max(...top.map(c=>c.y+c.h))-y;
 const room=(left:number,top:number)=>!peers.some(c=>left<c.x+c.w&&left+w>c.x&&top<c.y+c.h&&top+h>c.y);
 const candidates=parent?[[x-16,y+h],[x+w,y-16],...peers.map(c=>[24,c.y+c.h+16]),[16,16]]:[[Math.max(...peers.map(c=>c.x+c.w))+96,y]];
 const free=candidates.find(([a,b])=>(!p||a>=0&&b>=0&&a+w<=p.w&&b+h<=p.h)&&room(a,b));
 if(free)for(const c of top){c.x+=free[0]-x;c.y+=free[1]-y;}
}
