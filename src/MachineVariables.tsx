import {useEffect,useRef,useState} from 'react';
import {X} from '@phosphor-icons/react';
import {types,numeric,uses,variableProblem,parseGuard,formatGuard,type Variable} from '../shared/machine-variables';
import {apiFields,eventFields,tableFields,type Field} from '../shared/machine-sources';
import {operationSource} from '../shared/source-identity';
import type {PageData} from '../shared/pages';
import type {Machine} from '../shared/machine';
import {entryUrl,type Entry} from '../shared/engineering';
import type {KnowledgeItem} from '../shared/knowledge';
import {pageRequest} from './page-client';

type Scalar=Variable['default'];
export function ValueInput({v,label,value,set}:{v:Variable;label:string;value:Scalar;set:(x:Scalar)=>void}){
 if(v.type==='Boolean'||v.type==='Enum')return <select aria-label={label} value={value===undefined?'':String(value)}
  onChange={e=>set(!e.target.value?undefined:v.type==='Boolean'?e.target.value==='true':e.target.value)}>
  <option value="">Unset</option>{(v.type==='Boolean'?['true','false']:v.options??[]).map((s,i)=><option key={i}>{s}</option>)}
 </select>;
 return <input aria-label={label} type={numeric(v)?'number':'text'} step={v.type==='Integer'?1:'any'} placeholder="Unset" value={value===undefined?'':String(value)}
  onChange={e=>set(!e.target.value?undefined:numeric(v)?Number(e.target.value):e.target.value)}/>;
}

export function EventForm({vars,input,write}:{vars:Variable[];input:string;write:(value:string)=>void}){
 const [raw,toggle]=useState(false);
 let data:Record<string,Scalar>|undefined;
 try{const x=JSON.parse(input);if(x&&typeof x==='object'&&!Array.isArray(x))data=x;}catch{}
 return <>
  {!!vars.length&&<button aria-pressed={raw} onClick={()=>toggle(!raw)}>{raw?'Use form':'Advanced JSON'}</button>}
  {raw||!vars.length||!data?<label>Event data (JSON)<textarea aria-label="Event data (JSON)" rows={5} value={input} onChange={e=>write(e.target.value)}/></label>:
   vars.map(v=><label key={v.name}>{v.name}{v.required?' *':''} · {v.type}
    <ValueInput label={v.name} v={v} value={Object.hasOwn(data!,v.name)?data![v.name]:v.default} set={x=>write(JSON.stringify({...data,[v.name]:x},null,2))}/>
   </label>)}
 </>;
}

type Props={model:Machine;entries:Entry[];space:string;items:KnowledgeItem[];links:string[];editable:boolean;
 update:(delta:Partial<Machine>,links:string[])=>boolean;close:()=>void};
