import type {Tracking} from './database/drift.ts';
import {wireSchema,wireProblem,usages} from './wireframe.ts';
import {checkMachine,readMachine} from './machine.ts';
import {projectProblem,targetProblem} from './gitlab.ts';
import {directive,scanFrames} from './sequence-blocks.ts';
import {z} from 'zod';
import type {KnowledgeItem,Edge} from './knowledge.ts';
export const modules={
 team:['Teams & ownership','Directory ID','Members','Contact','Lead','Escalation URL'],
 review:['Document lifecycle','Status','Reviewer','Next review','Notes'],
 repo:['Repositories','Provider','Repository URL','Revision','File path','Symbol','Changes','Merge request URL','Target','Start line','End line'],
 table:['Data dictionary','Layout','Constraints','Database','Schema','Columns','Classification','Foreign keys','Source'],
 wireframe:['Wireframes'],
 machine:['State machines','Definition'],
 sequence:['Sequence diagrams','Messages'],
 release:['Releases','Version','Summary'],
 event:['Event catalog','Broker','Channel','Version','Producer','Consumers','Schema','Retries','Dead letter queue'],
 requirement:['Requirements','Jira URL','Acceptance criteria','Test URL','Test result'],
 path:['Onboarding','Assignees','Instructions'],
 environment:['Infrastructure','Environment','Provider','Dashboard URL','Deployment','Expected revision','Health'],
} as const;
export type Kind=keyof typeof modules;
export const statuses=['Draft','In review','Changes requested','Approved','Outdated','Deprecated'];
export const recordInput=z.object({
 wire:wireSchema.optional(),
 repairs:z.array(z.object({from:z.string().max(1500),to:z.string().max(1500)})).max(150).optional(),
 id:z.string().uuid().optional(),revision:z.number().int().nonnegative(),
 kind:z.enum(Object.keys(modules) as [Kind,...Kind[]]),name:z.string().trim().min(1).max(160),
 fields:z.record(z.string(),z.string().trim().max(32000)),
 links:z.array(z.string().max(1500)).max(150).refine(a=>a.length===new Set(a).size),
}).superRefine(({kind,fields,links,wire},ctx)=>{
 const error=(message:string)=>ctx.addIssue({code:'custom',message});
 if((kind==='wireframe')!==!!wire)error('Expected a wireframe document');
 if(wire){const message=wireProblem(wire,links.length);if(message)error(message);}
 for(const [key,value] of Object.entries(fields)){
  if(!(modules[kind] as readonly string[]).slice(1).includes(key))error('Unknown field');
  if(value&&key.endsWith('URL')){
   const url=URL.parse(value);
   if(!url||url.protocol!=='https:'||url.password||url.username||url.search)error('Use HTTPS links without credentials or queries');
  }
 }
 if(kind==='review'){
  if(links.length!==1||!statuses.includes(fields.Status))error('Choose one document and status');
  if(fields.Status==='In review'&&!fields.Reviewer)error('Assign a reviewer before submission');
  if(fields.Reviewer&&!z.string().email().safeParse(fields.Reviewer).success)error('Use a reviewer email');
  if(fields['Next review']&&!z.iso.date().safeParse(fields['Next review']).success)error('Invalid date');
 }
 if(kind==='machine'){
  const machine=readMachine(fields.Definition);
  if(!machine)error('Invalid state machine definition');
  else for(const message of checkMachine(machine,links.length).errors)error(message);
 }
 if(kind==='sequence'){
  const problem=sequenceError(fields.Messages??'',links.length);
  if(problem)error(problem);
  if(!problem)fields.Messages=normalizeSequence(fields.Messages);
 }
 if(kind==='path'&&assignees({fields}).some(email=>!z.email().safeParse(email).success))error('Use email addresses separated by commas');
 if(kind==='path'&&!links.length)error('Add onboarding steps');
 if(kind==='repo'&&fields.Target){
  if(!['Project','File','Directory'].includes(fields.Target))error('Choose a project, file or directory.');
  const issue=fields.Provider==='GitLab'&&projectProblem(fields['Repository URL']||'');
  if(issue)error(issue);
  if(fields.Target!=='Project'||fields.Revision){
   const problem=targetProblem(fields.Target==='Project'?'.':fields['File path']||'',fields.Revision||'',fields['Start line']?Number(fields['Start line']):undefined,fields['End line']?Number(fields['End line']):undefined,fields.Target!=='File');
   if(problem)error(problem);
  }
 }
 if(kind==='repo'&&!fields['Repository URL'])error('Enter a repository URL');
 if(kind==='release'&&(!fields.Version||!links.length))error('Choose a version and sources');
 if(kind==='table'&&!fields.Columns)error('Describe the columns');
 if(kind==='event'&&!fields.Channel)error('Specify a channel');
 if(kind==='environment'&&!fields.Environment)error('Specify an environment');
});
export type Input=z.infer<typeof recordInput>;
export type Activity={at:number;by:string;status:string;version:string};
export const tableMeta=z.object({
 columns:z.record(z.string(),z.string()),
 refs:z.array(z.object({line:z.string(),table:z.string(),column:z.string(),source:z.string()}))
});
export type Entry=Input & {tracking?:Tracking;tableMeta?:z.infer<typeof tableMeta>;pageGuards?:string[];missing?:string[];hashes?:string[];sync?:{checked:number;failed:boolean};names?:string[];activity?:Activity[];outdated?:boolean;id:string;author:string;updated:number;versions:string[]};
export type Board={disabled?:string[];progress?:Record<string,{email:string;done:number}[]>;directory?:{org:string;name:string;manage:boolean;teams:Entry[]};sources:{name:string;kind:Kind}[];entries:Entry[];editable:boolean;email:string;personal:{target:string;action:string;name?:string}[]};
export function latestRelease(entries:Entry[]){
 let last:Entry|undefined;
 for(const entry of entries)if(entry.kind==='release'&&(!last||entry.updated>last.updated||entry.updated===last.updated&&entry.id>last.id))last=entry;
 return last?{id:last.id,name:last.name,version:last.fields.Version,updated:last.updated}:null;
}
export const entryUrl=(space:string,id:string)=>'#/space/'+space+'/knowledge/work/'+id;
// Normalize only the addressing prefix. Message text may contain numbers and arrows.
function sequenceLine(raw:string){
 const line=raw.trimStart();
 const colon=line.search(/[:：]/);
 if(colon<0||!/^[0-9۰-۹٠-٩]/.test(line))return line.trimEnd();
 const prefix=line.slice(0,colon).replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)&15))
  .replace(/→/g,'->').replace(/⇢/g,'-->').replace(/↠/g,'->>');
 return prefix+':'+line.slice(colon+1);
}
function normalizeSequence(value:string){
 return value.split(/\r?\n/).map(line=>sequenceLine(line).trim()).filter(Boolean).join('\n');
}
export function messages(value:string){
 return value.split(/\r?\n/).map(raw=>{
  const line=sequenceLine(raw);
  if(directive(line))return {from:0,to:0,type:'group',label:line};
  const parts=line.match(/^([1-9]\d*)\s*(->>|->|-->)\s*([1-9]\d*)\s*:\s*(.*)$/);
  return parts?{from:+parts[1],to:+parts[3],type:parts[2],label:parts[4]}:undefined;
 });
}
export function attachEntries(graph:{items:KnowledgeItem[];index:Map<string,KnowledgeItem>;edges:Edge[]},space:string,entries:Entry[]){
 for(const entry of entries){
  const item={url:entryUrl(space,entry.id),name:entry.name,kind:entry.kind,detail:entry.wire?entry.wire.boxes.filter(b=>!b.parent).map(b=>b.text).join(' · '):Object.entries(entry.outdated?{...entry.fields,Status:'Outdated'}:entry.fields).filter(([,v])=>v).map(([k,v])=>k+' '+v).join(' · ')};
  graph.items.push(item);graph.index.set(item.url,item);
 }
 for(const entry of entries)for(const [i,to] of entry.links.entries()){
  const target=graph.index.get(to);
  if(!target)continue;
  if(entry.kind==='team')target.owner=[...new Set([target.owner,entry.name].filter(Boolean))].join(' · ');
  if(entry.kind==='review')target.detail+=' · '+(entry.outdated?'Outdated':entry.fields.Status);
  graph.edges.push({from:entryUrl(space,entry.id),to,label:entry.wire?'Wireframes · '+usages(entry.wire,i).join(' / '):entry.kind==='team'?'Owns':entry.kind==='path'?'Step '+(i+1):modules[entry.kind][0],kind:'reference'});
 }
 return graph;
}
export function releaseNotes(entry:Entry,items:Map<string,KnowledgeItem>,previous?:Entry){
 const rows=entry.links.map((link,i)=>{
  const prior=previous?.links.indexOf(link)??-1;
  const before=previous?.hashes?.[prior],after=entry.hashes?.[i];
  const change=prior<0?'Added':before&&after?(before===after?'Unchanged':'Changed'):previous?.versions[prior]===entry.versions[i]?'Unchanged':'Check legacy snapshot';
  return change+' · '+(entry.names?.[i]??items.get(link)?.name)+' · '+entry.versions[i];
 });
 for(const link of previous?.links??[])if(!entry.links.includes(link))rows.push('Removed · '+(previous?.names?.[previous.links.indexOf(link)]??items.get(link)?.name));
 return [entry.name+' '+entry.fields.Version,entry.fields.Summary,...rows].filter(Boolean).join('\n');
}

