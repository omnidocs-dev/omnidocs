import {useRef,useState} from 'react';
import {ArrowRight,Plus,X} from '@phosphor-icons/react';
import {ValueInput} from './MachineVariables';
import {numeric,compatible,formatGuard,guardProblem,identifier,parseGuard,type Clause,type Variable} from '../shared/machine-variables';
import {type Machine} from '../shared/machine';

type FieldProps={model:Machine;value:string;set:(next:string)=>void};
const templates=[
 'Approval is required before leaving this state.',
 'Only the owner can make changes.',
 'Payment must be confirmed.',
 'Allow up to 3 retries.',
 'Changes are locked in this state.'
];

export function StateRules({model,value,set}:FieldProps){
 const lines=value.split('\n').map(s=>s.trim());
 const prior=[...new Set(model.states.flatMap(s=>s.rules?.split('\n')??[]).map(s=>s.trim()).filter(Boolean))];
 const available=(s:string)=>!lines.includes(s);
 const reused=prior.filter(available),examples=templates.filter(s=>available(s)&&!prior.includes(s));
 const append=(line:string)=>value+(value&&!value.endsWith('\n')?'\n':'')+line;
 return <div className="machine-rules">
  <label>Rules<textarea dir="auto" rows={3} maxLength={512} placeholder="Write a rule or pick one below…" value={value} onChange={e=>set(e.target.value)}/></label>
  {!!(reused.length+examples.length)&&<select aria-label="Add a rule" value="" onChange={e=>{if(e.target.value)set(append(e.target.value));}}>
   <option value="" disabled>+ Add a rule…</option>
   {!!reused.length&&<optgroup label="From this diagram">{reused.map(s=><option key={s} disabled={append(s).length>512}>{s}</option>)}</optgroup>}
   {!!examples.length&&<optgroup label="Examples">{examples.map(s=><option key={s} disabled={append(s).length>512}>{s}</option>)}</optgroup>}
  </select>}
  <small>One rule per line. Use a transition guard to enforce a condition in simulation.</small>
 </div>;
}

function base(v:Variable){
 return JSON.stringify(v.default??(v.type==='Enum'?v.options?.[0]:numeric(v)?0:v.type==='Boolean'?true:''));
}
export function GuardField({model,value,set,open}:{open:()=>void}&FieldProps){
 const vars=model.variables??[],parts=parseGuard(value);
 const problem=guardProblem(value,vars);
 const [advanced,toggle]=useState(!!problem);
 const commit=(next:Clause[])=>set(formatGuard(next));
 const canBuild=parts&&!problem&&vars.length>0;
 return <div className="machine-rules guard-builder">
  <strong>Guard</strong>
  {!vars.length&&<small>Define a variable before adding a condition.</small>}
  {canBuild&&!advanced&&<>
   {parts.map((p,i)=>{
    const v=vars.find(x=>x.name===p.left)!;
    const peers=vars.filter(x=>compatible(x,v)&&x.name!==v.name);
    const patch=(delta:Partial<Clause>)=>commit(parts.map((part,j)=>j===i?{...part,...delta}:part));
    return <div className="guard-row" key={i}>
     {i>0&&<select aria-label="Combine with" value={p.join} onChange={e=>patch({join:e.target.value})}><option>AND</option><option>OR</option></select>}
     <div><select aria-label="Variable" value={p.left} onChange={e=>{
      const next=vars.find(x=>x.name===e.target.value)!;
      patch({left:next.name,op:'==',right:base(next)});
     }}>{vars.map(x=><option key={x.name}>{x.name}</option>)}</select>
     <select aria-label="Operator" value={p.op} onChange={e=>patch({op:e.target.value})}>
      {(numeric(v)?['==','!=','>','>=','<','<=']:['==','!=']).map(op=><option key={op}>{op}</option>)}
     </select>
     <button aria-label="Remove condition" onClick={()=>commit(parts.filter((_,j)=>i!==j))}><X/></button></div>
     <div><select aria-label="Compare with" value={identifier(p.right)?p.right:''} onChange={e=>patch({right:e.target.value||base(v)})}>
      <option value="">Value</option>{peers.map(x=><option key={x.name}>{x.name}</option>)}
     </select>
     {!identifier(p.right)&&<ValueInput label="Comparison value" v={v} value={JSON.parse(p.right)} set={x=>patch({right:x===undefined?base(v):JSON.stringify(x)})}/>}</div>
    </div>;
   })}
   <button onClick={()=>commit([...parts,{left:vars[0].name,op:'==',right:base(vars[0]),join:'AND'}])}>+ Add condition</button>
   {value&&<code>{value}</code>}
  </>}
  {(advanced||!canBuild)&&!!(vars.length||value)&&<label>Guard expression<input aria-label="Guard" dir="ltr" maxLength={512} value={value} placeholder="Always allowed" onChange={e=>set(e.target.value)}/></label>}
  {problem&&<small role="alert">{problem}</small>}
  {canBuild&&<button onClick={()=>toggle(!advanced)}>{advanced?'Visual builder':'Edit expression'}</button>}
  <button onClick={open}>Variables ({vars.length})</button>
  <small>{value.trim()?'AND is evaluated before OR.':'No condition. This event is always allowed.'}</small>
 </div>;
}
export function AddTransition({model,selected,connect}:{model:Machine;selected:string;connect:(from:string,to:string,event:string)=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const [from,start]=useState(''),[to,end]=useState(''),[event,rename]=useState('');
 const origins=model.states.filter(s=>!s.final);
 const source=origins.find(s=>s.id===from);
 function open(){
  start(origins.find(s=>s.id===selected)?.id??origins.find(s=>s.id===model.initial)?.id??origins[0]?.id??'');
  end('');rename('');ref.current?.showModal();
 }
 return <>
  <button disabled={!model.states.length||model.transitions.length>=300} onClick={open}><ArrowRight/>Add transition</button>
  <dialog ref={ref} className="machine-dialog" aria-label="New transition">
   <form onSubmit={e=>{e.preventDefault();if(!source||!to||!event.trim())return;ref.current?.close();connect(from,to,event.trim());}}>
    <header><strong>New transition</strong><button type="button" aria-label="Close" onClick={()=>ref.current?.close()}><X size={18}/></button></header>
    {!origins.length?<p>Add a non-final state first. Final states cannot have outgoing transitions.</p>:<>
     <label>From<select value={from} onChange={e=>start(e.target.value)}>{origins.map(s=><option key={s.id} value={s.id}>{s.name||'Untitled'}</option>)}</select></label>
     <label>To<select required value={to} onChange={e=>end(e.target.value)}>
      <option disabled value="">Choose destination…</option>
      {model.states.map(s=><option key={s.id} value={s.id}>{s.name||'Untitled'}{s.id===from?' (same state)':''}</option>)}
     </select></label>
     <label>Event<input required dir="auto" maxLength={90} placeholder="e.g. Approve" value={event} onChange={e=>rename(e.target.value)}/></label>
     <footer><button type="button" onClick={()=>ref.current?.close()}>Cancel</button><button className="visual-primary" disabled={!event.trim()||!to}><Plus/>Create transition</button></footer>
    </>}
   </form>
  </dialog>
 </>;
}
