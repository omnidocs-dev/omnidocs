import {useEffect,useState} from 'react';
import {screenName,palette,container,actions,triggers,targeted,frame,type Box,type Interaction,type Wire} from '../shared/wireframe';
import {entryUrl,type Entry,type Input} from '../shared/engineering';
import type {KnowledgeItem} from '../shared/knowledge';
import type {Machine} from '../shared/machine';
import {apiFields,eventFields,tableFields,type Field} from '../shared/machine-sources';
import {operationSource} from '../shared/source-identity';
import type {PageData} from '../shared/pages';
import {pageRequest} from './page-client';
import {SourceList} from './SourceList';

export type StudioProps={value:Input;entries:Entry[];space:string;items:KnowledgeItem[];change?:(next:Input)=>void};
type Props=StudioProps&{b:Box;machine?:Machine;patch:(p:Partial<Box>)=>void;commit:(w:Wire,links?:string[])=>void;focusBox:(b:Box)=>void;tab:string};
export function WirePanel({value,entries,space,items,b,machine,patch,commit,focusBox,change,tab}:Props){
 const w=value.wire!,links=value.links,boxes=w.boxes;
 const [query,filter]=useState(''),[fields,list]=useState<Record<string,Field[]>>({}),[error,report]=useState('');
 const [versions,history]=useState<Entry[]>([]),[before,more]=useState<number>();
 const source=(i:number)=>items.find(item=>item.url===links[i]);
 const relevant=tab==='Impact'?links:tab==='Links'?b.links?.map(l=>links[l.ref])??[]:[];
 useEffect(()=>{
  let live=true;
  const urls=[...new Set(relevant)];
  async function load(){
   for(const url of urls){
    if(!live)return;
    const entry=entries.find(e=>entryUrl(space,e.id)===url),op=operationSource(url),item=items.find(i=>i.url===url);
    try{
     let data:Field[]=[];
     if(entry?.kind==='table')data=tableFields(entry.fields.Columns);
     else if(entry?.kind==='event')data=eventFields(entry.fields.Schema??'');
     else if(op&&item){
      const page=await pageRequest<PageData>('/api/spaces/'+space+'/pages/'+op.page.split('/').at(-1));
      data=apiFields(page.content,space,item.name);
     }
     if(live)list(prev=>({...prev,[url]:data}));
    }catch{if(live)report('Cannot inspect '+item?.name);}
   }
  }
  void load();
  return ()=>{live=false;};
 },[JSON.stringify(relevant),space]);
 async function loadHistory(cursor?:number){
  try{
   const r=await pageRequest<{versions:Entry[];before?:number}>('/api/spaces/'+space+'/engineering/wireframes/'+value.id+'/versions'+(cursor?'?before='+cursor:''));
   history(old=>cursor?[...old,...r.versions]:r.versions);more(r.before);
  }catch(e){report((e as Error).message);}
 }
 useEffect(()=>{if(tab==='History'&&value.id)void loadHistory();},[tab,value.id]);
 function add(url:string,asMachine=false){
  const next=links.includes(url)?links:[...links,url],ref=next.indexOf(url);
  if(asMachine){
   if(ref===w.machine)return;
   commit({...w,machine:url?ref:undefined,boxes:boxes.map(c=>({...c,states:undefined,enabled:undefined,events:c.events?.filter(a=>a.do!=='Transition')}))},url?next:links);
  }else commit({...w,boxes:boxes.map(c=>c.id!==b.id?c:{...c,links:[...c.links??[],{ref}]})},next);
 }
 const events=b.events??[];
 function event(i:number,p?:Partial<Interaction>){patch({events:p?events.map((a,j)=>i===j?{...a,...p}:a):events.filter((_,j)=>i!==j)});}
 const stateName=(id:string)=>machine?.states.find(s=>s.id===id)?.name??'Missing state';
 const transitionName=(id?:string)=>{
  const t=machine?.transitions.find(t=>t.id===id);
  return t?t.event+' · '+stateName(t.from)+' → '+stateName(t.to)+(t.guard?' if '+t.guard:''):'Missing transition';
 };
 const check=(l:NonNullable<Box['links']>[number])=>{
  const data=fields[links[l.ref]];
  if(!source(l.ref))return 'Unavailable source';
  if(!l.path||!data)return '';
  const f=data.find(f=>f.path===l.path);
  return !f?'Missing field':f.variable.type!==l.datatype?'Type changed to '+f.variable.type:'';
 };
 if(tab==='History')return <>
  <b>Saved versions</b>{error}
  {!value.id?'Save to start history.':<button onClick={()=>loadHistory()}>Refresh</button>}
  {versions.map(v=><section key={v.revision}><b>v{v.revision} · {v.name}</b><small>{v.author} · {new Date(v.updated).toLocaleString()}</small>
   {change&&<button onClick={()=>change({...value,name:v.name,wire:v.wire,links:v.links})}>Restore to draft</button>}
  </section>)}
  {before&&<button onClick={()=>loadHistory(before)}>Older versions</button>}
 </>;
 if(tab==='Impact')return <>
  <b>Source → Screen → Layer</b>{error}
  <input placeholder="Filter by field or source" value={query} onChange={e=>filter(e.target.value)}/>
  {!links.length&&'Select a layer and use Links to connect a source.'}
  {links.map((url,i)=>{
   const name=source(i)?.name??'Unavailable';
   const affected=boxes.flatMap(c=>(c.links??[]).filter(l=>l.ref===i).map(l=>({c,l}))).filter(({l})=>(name+' '+l.path).toLowerCase().includes(query.toLowerCase()));
   if(!affected.length&&i!==w.machine)return null;
   return <section key={url}><a href={url}>{name} ↗</a>
    {affected.map(({c,l},j)=><button key={j} onClick={()=>focusBox(c)}>{l.path&&l.path+' · '}{screenName(w,c)}{c.parent?' → '+c.text:''}<em>{check(l)}</em></button>)}
    {i===w.machine&&boxes.map(c=>{
     const usage=[...c.states??[],...c.enabled??[]].map(stateName).concat((c.events??[]).filter(a=>a.do==='Transition').map(a=>transitionName(a.target)));
     return usage.length?<button key={c.id} onClick={()=>focusBox(c)}>{screenName(w,c)} → {c.text} · {usage.join(', ')}</button>:null;
    })}
   </section>;
  })}
 </>;
 if(tab==='Links')return <>
  <b>{b.text} · Linked sources</b>{error}
  {b.links?.map((l,i)=>{
   const url=links[l.ref],data=fields[url]??[];
   return <section key={i}><a href={url}>{source(l.ref)?.name??'Unavailable'} ↗</a>
    {l.path&&<small>{l.path} · {l.datatype}</small>}<em>{check(l)}</em>
    {change&&<>
     {!!data.length&&<select aria-label="Source field" value={l.path??''} onChange={e=>{
      const f=data.find(x=>x.path===e.target.value),v=f?.variable;
      patch({links:b.links?.map((x,j)=>i===j?{ref:l.ref,path:f?.path,datatype:v?.type}:x),...v&&palette.Forms.includes(b.type)?{field:v.name,format:['Number','Integer'].includes(v.type)?'number':'text',required:v.required,data:v.options?.join(',')}:{}});
     }}><option value="">Entire source</option>{data.map((f,k)=><option key={k} value={f.path}>{f.path} · {f.variable.type}</option>)}</select>}
     <button onClick={()=>patch({links:b.links?.filter((_,j)=>j!==i)})}>Unlink</button></>}
   </section>;
  })}
  {change&&<SourceList items={items} query={query} filter={filter} choose={url=>add(url)}/>}
 </>;
 if(tab==='Flow')return <fieldset disabled={!change||b.locked}>
  <label>Document state machine<select value={w.machine===undefined?'':links[w.machine]} onChange={e=>add(e.target.value,true)}><option value="">None</option>{entries.filter(e=>e.kind==='machine').map(e=><option key={e.id} value={entryUrl(space,e.id)}>{e.name}</option>)}</select></label>
  {w.machine!==undefined&&<small>Switching machines clears state rules and transitions.</small>}
  {machine&&[...b.states??[],...b.enabled??[]].some(id=>!machine.states.some(s=>s.id===id))&&<button onClick={()=>patch({states:[],enabled:[]})}>Reset missing state rules</button>}
  {machine&&<details><summary>State rules · {b.text}</summary><small>Empty column = all states</small>
   <div className="wf-matrix"><b>State</b><b>Visible</b><b>Enabled</b>
    {machine.states.map(s=><div key={s.id} style={{display:'contents'}}><span>{s.name}</span>{(['states','enabled'] as const).map(k=><input type="checkbox" key={k} aria-label={s.name+' '+k} checked={b[k]?.includes(s.id)??false} onChange={e=>patch({[k]:e.target.checked?[...b[k]??[],s.id]:b[k]?.filter(id=>id!==s.id)})}/>)}</div>)}
   </div></details>}
  <b>Interactions · {b.text}</b>
  <small>Use Submit to validate the screen. Success and Error run after Submit, Mock API or a transition.</small>
  {events.map((a,i)=><section key={i}>
   <div className="wf-row"><select aria-label="Trigger" value={a.on} onChange={e=>event(i,{on:e.target.value as Interaction['on']})}>{triggers.map(t=><option key={t}>{t}</option>)}</select>
   <select aria-label="Action" value={a.do} onChange={e=>event(i,{do:e.target.value as Interaction['do'],target:undefined,value:undefined})}>{actions.map(t=><option key={t}>{t}</option>)}</select></div>
   {(targeted.includes(a.do)||a.do==='Transition')&&<select aria-label="Destination" value={a.target??''} onChange={e=>event(i,{target:e.target.value||undefined})}><option value="">Choose destination…</option>
    {a.do==='Transition'?machine?.transitions.map(t=><option key={t.id} value={t.id}>{transitionName(t.id)}</option>):boxes.filter(c=>a.do==='Navigate'?!c.parent:!!c.parent).map(c=><option key={c.id} value={c.id}>{screenName(w,c)}{c.parent?' / '+c.text:''}</option>)}
   </select>}
   {a.do==='Transition'&&<small>{machine?transitionName(a.target):'Select a machine above'}</small>}
   {['Mock API','Set data','Toast'].includes(a.do)&&<textarea placeholder={a.do==='Toast'?'Message':'JSON response · {"amount":100}'} value={a.value||''} onChange={e=>event(i,{value:e.target.value})}/>}
   <input aria-label="Condition" placeholder="Optional · amount >= 100" value={a.condition||''} onChange={e=>event(i,{condition:e.target.value})}/>
   <button onClick={()=>event(i)}>Remove action</button>
  </section>)}
  <button onClick={()=>patch({events:[...events,{do:'Navigate',on:'Click'}]})}>＋ Add interaction</button>
 </fieldset>;
 return <fieldset disabled={!change||b.locked}>
  <b>{b.type}</b>
  <label>Label<input dir="auto" value={b.text} onChange={e=>patch({text:e.target.value})}/></label>
  <div className="wf-grid">{(['x','y','w','h'] as const).map(k=><label key={k}>{k.toUpperCase()}<input type="number" value={b[k]} onChange={e=>patch({[k]:Math.round(+e.target.value)})}/></label>)}</div>
  {b.parent&&<label><input type="checkbox" checked={!!b.fill} onChange={e=>patch({fill:e.target.checked})}/> Fill available width</label>}
  {container(b.type)&&<>
   <label>Layout<select value={b.layout||'Free'} onChange={e=>patch({layout:e.target.value as Box['layout']})}>{['Free','Column','Row','Grid'].map(t=><option key={t}>{t}</option>)}</select></label>
   {b.layout&&b.layout!=='Free'&&<label>Gap<input type="number" value={b.gap??8} onChange={e=>patch({gap:+e.target.value})}/></label>}
   {b.layout==='Grid'&&<label>Columns<input type="number" value={b.columns??2} onChange={e=>patch({columns:+e.target.value})}/></label>}
   <label>Direction<select value={b.rtl===undefined?'Inherit':b.rtl?'RTL':'LTR'} onChange={e=>patch({rtl:e.target.value==='Inherit'?undefined:e.target.value==='RTL'})}>{['Inherit','LTR','RTL'].map(t=><option key={t}>{t}</option>)}</select></label>
  </>}
  {!container(b.type)&&<>
   <label>Data key<input list="wf-vars" placeholder="e.g. amount" value={b.field||''} onChange={e=>patch({field:e.target.value})}/></label>
   <datalist id="wf-vars">{machine?.variables?.map(v=><option key={v.name} value={v.name}/>)}</datalist>
   <label>Content / options<textarea placeholder="Comma-separated · one row per line" value={b.data||''} onChange={e=>patch({data:e.target.value})}/></label>
   {palette.Forms.includes(b.type)&&<>
    <label>Input type<select value={b.format||'text'} onChange={e=>patch({format:e.target.value as Box['format']})}>{['text','number','mobile','email','password'].map(t=><option key={t}>{t}</option>)}</select></label>
    <label><input type="checkbox" checked={!!b.required} onChange={e=>patch({required:e.target.checked})}/> Required</label>
    <label>Max length<input type="number" value={b.limit??''} onChange={e=>patch({limit:+e.target.value||undefined})}/></label>
    <label>Error message<input value={b.error||''} onChange={e=>patch({error:e.target.value})}/></label>
   </>}
   <button onClick={()=>patch({symbol:b.symbol?undefined:crypto.randomUUID()})}>{b.symbol?'Detach component':'Make reusable'}</button>
   {b.symbol&&<small>Copies share label, content and validation.</small>}
  </>}
 </fieldset>;
}
