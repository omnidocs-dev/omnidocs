import {MappingEditor,mappingIssue,newMapping} from './GitProject';
import {useMemo,useState} from 'react';
import {parser} from '@lezer/go';
import {classHighlighter,highlightTree} from '@lezer/highlight';
import {parseGo,goCommands,type GoFile} from '../shared/go-model';
import type {Entity,Implementation,Project,CodeLink} from '../shared/model';
import type {EditCommand} from '../shared/edit-contract';
import './code-model.css';

function Architecture({value,change}:{value?:string;change:(v:string)=>void}){
 return <label>Architecture style<input value={value??''} list="styles-code" placeholder="Vertical Slice" onChange={e=>change(e.target.value)}/>
 <datalist id="styles-code">{['Vertical Slice','Clean','Hexagonal','Layered'].map(v=><option key={v}>{v}</option>)}</datalist></label>;
}

export function ImportGo({space,files,existing,project,viewId,ids,save,busy,error,available}:{
 space?:string|null;files:File[];existing:Entity[];project:Project;viewId:string;ids:()=>string;save:(batch:EditCommand[])=>void;busy:boolean;error:string;available:number
}){
 const [input,load]=useState(files),[pasted,paste]=useState(''),[problem,report]=useState(''),[waiting,wait]=useState(false);
 const [parsed,set]=useState<ReturnType<typeof parseGo>>(),[source,include]=useState(false),[architecture,style]=useState('');
 const [mapping,link]=useState<CodeLink>();
 const [exclude,omit]=useState(new Set<string>());
 async function analyze(){
  report('');wait(true);
  try{
   if(input.length>32||input.some(f=>!f.name.endsWith('.go'))||input.reduce((sum,f)=>sum+f.size,0)>500000)throw Error('Choose up to 32 .go files under 500 KB total.');
   const data:GoFile[]=input.length?await Promise.all(input.map(async f=>({name:f.name,text:await f.text()}))):[{name:'snippet.go',text:pasted}];
   set(parseGo(data));if(!input.length)link(undefined);omit(new Set());
  }catch(e){report((e as Error).message);}finally{wait(false);}
 }
 const options={source,architecture,repository:mapping?.repository,gitlabUrl:mapping?.gitlabUrl,prefix:mapping?.path==='.'?'':mapping?.path,ref:mapping?.ref,exclude};
 const batch=parsed?goCommands(parsed,existing,viewId,ids,options):[];
 const names=new Map(existing.map(e=>[e.id,e.name]));
 for(const c of batch)if('kind' in c)names.set(c.id,c.name);
 return <div className="editor-form code-import">
 {!parsed?<><label>Go files · one package<input type="file" multiple accept=".go" disabled={waiting} onChange={e=>load(Array.from(e.target.files??[]))}/></label>
 {input.length?<p>{input.map(f=>f.name).join(', ')} <button type="button" onClick={()=>load([])}>Clear</button></p>:
 <label>Paste Go source<textarea dir="ltr" rows={10} value={pasted} onChange={e=>paste(e.target.value)} placeholder="package create_order"/></label>}
 <p>Parsed locally. Include receiver types and methods together.</p>
 <button className="button primary" disabled={waiting||!input.length&&!pasted} onClick={analyze}>Preview declarations</button></>:<>
 <strong>Package {parsed.pkg} · {parsed.symbols.length} declarations</strong>
 <div className="go-preview">{parsed.symbols.map(s=>{
  const duplicate=existing.some(e=>e.implementation?.packageName===parsed.pkg&&e.name===s.name);
  return <label key={s.name}><input type="checkbox" disabled={duplicate} checked={!duplicate&&!exclude.has(s.name)} onChange={()=>{const next=new Set(exclude);if(!next.delete(s.name))next.add(s.name);omit(next);}}/>
   <code>{s.kind} {s.name}</code><small>{duplicate?'Already present · skipped':s.fields.length+' fields · '+s.methods.length+' signatures'}</small></label>;
 })}</div>
 {batch.map(c=>'source'in c&&<code key={c.id}>{names.get(c.source)} → {names.get(c.target)}</code>)}
 <Architecture value={architecture} change={style}/>
 {!!input.length&&(mapping?<MappingEditor space={space} project={project} value={mapping} change={link} remove={()=>link(undefined)} caption="Link imported declarations to Git" sample={input[0].name}/>:<button className="button secondary" onClick={()=>link({...newMapping(),kind:'directory',path:'.'})}>Link imported files to GitLab or a configured repository</button>)}
 <label className="code-check"><input type="checkbox" checked={source} onChange={e=>include(e.target.checked)}/>Include declaration source in shared Markdown and history</label>
 <small>Check for secrets. Fields, signatures, file names and inferred links are shared even when source is off. Existing declarations stay unchanged.</small>
 {batch.length>available&&<p role="alert">Select fewer items. {available} changes available.</p>}
 <div className="editor-actions"><button className="button secondary" disabled={busy} onClick={()=>set(undefined)}>Back</button>
 <button className="button primary" disabled={busy||!!(mapping&&mappingIssue(project,mapping))||!batch.length||batch.length>available} onClick={()=>save(batch)}>Import {batch.length} changes</button></div>
 </>}
 {(error||problem)&&<p role="alert">{problem||error}</p>}
 </div>;
}

