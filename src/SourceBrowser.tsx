import {RepoFileIcon} from './RepoFileIcon';
import {useMemo,useState} from 'react';
import {Folder,BracketsCurly,ArrowSquareOut,Check} from '@phosphor-icons/react';
import {MappingEditor,newMapping} from './GitProject';
import {useSourceIndex} from './CodeIntelligence';
import {qualified} from '../shared/code-coverage';
import {codeLinkUrl,mappingRepository} from '../shared/code-links';
import {snapshotPaths,type IndexedSymbol,type RepoReport} from '../shared/code-index';
import type {CodeLink,Project} from '../shared/model';

type Props={name:string;existing:CodeLink[];project:Project;space?:string|null;value:CodeLink;change:(link:CodeLink)=>void};
type Entry={repo:RepoReport;path:string;symbol?:IndexedSymbol;folder?:boolean};
function target({repo,path,symbol,folder}:Entry):CodeLink{
 return {...newMapping(),gitProvider:repo.project.provider,gitlabUrl:repo.project.url,ref:repo.ref,path,kind:folder?'directory':'file',
  ...(symbol?{symbol:qualified(symbol),lines:{start:symbol.line,end:symbol.end}}:{})};
}
export function SourceBrowser({name,existing,project,space,value,change}:Props){
 const ctx=useSourceIndex();
 const [manual,setManual]=useState(false),[id,setId]=useState(''),[dir,setDir]=useState(''),[file,setFile]=useState(''),[query,search]=useState('');
 const [limit,more]=useState(80);
 const repos=ctx?.data?.repos;
 const suggestions=useMemo(()=>{
  const hits:Entry[]=[];
  for(const repo of repos??[])for(const [path,f] of Object.entries(repo.current?.files??{})){
   for(const symbol of f.symbols)if(qualified(symbol)===name||symbol.name===name)hits.push({repo,path,symbol});
  }
  return hits;
 },[repos,name]);
 const repo=repos?.find(r=>r.id===id)??suggestions[0]?.repo??repos?.[0];
 const q=query.toLowerCase().trim();
 const entries=useMemo<Entry[]>(()=>{
  const list:Entry[]=[];
  if(!repo?.current)return list;
  const folders=new Set<string>();
  const files=repo.current?.files??{};
  if(file)return (files[file]?.symbols??[]).map(symbol=>({repo,path:file,symbol}));
  for(const path of snapshotPaths(repo.current).sort()){
   if(q){
    if(path.toLowerCase().includes(q))list.push({repo,path});
    for(const symbol of files[path]?.symbols??[])if(qualified(symbol).toLowerCase().includes(q))list.push({repo,path,symbol});
   }else if(path.startsWith(dir)){
    const index=path.indexOf('/',dir.length);
    if(index>=0)folders.add(path.slice(0,index));
    else list.push({repo,path});
   }
  }
  return [...Array.from(folders,path=>({repo,path,folder:true})),...list];
 },[repo,q,file,dir]);
 if(!ctx||!space)return <MappingEditor {...{space,project,value,change}} caption={'New link · '+name}/>;
 function reset(){change(newMapping());more(80);}
 function browse(path='',folder=false){
  reset();search('');setFile(folder?'':path);setDir(folder?path+'/':path.slice(0,path.lastIndexOf('/')+1));
 }
 function linked(link:CodeLink){
  return existing.some(m=>{
   const r=mappingRepository(project,m);
   return r?.url.replace(/\.git$/,'')===link.gitlabUrl&&(m.ref??r?.ref)===link.ref&&m.path===link.path&&m.kind===link.kind&&m.symbol===link.symbol&&
    (!link.symbol?m.lines?.start===link.lines?.start:true);
  });
 }
 function choose(entry:Entry){
  const link=target(entry),s=entry.symbol;
  const active=value.gitlabUrl===link.gitlabUrl&&value.ref===link.ref&&value.path===link.path&&value.symbol===link.symbol&&value.kind===link.kind;
  const saved=linked(link);
  return <button type="button" className="src-entry" key={entry.repo.id+(s?.key??entry.path)} disabled={saved} aria-pressed={active}
   onClick={()=>{if(entry.repo!==repo){browse();setId(entry.repo.id);}change(link);}}>
   {active?<Check/>:s?<BracketsCurly/>:entry.folder?<Folder/>:<RepoFileIcon path={entry.path}/>}
   <span>{s?qualified(s):entry.folder?'Link this folder':'Link this file'}<small>{entry.repo.project.path} · {entry.repo.ref} · {entry.path}{s?' · L'+s.line+'–'+s.end:''}</small></span>
   {saved?'Already linked':s?.kind}
  </button>;
 }
 const source=!manual&&value.gitlabUrl?mappingRepository(project,value):undefined;
 const selected=source&&repos?.find(r=>r.project.url===value.gitlabUrl&&r.ref===value.ref);
 const symbol=selected?.current?.files[value.path]?.symbols?.find(s=>qualified(s)===value.symbol);
 return <div className="source-browser">
  <nav>{['Browse repositories','Manual link'].map((label,i)=><button type="button" key={label} aria-pressed={manual===!!i} onClick={()=>{if(manual!==!!i){reset();setManual(!!i);}}}>{label}</button>)}</nav>
  {manual?<MappingEditor {...{space,project,value,change}} caption={'New link · '+name}/>:
   !repo?<p>{ctx.problem||(!repos?'Loading repositories…':'No repositories connected. A project owner can assign repositories in Integrations. You can also use Manual link.')}</p>:<>
   <label>Repository and indexed revision<select value={repo.id} onChange={e=>{setId(e.target.value);browse();}}>
    {repos?.map(r=><option key={r.id} value={r.id}>{r.rules.area} · {r.project.path} · {r.ref} · {r.sha?.slice(0,8)??r.status}</option>)}
   </select></label>
   {repo.error&&<p role="alert">{repo.error} {repo.current?'Showing last successful sync.':''}</p>}
   {!repo.current?<p>Run Sync under Code intelligence → Repositories to browse this project.</p>:<>
   <input type="search" aria-label="Search files and symbols" placeholder="Search files, classes or methods…" value={query} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}} onChange={e=>{browse();search(e.target.value);}}/>
   <div className="src-path"><button type="button" onClick={()=>browse()}>Root</button>
    {dir.split('/').filter(Boolean).map((part,i,parts)=><button key={i} type="button" onClick={()=>browse(parts.slice(0,i+1).join('/'),true)}> / {part}</button>)}
    {file&&' / '+file.slice(dir.length)}{q&&' / Search results'}
   </div>
   <div className="src-list" key={repo.id+dir+file+q}>
    {!q&&!file&&!dir&&suggestions.some(e=>e.repo===repo)&&<><strong>Matching symbols</strong>{suggestions.filter(e=>e.repo===repo).slice(0,5).map(choose)}</>}
    <strong>{file?'File and declarations':q?'Search results' :'Repository files'}</strong>
    {file?choose({repo,path:file}):dir?choose({repo,path:dir.slice(0,-1),folder:true}):null}
    {file&&repo.current.files[file]?.warning&&<small>{repo.current.files[file].warning}</small>}
    {entries.slice(0,limit).map(e=>e.symbol?choose(e):<button type="button" className="src-entry" key={e.path} onClick={()=>browse(e.path,e.folder)}>
     {e.folder?<Folder/>:<RepoFileIcon path={e.path}/>}<span>{e.path.slice(dir.length)}</span>›</button>)}
    {!entries.length&&<small>{file?'No indexed declarations · You can still link this file.':'No matching files or symbols'}</small>}
    {entries.length>limit&&<button type="button" onClick={()=>more(limit+80)}>Show more</button>}
   </div>
   {source&&<aside className="git-preview"><strong>{value.symbol??value.kind} · {value.ref}</strong>
    {symbol&&<code>{symbol.signature}</code>}
    <a target="_blank" rel="noreferrer" href={codeLinkUrl(source,value)}>{value.path}{value.lines?' · L'+value.lines.start+'–'+value.lines.end:''} <ArrowSquareOut/></a>
   </aside>}
   </>}
  </>}
  <small>Diagram readers can see the saved URL. Open the repository with your own access.</small>
 </div>;
}