export function repositoryLinks(fields:Record<string,string>){
 const root=fields['Repository URL']?.replace(/(?:\.git)?\/+$/,'').replace(/\.git$/,'');
 if(!root)return [];
 const parsed=URL.parse(root);
 if(!parsed||parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash)return [];
 if(!fields.Revision)return [{name:'Open project',url:root}];
 const prefix=root+(fields.Provider==='GitLab'||(!fields.Provider&&root.includes('gitlab'))?'/-':'');
 const revision=encodeURIComponent(fields.Revision);
 const commit=!fields.Target||/^[a-f0-9]{7,64}$/i.test(fields.Revision);
 const links=[{name:commit?'Open commit':'Browse revision',url:prefix+(commit?'/commit/':'/tree/')+revision}];
 const file=fields['File path'];
 const dir=fields.Target==='Directory';
 const start=fields['Start line'],end=fields['End line'];
 const anchor=!dir&&start?'#L'+start+(end?(prefix.endsWith('/-')?'-':'-L')+end:''):'';
 if(file&&!file.split('/').some(s=>!s||s==='..'||s==='.'))links.push({name:dir?'Open directory':'Open file at revision',url:prefix+(dir?'/tree/':'/blob/')+revision+'/'+file.split('/').map(encodeURIComponent).join('/')+anchor});
 return links;
}