export function CodeFields({space,name,value={},change,mappings,project,map}:{
 space?:string|null;name:string;value?:Implementation;change:(v:Implementation)=>void;mappings:CodeLink[];project:Project;map:(links:CodeLink[])=>void
}){
 const patch=(v:Implementation)=>change({...value,...v});
 return <section className="code-fields">
 <div><label>Language<input value={value.language??''} placeholder="Go" onChange={e=>patch({language:e.target.value})}/></label>
 <label>Package / module<input value={value.packageName??''} onChange={e=>patch({packageName:e.target.value})}/></label></div>
 <Architecture value={value.architecture} change={architecture=>patch({architecture})}/>
 {(['fields','methods'] as const).map(key=><section key={key}><strong>{key==='fields'?'Fields & embedded types':'Methods & signatures'}</strong>
 {value[key]?.map((item,i)=><div key={i}><input aria-label={key+' '+(i+1)} value={item} dir="ltr" placeholder={key==='fields'?'repo Repository':'Execute(ctx context.Context, cmd Command) error'} onChange={e=>patch({[key]:value[key]!.map((v,n)=>n===i?e.target.value:v)})}/>
 <button type="button" aria-label={'Remove '+key+' '+(i+1)} onClick={()=>patch({[key]:value[key]!.filter((_,n)=>n!==i)})}>×</button></div>)}
 <button type="button" onClick={()=>patch({[key]:[...value[key]??[],'']})}>+ {key==='fields'?'Add field':'Add method'}</button></section>)}
 <label>Source snippet · shared with workspace readers<textarea dir="ltr" rows={5} value={value.snippet??''} onChange={e=>patch({snippet:e.target.value})}/></label>
 <strong>Source links · {name||'this code element'}</strong>
 <small>Save a file or directory reference. All diagram readers can see the URL. GitLab controls file access. Changes to the catalog do not rewrite saved links.</small>
 {mappings.map((m,i)=><MappingEditor key={i} caption={(name||'Code element')+' · Link '+(i+1)} space={space} project={project} value={m}
  change={next=>map(mappings.map((v,n)=>n===i?next:v))} remove={()=>map(mappings.filter((_,n)=>n!==i))}/>)}
 <button type="button" onClick={()=>map([...mappings,newMapping()])}>+ Link GitLab or configured repository</button>
 </section>;
}

export function CodeDetails({info}:{info:Implementation}){
 const text=info.snippet??'';
 const highlighted=useMemo(()=>{
  const spans:React.ReactNode[]=[];
  let last=0;
  if(info.language?.toLowerCase()==='go')highlightTree(parser.parse(text),classHighlighter,(a,b,c)=>{
   spans.push(text.slice(last,a),<span key={a} className={c}>{text.slice(a,b)}</span>);last=b;
  });
  return [...spans,text.slice(last)];
 },[text,info.language]);
 return <section className="code-info"><strong>{[info.language,info.packageName,info.architecture].filter(Boolean).join(' · ')}</strong>
 {info.origin&&<small>{info.origin}</small>}
 {([...info.fields??[],...info.methods??[]]).map((v,i)=><code key={i}>{v}</code>)}
 {text&&<pre dir="ltr">{highlighted}</pre>}</section>;
}
