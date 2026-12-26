import {z} from 'zod';
import {qualified,type Table} from './domain.ts';
import {fields} from './plan.ts';

export type Shape={name:string;schema:string;columns:string;keys:string;constraints:string};
export type Binding={adapter:string;paths:string[];id?:string;repository?:string;ref?:string;sha?:string;line?:number;path?:string};
export type Check={shape:Shape;source:Binding};
export type Tracking={recovered?:boolean;inventory?:string[];base:Check;version:number;accepted:number;review:Check;checked:number;notes:Decision[]};
export type Design={name:string;fields:Record<string,string>};
export const decision=z.object({key:z.string().max(512),action:z.enum(['code','design','planned','ignore','accept']),reason:z.string().trim().max(400).default('')})
 .refine(d=>d.action!=='ignore'||d.reason.length>0,'Enter a reason for ignoring a change.');
export type Decision=z.infer<typeof decision>&{design?:string;code?:string};
export function designShape(entry:Design):Shape{
 const f=entry.fields;
 return {name:entry.name,schema:f.Schema||'',columns:f.Columns||'',keys:(f['Foreign keys']||'').replace(/ \[[a-f0-9-]{36}\]$/gm,''),constraints:f.Constraints||''};
}
export function fromTable(table:Table,source:Binding):Check{
 return {shape:designShape({name:table.name,fields:{...fields(table),Schema:table.schema||''}}),
  source:{...source,path:table.source.path,line:table.source.line}};
}
export function initialTracking(check:Check,now=Date.now()):Tracking{
 return {base:check,review:check,version:1,accepted:now,checked:now,notes:[]};
}
export const labels={sync:'In sync',design:'Design ahead',code:'Code ahead',diverged:'Diverged',conflict:'Conflict',local:'Design only',unknown:'Unknown',untracked:'Untracked'};
export type Status=keyof typeof labels;
export type Row={key:string;base?:string;design?:string;code?:string;status:Status;risk:'Breaking'|'Review'|'Low';rename?:string};
export type Report={status:Status;rows:Row[];problem?:string;check?:Check};
export function properties(s:Shape){
 const result=new Map<string,string>([['Table',s.name],['Schema',s.schema]]);
 for(const line of s.columns.split('\n').filter(Boolean)){
  const column=line.trim().split(/\s+/,1)[0];
  if(result.has('Column '+column))throw Error('Ambiguous column '+column);
  result.set('Column '+column,line.trim().slice(column.length).trim());
 }
 for(const [key,value] of [['Foreign keys',s.keys],['Constraints',s.constraints]]){
  if(value)result.set(key,value.split('\n').filter(Boolean).sort().join('\n'));
 }
 return result;
}
// Preserve string literals, identifiers and custom types. Normalize only known SQL tokens.
function normalize(key:string,value?:string){
 if(value===undefined||key==='Schema'||key==='Table')return value;
 return value.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|\b(?:uuid|bigint|int|integer|smallint|boolean|varchar|numeric|decimal|text|timestamp|primary\s+key|pk|default|not|null|unique|references|foreign|key|check)\b|[ \t]+/gi,
  token=>/^['"]/.test(token)?token:/^\s/.test(token)?' ':/^(pk|primary\s+key)$/i.test(token)?'PRIMARY KEY':token.toUpperCase());
}
export function compare(base:Shape|undefined,design:Shape,code:Shape):Report{
 const b=base?properties(base):new Map<string,string>(),d=properties(design),c=properties(code);
 const rows:Row[]=[];
 for(const key of new Set([...b.keys(),...d.keys(),...c.keys()])){
  const before=normalize(key,b.get(key)),left=normalize(key,d.get(key)),right=normalize(key,c.get(key));
  const status:Status=!base?'untracked':left===right?'sync':before===right?'design':before===left?'code':'conflict';
  const after=status==='design'?left:right;
  const risk=status==='conflict'||before!==undefined&&(after===undefined||key==='Table'||key==='Schema'||key.startsWith('Column ')&&
   (before.split(' ')[0]!==after.split(' ')[0]||!before.includes('NOT NULL')&&after.includes('NOT NULL')))?'Breaking':
   key.startsWith('Column ')&&before===undefined&&!/NOT NULL|PRIMARY KEY/.test(after??'')?'Low':'Review';
  rows.push({key,base:b.get(key),design:d.get(key),code:c.get(key),status,risk});
 }
 for(const row of rows.filter(r=>r.base!==undefined&&r.key.startsWith('Column ')&&(r.status==='design'||r.status==='code'))){
  const side=row.status==='design'?'design':'code';
  if(row[side]!==undefined)continue;
  const candidates=rows.filter(r=>r.key.startsWith('Column ')&&r.status===side&&r.base===undefined&&normalize(r.key,r[side])===normalize(row.key,row.base));
  if(candidates.length===1)row.rename=candidates[0].key;
 }
 const statuses=new Set(rows.map(r=>r.status));
 const status=!base?'untracked':statuses.has('conflict')?'conflict':statuses.has('design')&&statuses.has('code')?'diverged':statuses.has('design')?'design':statuses.has('code')?'code':'sync';
 return {status,rows};
}
export function inspect(design:Design,tracking?:Tracking,check?:Check,problem?:string):Report{
 if(problem||!check)return {status:tracking?'unknown':'untracked',problem,rows:[]};
 try{return {...compare(tracking?.base.shape,designShape(design),check.shape),check};}
 catch(e){return {status:'unknown',rows:[],problem:(e as Error).message};}
}
export function shapeOf(values:Map<string,string>):Shape{
 return {name:values.get('Table')!,schema:values.get('Schema')||'',columns:[...values].filter(([k])=>k.startsWith('Column ')).map(([k,v])=>(k.slice(7)+' '+v).trim()).join('\n'),
  keys:values.get('Foreign keys')||'',constraints:values.get('Constraints')||''};
}
export function matchTable(tables:Table[],shape:Shape){
 return tables.find(t=>qualified(t)===qualified(shape));
}