type Table=Pick<Entry,'fields'|'name'|'tableMeta'>;
const columns=(e:Table)=>(e.fields.Columns||'').split('\n').map(s=>s.trim().split(/\s+/)).filter(([name])=>name);
const columnKey=(e:Table,name:string)=>e.tableMeta&&Object.hasOwn(e.tableMeta.columns,name)?e.tableMeta.columns[name]:'legacy:'+name;
export function dictionary(entry:Table,tables:Entry[]){
 const own=columns(entry);
 const relations=(entry.fields['Foreign keys']||'').split('\n').filter(Boolean).map(line=>{
  const parts=line.match(/^\s*(\S+)\s*(?:→|->)\s*(.+)\.([^\s.]+)(?:\s+\[([a-f0-9-]{36})\])?\s*$/);
  const saved=entry.tableMeta?.refs.find(r=>r.line===line);
  const id=saved?.table??parts?.[4];
  const matches=tables.filter(t=>{
   if(id)return t.id===id;
   if(entry.fields.Database&&t.fields.Database&&entry.fields.Database!==t.fields.Database)return false;
   if(t.fields.Schema&&parts?.[2]===t.fields.Schema+'.'+t.name)return true;
   return t.name===parts?.[2]&&(!entry.fields.Schema||!t.fields.Schema||entry.fields.Schema===t.fields.Schema);
  });
  const target=matches.length===1?matches[0]:undefined;
  const source=own.filter(([name])=>saved?columnKey(entry,name)===saved.source:name===parts?.[1]);
  const dest=target?columns(target).filter(([name])=>saved?columnKey(target,name)===saved.column:name===parts?.[3]):[];
  const valid=!!target&&source.length===1&&dest.length===1;
  const label=valid?source[0][0]+' → '+[target.fields.Database,target.fields.Schema,target.name,dest[0][0]].filter(Boolean).join('.'):line;
  return {line,label,target:valid?target.id:undefined,source:source[0]?.[0],column:dest[0]?.[0],
   binding:valid?{line,table:target.id,source:columnKey(entry,source[0][0]),column:columnKey(target,dest[0][0])}:undefined};
 });
 return {columns:own,relations};
}
export function bindTable(input:Input,previous:Entry|undefined,targets:Entry[],newId:()=>string){
 const prior=new Set(previous?columns(previous).map(([name])=>name):[]);
 const ids=Object.fromEntries(columns(input).map(([name])=>[name,previous&&prior.has(name)?columnKey(previous,name):newId()]));
 const meta={columns:ids,refs:previous?.tableMeta?.refs??[]};
 const {relations}=dictionary({...input,tableMeta:meta},targets);
 return {columns:ids,refs:relations.flatMap(r=>r.binding?[r.binding]:meta.refs.filter(b=>b.line===r.line))};
}
export function sequenceError(value:string,count:number){
 if(count<2)return 'Select at least two participants before adding messages.';
 const lines=value.split(/\r?\n/);
 let calls=0;
 for(const [i,row] of messages(value).entries()){
  if(!row){
   if(!lines[i].trim())continue;
   return 'Line '+(i+1)+' needs a sender, arrow, receiver and text. Example: 1 -> 2: Request';
  }
  if(row.from>count||row.to>count)return 'Line '+(i+1)+' refers to participant '+(row.from>count?row.from:row.to)+'. Select a participant from 1 to '+count+' or add another participant.';
  if(!row.label.trim())return 'Enter message text on line '+(i+1)+'.';
  if(row.type!=='group')calls++;
 }
 const {error}=scanFrames(lines);
 if(error)return error;
 if(!calls)return 'Add a message';
}