const blank=():Variable=>({name:'',type:'Number',required:false});
export function Variables({model,entries,space,items,links,editable,update,close}:Props){
 const vars=model.variables??[];
 const modal=useRef<HTMLDialogElement>(null);
 const [position,edit]=useState<number>(),[v,set]=useState<Variable>(blank);
 const [kind,sourceKind]=useState('local'),[url,source]=useState(''),[path,choose]=useState('');
 const [fields,list]=useState<Field[]>([]),[message,report]=useState('');
 const [options,optionsText]=useState('');
 const previous=position===undefined?undefined:vars[position];
 const relevant=items.filter(i=>i.kind===kind);
 const selectedEntry=entries.find(e=>entryUrl(space,e.id)===url);
 useEffect(()=>{modal.current?.showModal();},[]);
 useEffect(()=>{
  let active=true;
  list([]);report('');
  if(!url||kind==='local')return;
  async function load(){
   const entry=selectedEntry;
   if(entry?.kind==='table')return tableFields(entry.fields.Columns);
   if(entry?.kind==='event')return eventFields(entry.fields.Schema??'');
   const op=operationSource(url),item=items.find(i=>i.url===url);
   if(!op||!item)return [];
   const page=await pageRequest<PageData>('/api/spaces/'+space+'/pages/'+op.page.split('/').at(-1));
   return apiFields(page.content,space,item.name);
  }
  report('Loading fields…');
  load().then(rows=>{if(active){list(rows);report(rows.length?'':'No scalar fields found. Check the source schema.');}})
   .catch(()=>{if(active)report('Cannot read this source. Check access and schema format.');});
  return ()=>{active=false;};
 },[url,kind]);
 function begin(i:number){
  const next=vars[i]??blank(),link=next.source?links[next.source.index]??'':'';
  set(next);edit(i);source(link);sourceKind(items.find(s=>s.url===link)?.kind??(link?'missing':'local'));
  choose(next.source?.path??'');optionsText(next.options?.join('\n')??'');
 }
 const candidate={...v,options:v.type==='Enum'?options.split('\n').map(s=>s.trim()):undefined};
 const problem=variableProblem(candidate)??(vars.some((other,i)=>i!==position&&other.name===v.name)?'This name is in use.':
  kind!=='local'&&!fields.some(f=>f.path===path)?'Choose a source field.':
  url&&!links.includes(url)&&links.length>=150?'Diagram link limit reached.':undefined);
 function save(){
  if(problem||position===undefined)return;
  const next=vars.slice(),sources=url&&!links.includes(url)?[...links,url]:links;
  next[position]={...candidate,source:url?{index:sources.indexOf(url),path}:undefined};
  const transitions=model.transitions.map(t=>{
   if(!previous||previous.name===v.name||!uses(t.guard,previous.name))return t;
   const rename=(s:string)=>s===previous.name?v.name:s;
   return {...t,guard:formatGuard(parseGuard(t.guard)!.map(p=>({...p,left:rename(p.left),right:rename(p.right)})))};
  });
  if(update({variables:next,transitions},sources)!==false)edit(undefined);
 }
 return <dialog className="machine-dialog machine-vars" ref={modal} onCancel={close} aria-label="Variables">
  <header><strong>Variables · {vars.length}</strong><button aria-label="Close variables" onClick={close}><X size={18}/></button></header>
  {position===undefined?<>
   {editable&&!!vars.length&&<p>Save the state machine to keep your variable changes.</p>}
   {!vars.length&&<p>Define values for transition guards and test them in the simulator.</p>}
   {vars.map((variable,i)=>{
    const usage=model.transitions.filter(t=>uses(t.guard,variable.name));
    const link=variable.source&&links[variable.source.index];
    return <section key={variable.name}>
     <div><strong>{variable.name}</strong> · {variable.type}{variable.required?' · required':''}{variable.default!==undefined?' = '+JSON.stringify(variable.default):''}
      {link&&<a href={link}>{items.find(item=>item.url===link)?.name??'Unavailable'} · {variable.source?.path}</a>}
      <small>{usage.length?'Used by '+usage.map(t=>t.event).join(', '):'No guards yet'}</small>
     </div>
     {editable&&<><button onClick={()=>begin(i)}>Edit</button><button disabled={!!usage.length} title={usage.length?'Remove the guard references first':'Remove variable'}
      onClick={()=>update({variables:vars.filter((_,idx)=>idx!==i)},links)}>Remove</button></>}
    </section>;
   })}
   {editable&&<button className="visual-primary" disabled={vars.length>=150} onClick={()=>begin(vars.length)}>+ Add variable</button>}
  </>:<form onSubmit={e=>{e.preventDefault();save();}}>
   <label>Source<select value={kind} onChange={e=>{sourceKind(e.target.value);source('');choose('');}}>
    <option value="local">Local variable</option><option value="table">ERD table</option><option value="operation">API operation</option><option value="event">Event catalog</option>
    {kind==='missing'&&<option value="missing">Unavailable</option>}
   </select></label>
   {kind!=='local'&&<>
    <label>Resource<select value={url} onChange={e=>{source(e.target.value);choose('');}}>
     <option value="">{relevant.length?'Select a resource…':'No matching resources in this space'}</option>
     {relevant.map(i=><option key={i.url} value={i.url}>{i.name}{kind==='operation'?' · '+i.detail:kind==='event'?' · '+entries.find(e=>entryUrl(space,e.id)===i.url)?.fields.Version:''}</option>)}
    </select></label>
    {message&&<small>{message}</small>}
    {!!fields.length&&<label>Field<select value={path} onChange={e=>{
     const f=fields.find(x=>x.path===e.target.value);if(!f)return;
     choose(f.path);set({...f.variable,name:previous?.name??f.variable.name});optionsText(f.variable.options?.join('\n')??'');
    }}><option disabled value="">Select a field…</option>{fields.map((f,i)=><option key={i} value={f.path}>{f.path} · {f.variable.type}</option>)}</select></label>}
    <small>Copies the field definition and links the source. Values come from the simulator.</small>
   </>}
   <label>Variable name<input value={v.name} placeholder="amount" maxLength={128} onChange={e=>set({...v,name:e.target.value})}/></label>
   <label>Type<select value={v.type} onChange={e=>set({...v,type:e.target.value as Variable['type'],default:undefined})}>{types.map(t=><option key={t}>{t}</option>)}</select></label>
   {v.type==='Enum'&&<label>Allowed values (one per line)<textarea value={options} onChange={e=>optionsText(e.target.value)}/></label>}
   <label>Default<ValueInput label="Default" v={candidate} value={v.default} set={x=>set({...v,default:x})}/></label>
   <label className="var-required"><input type="checkbox" checked={v.required} onChange={e=>set({...v,required:e.target.checked})}/> Required</label>
   {problem&&v.name&&<small role="alert">{problem}</small>}
   <footer><button type="button" onClick={()=>edit(undefined)}>Cancel</button><button className="visual-primary" disabled={!!problem}>Save variable</button></footer>
  </form>}
 </dialog>;
}
