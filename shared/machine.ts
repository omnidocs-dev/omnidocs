import {variableSchema,variableProblem,guardProblem,guardResult,inferVariables} from './machine-variables.ts';
export {guardResult} from './machine-variables.ts';
import {z} from 'zod';

const id=z.string().regex(/^[\w-]{1,64}$/);
const note=z.string().max(512).optional();
const refs=z.array(z.number().int().nonnegative()).optional();
const state=z.object({
 id,name:z.string().max(90),x:z.number().min(-100000).max(100000),y:z.number().min(-100000).max(100000),
 final:z.boolean().optional(),color:z.enum(['mint','amber','blue','rose']).optional(),
 description:note,entry:note,exit:note,rules:note,timeout:note,refs
});
const transition=z.object({
 id,from:id,to:id,event:z.string().max(90),guard:note,action:note,actor:note,publish:note,refs
});
const schema=z.object({variables:z.array(variableSchema).max(150).optional(),initial:z.string(),states:z.array(state).max(150),transitions:z.array(transition).max(300)});
export type Machine=z.infer<typeof schema>;
export type Transition=z.infer<typeof transition>;
export function starter():Machine{
 return {variables:[],initial:'start',states:[{id:'start',name:'Draft',x:0,y:0},{id:'end',name:'Completed',x:320,y:0,final:true,color:'mint'}],
 transitions:[{id:'finish',from:'start',to:'end',event:'Complete'}]};
}
export function readMachine(raw:string):Machine|undefined{
 try{
  const machine=schema.parse(JSON.parse(raw));
  machine.variables??=inferVariables(machine.transitions);
  return machine;
 }catch{return undefined;}
}

export function checkMachine(m:Machine,linkCount:number){
 const errors=new Set<string>(),warnings=new Set<string>();
 const variables=m.variables??[];
 if(new Set(variables.map(v=>v.name)).size!==variables.length)errors.add('Duplicate variable name');
 for(const v of variables){
  const problem=variableProblem(v);
  if(problem)errors.add(problem);
  if(v.source&&v.source.index>=linkCount)errors.add('Invalid source for '+v.name);
 }
 const states=new Map(m.states.map(s=>[s.id,s]));
 const all=[...m.states,...m.transitions];
 if(new Set(all.map(s=>s.id)).size!==all.length)errors.add('Duplicate diagram ID');
 if(all.some(s=>s.refs?.some(i=>i>=linkCount)))errors.add('Invalid source reference');
 if(!states.has(m.initial))errors.add('Choose an initial state');
 const names=new Set<string>();
 for(const s of m.states){
  if(!s.name.trim()||names.has(s.name.trim()))errors.add('Give each state a unique name');
  names.add(s.name.trim());
  const out=m.transitions.filter(t=>t.from===s.id);
  if(s.final&&out.length)errors.add(s.name+' is final and has outgoing transitions');
  if(!s.final&&!out.length)warnings.add(s.name+' has no outgoing events');
 }
 for(const t of m.transitions){
  if(!states.has(t.from)||!states.has(t.to))errors.add('Unknown transition endpoint');
  if(!t.event.trim())errors.add('Name each event');
  const problem=guardProblem(t.guard,variables);
  if(problem)errors.add(problem+' · '+t.event);
  const peers=m.transitions.filter(p=>p!==t&&p.from===t.from&&p.event.trim()===t.event.trim());
  if(peers.some(p=>!t.guard?.trim()||!p.guard?.trim()||p.guard.trim()===t.guard.trim()))
   errors.add('Conflicting transitions for '+t.event);
  else if(peers.length)warnings.add('Check guards for overlap on '+t.event);
 }
 function closure(ids:string[],reverse:boolean){
  const seen=new Set(ids);
  for(const id of seen)for(const t of m.transitions)
   if((reverse?t.to:t.from)===id)seen.add(reverse?t.from:t.to);
  return seen;
 }
 const reached=closure([m.initial],false),finish=closure(m.states.filter(s=>s.final).map(s=>s.id),true);
 for(const s of m.states){
  if(!reached.has(s.id))warnings.add(s.name+' is unreachable');
  if(!finish.has(s.id))warnings.add(s.name+' has no path to a final state');
 }
 return {errors:[...errors],warnings:[...warnings]};
}
export function choices(m:Machine,current:string,context:Record<string,unknown>){
 const outgoing=m.transitions.filter(t=>t.from===current);
 return [...new Set(outgoing.map(t=>t.event.trim()))].map(event=>{
  const candidates=outgoing.filter(t=>t.event.trim()===event);
  const results=candidates.map(t=>guardResult(t.guard,context));
  const matches=candidates.filter((_,i)=>results[i]===true);
  const reason=results.find(r=>typeof r==='string')||(!matches.length?'Guard failed':matches.length>1?'Ambiguous event':'');
  return {event,reason,step:reason?undefined:matches[0]};
 });
}