export function traceCoverage(entry:Entry,items:Map<string,KnowledgeItem>){
 const linked=entry.links.map(l=>items.get(l)).filter((i):i is KnowledgeItem=>!!i);
 const matching=(...kinds:string[])=>linked.filter(i=>kinds.includes(i.kind)).map(i=>i.name).join(', ');
 return {
  Jira:entry.fields['Jira URL']||matching('jira'),
  Process:linked.filter(i=>i.kind==='view'&&/bpmn|process/i.test(i.technology??'')).map(i=>i.name).join(', '),
  Architecture:matching('system','container','component','connection','database','queue'),
  API:matching('operation'),
  Implementation:matching('code','repo'),
  Test:entry.fields['Test URL']&&entry.fields['Test result'],
 };
}

export function assignees(entry:Pick<Entry,'fields'>){
 return [...new Set((entry.fields.Assignees??'').toLowerCase().split(/[\s,]+/).filter(Boolean))];
}

export function requirementGaps(entry:Entry,items:Map<string,KnowledgeItem>){
 const coverage=traceCoverage(entry,items);
 const gaps=Object.entries(coverage).filter(([,v])=>!v).map(([k])=>'Missing '+k);
 if(!entry.fields['Acceptance criteria'])gaps.push('Missing acceptance criteria');
 if(coverage.Test&&!/^(passed|pass|success|succeeded)$/i.test(coverage.Test))gaps.push('Check test · '+coverage.Test);
 if(entry.sync?.failed)gaps.push('Test refresh failed');
 return gaps;
}

// Numeric labels belong to the editor. Resolve them against the saved
// participant identities before changing the list, including self-calls.
export function remapSequence(text:string,before:string[],after:string[]){
 const positions=new Map(after.map((url,i)=>[url,i+1]));
 const lines:string[]=[];
 for(const row of messages(normalizeSequence(text))){
  if(!row||!row.label.trim())return;
  if(row.type==='group'){lines.push(row.label);continue;}
  const from=positions.get(before[row.from-1]),to=positions.get(before[row.to-1]);
  if(!from||!to)return;
  lines.push(from+' '+row.type+' '+to+': '+row.label);
 }
 return lines.join('\n');
}
