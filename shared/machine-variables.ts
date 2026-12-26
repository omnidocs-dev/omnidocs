import {z} from 'zod';

export const types=['Number','Integer','Boolean','String','Enum'] as const;
export const variableSchema=z.object({
 name:z.string().max(128),type:z.enum(types),required:z.boolean(),
 default:z.union([z.number(),z.boolean(),z.string().max(512)]).optional(),
 options:z.array(z.string().max(256)).max(150).optional(),
 source:z.object({index:z.number().int().nonnegative(),path:z.string().min(1).max(512)}).optional()
});
export type Variable=z.infer<typeof variableSchema>;
export const numeric=(v:Variable)=>v.type==='Number'||v.type==='Integer';
export const identifier=(s:string)=>/^[A-Za-z_]\w*$/.test(s)&&!['null','true','false'].includes(s);
export function accepts(v:Variable,x:unknown){
 switch(v.type){
  case 'Boolean':return typeof x==='boolean';
  case 'Number':return Number.isFinite(x);
  case 'Integer':return Number.isSafeInteger(x);
  case 'String':return typeof x==='string';
  case 'Enum':return typeof x==='string'&&!!v.options?.includes(x);
 }
}
export function variableProblem(v:Variable){
 if(!identifier(v.name)||v.name==='__proto__')return 'Use letters, digits and underscores. Start with a letter or underscore.';
 if(v.type==='Enum'&&(!v.options?.length||v.options.some(o=>!o.trim())||new Set(v.options).size!==v.options.length))return 'Enter distinct enum values.';
 if(v.default!==undefined&&!accepts(v,v.default))return 'Invalid default for '+v.name;
 if(!variableSchema.safeParse(v).success)return 'Variable exceeds size limits.';
}
export function simulationInput(vars:Variable[],input:string){
 let data:Record<string,unknown>;
 try{data=JSON.parse(input);}catch{return {error:'Enter a JSON object.'};}
 if(!data||Array.isArray(data)||typeof data!=='object')return {error:'Enter a JSON object.'};
 for(const v of vars){
  if(!Object.hasOwn(data,v.name)){
   if(v.default!==undefined)Object.defineProperty(data,v.name,{value:v.default,enumerable:true});
   else if(v.required)return {error:v.name+' is required.'};
  }
  if(Object.hasOwn(data,v.name)&&!accepts(v,data[v.name]))return {error:v.name+' must be '+v.type+'.'};
 }
 return {data};
}

export type Clause={left:string;op:string;right:string;join:string};
export function parseGuard(text=''):Clause[]|undefined{
 if(!text.trim())return [];
 const token=/\s*([a-zA-Z_]\w*)\s*(==|!=|>=|<=|>|<)\s*("(?:[^"\\]|\\.)*"|[^\s"]+)\s*(?:(AND|OR)\s+|$)/y;
 const parts:Clause[]=[];
 let join='';
 while(token.lastIndex<text.length){
  const match=token.exec(text);
  if(!match||!identifier(match[1]))return;
  const [,left,op,right,next]=match;
  if(!identifier(right)){
   try{const x=JSON.parse(right);if(x!==null&&typeof x==='object')return;}catch{return;}
  }
  parts.push({left,op,right,join});join=next;
 }
 return join?undefined:parts;
}
export function formatGuard(parts:Clause[]){
 return parts.map((p,i)=>[i?p.join||'AND':'',p.left,p.op,p.right].filter(Boolean).join(' ')).join(' ');
}
export function uses(text:string|undefined,name:string){
 return parseGuard(text)?.some(p=>p.left===name||p.right===name);
}
export function inferVariables(transitions:{guard?:string}[]){
 const vars=new Map<string,Variable>();
 for(const t of transitions)for(const {left,right} of parseGuard(t.guard)??[]){
  const type=right.startsWith('"')?'String':/^(true|false)$/.test(right)?'Boolean':'Number';
  for(const name of [left,right])if(identifier(name)&&!vars.has(name))vars.set(name,{name,type,required:false});
 }
 return [...vars.values()];
}
export function compatible(a:Variable,b:Variable){
 return numeric(a)&&numeric(b)||a.type===b.type||[a.type,b.type].every(t=>t==='String'||t==='Enum');
}
export function guardProblem(text:string|undefined,vars:Variable[]){
 const parts=parseGuard(text);
 if(!parts)return 'Invalid guard';
 for(const {left,op,right} of parts){
  const a=vars.find(v=>v.name===left),b=vars.find(v=>v.name===right);
  if(!a)return 'Undefined variable '+left;
  if(identifier(right)&&!b)return 'Undefined variable '+right;
  if(!numeric(a)&&!['==','!='].includes(op))return 'Only equality comparisons are allowed for '+left;
  if(b?!compatible(a,b):!accepts(a,JSON.parse(right)))return 'Incompatible comparison for '+left;
 }
}
export function guardResult(text='',context:Record<string,unknown>={}){
 const parts=parseGuard(text);
 if(!parts)return 'Invalid guard';
 if(!parts.length)return true;
 // AND binds more tightly than OR. A known false in a conjunction resolves missing operands.
 let group:boolean|string=true,unknown:string|undefined;
 for(const {left,op,right,join} of parts){
  if(join==='OR'){
   if(group===true)return true;
   if(typeof group==='string')unknown=group;
   group=true;
  }
  if(group===false)continue;
  const a=Object.hasOwn(context,left)?context[left]:undefined;
  const b=identifier(right)?Object.hasOwn(context,right)?context[right]:undefined:JSON.parse(right);
  if(a===undefined||b===undefined){group='Missing input';continue;}
  if(op!=='=='&&op!=='!='&&(typeof a!=='number'||typeof b!=='number')){group='Expected numbers';continue;}
  const pass=op==='=='?a===b:op==='!='?a!==b:op==='>'?(a as number)>b:op==='<'?(a as number)<b:op==='>='?(a as number)>=b:(a as number)<=b;
  if(!pass)group=false;
 }
 return group||unknown||false;
}
