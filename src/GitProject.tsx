import {useEffect,useState} from 'react';
import {ArrowSquareOut,GitBranch,GitlabLogo} from '@phosphor-icons/react';
import {inlineGitLab,parseGitLab,projectProblem,targetProblem,type GitTarget} from '../shared/gitlab';
import {codeLinkUrl,mappingRepository} from '../shared/code-links';
import type {CodeLink,Project} from '../shared/model';
import {repositoryLinks} from '../shared/engineering';
import {pageRequest} from './page-client';
import './git-project.css';

function ProjectURL({value,change,packageOnly=false}:{value:string;change:(t:GitTarget)=>void;packageOnly?:boolean}){
 const [hint,note]=useState('');
 const issue=value&&projectProblem(value);
 return <>
  <label className="git-wide">GitLab project URL<input type="url" required dir="ltr" autoComplete="off" spellCheck={false} value={value}
   placeholder="https://git.company.local:8443/gitlab/team/orders"
   onChange={e=>{
    note('');
    const raw=e.target.value.trim();
    try{
     const t=parseGitLab(raw);
     if(raw.includes('/-/')||raw.endsWith('.git')){
      if(packageOnly&&t.kind==='file'){t.kind='directory';t.path=t.path?.split('/').slice(0,-1).join('/')||'.';}
      change(t);note('Check the detected project, revision and path. For branches containing /, adjust the revision and path manually.');return;
     }
    }catch{ /* Keep partial addresses editable. */ }
    change({url:raw});
   }}/></label>
  <small>{issue||hint||'Paste the HTTPS project or file link. Include the port, installation path and subgroups. Never paste an access token.'}</small>
 </>;
}
function Destination({url,refName,path,caption}:{url?:string;refName?:string;path?:string;caption:string}){
 if(!url)return null;
 const parsed=URL.parse(url);
 if(!parsed||!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password)return null;
 return <aside className="git-preview">
  <small>{caption}</small>
  <strong><GitBranch size={16}/> {parsed.host}{refName?' · '+refName:''}</strong>
  {path&&<code>{path}</code>}
  <a dir="ltr" href={url} target="_blank" rel="noreferrer">{url} <ArrowSquareOut size={14}/></a>
 </aside>;
}
type CatalogItem={start?:number;end?:number;symbol?:string;id:string;name:string;url:string;ref?:string;path?:string;directory:boolean};
function useCatalog(space?:string|null){
 const [items,set]=useState<CatalogItem[]>([]),[failed,fail]=useState(false);
 useEffect(()=>{
  if(!space)return;
  let active=true;
  pageRequest<CatalogItem[]>('/api/spaces/'+space+'/engineering?view=repositories').then(list=>{
   if(active&&Array.isArray(list))set(list.filter(r=>r.url&&!projectProblem(r.url)));
  }).catch(()=>{if(active)fail(true);});
  return ()=>{active=false;};
 },[space]);
 return {items,failed};
}
export function newMapping():CodeLink{
 return {repository:inlineGitLab,gitlabUrl:'',kind:'file',path:''};
}
export function mappingIssue(project:Project,m:CodeLink){
 if(m.gitlabUrl!==undefined){
  const error=projectProblem(m.gitlabUrl);
  if(error)return error;
 }
 const r=mappingRepository(project,m);
 if(!r)return 'Choose a project.';
 return targetProblem(m.path,m.ref||r.ref,m.lines?.start,m.lines?.end,m.kind==='directory');
}
type MappingProps={project:Project;space?:string|null;value:CodeLink;change:(m:CodeLink)=>void;remove?:()=>void;caption:string;sample?:string};
export function MappingEditor({project,space,value:m,change,remove,caption,sample}:MappingProps){
 const {items,failed}=useCatalog(space);
 const patch=(p:Partial<CodeLink>)=>change({...m,...p});
 const direct=m.gitlabUrl!==undefined;
 const [chosen,select]=useState('');
 const selected=items.find(r=>r.id===chosen&&r.url===m.gitlabUrl);
 const issue=mappingIssue(project,m);
 const repo=issue?undefined:mappingRepository(project,m);
 const file=m.kind==='file';
 const samplePath=sample?(m.path==='.'?'':m.path+'/')+sample:m.path;
 return <fieldset className="git-panel">
  <legend>{caption}</legend>
  <label className="git-wide">Project source<select value={selected?'catalog:'+selected.id:direct?'url':'config:'+m.repository} onChange={e=>{
   const key=e.target.value;
   select(key.startsWith('catalog:')?key.slice(8):'');
   if(key==='url')patch({repository:inlineGitLab,gitlabUrl:'',ref:undefined});
   else if(key.startsWith('catalog:')){
    const r=items.find(r=>'catalog:'+r.id===key)!;
    patch({repository:inlineGitLab,gitlabUrl:r.url,ref:r.ref||undefined,lines:!sample&&!r.directory&&r.start?{start:r.start,end:r.end}:undefined,symbol:sample?undefined:r.symbol||undefined,
     kind:sample||r.directory?'directory':'file',path:sample?(r.directory?r.path||'.':r.path?.split('/').slice(0,-1).join('/')||'.'):r.path||''});
   }else patch({repository:key.slice(7),gitlabUrl:undefined,ref:undefined});
  }}>
   <option value="url">GitLab · self-managed or GitLab.com</option>
   {items.length>0&&<optgroup label="Workspace GitLab projects">{items.map(r=><option key={r.id} value={'catalog:'+r.id}>{r.name} · {r.url}</option>)}</optgroup>}
   {project.repositories.length>0&&<optgroup label="Markdown repositories">{project.repositories.map(r=><option key={r.id} value={'config:'+r.id}>{r.name} · {r.url}</option>)}</optgroup>}
  </select></label>
  {selected&&<small>Saving copies this link into the diagram. All diagram readers can see the URL, even if the catalog record is restricted.</small>}
  {failed&&<small>Project list unavailable. Paste a GitLab URL below.</small>}
  {direct&&<ProjectURL value={m.gitlabUrl!} packageOnly={!!sample} change={t=>patch({gitlabUrl:t.url,...t.ref?{ref:t.ref}:{},...t.kind?{path:t.path!,kind:t.kind,lines:t.start?{start:t.start,end:t.end}:undefined}:{}})}/>}
  <label>Branch, tag or commit<input required={direct} dir="ltr" placeholder={direct?'main, release/2.0 or commit SHA':project.repositories.find(r=>r.id===m.repository)?.ref} value={m.ref??''} onChange={e=>patch({ref:e.target.value||undefined})}/></label>
  {!sample&&<label>Link to<select value={m.kind} onChange={e=>patch({kind:e.target.value as CodeLink['kind'],path:'',lines:undefined})}><option value="file">File</option><option value="directory">Directory</option></select></label>}
  <label className="git-wide">{sample?'Package directory':file?'File path':'Directory path'}<input required dir="ltr" placeholder={file?'internal/order/handler.go':'internal/order or . for project root'} value={m.path} onChange={e=>patch({path:e.target.value})}/></label>
  {!sample&&<label>Symbol (optional)<input placeholder="Handler.Execute" value={m.symbol??''} onChange={e=>patch({symbol:e.target.value||undefined})}/></label>}
  {file&&!sample&&<span className="git-lines">{(['start','end'] as const).map(k=><label key={k}>{k==='start'?'Start line':'End line'}<input type="number" min={1} placeholder={k==='start'?'12':'28'} value={m.lines?.[k]??''} onChange={e=>patch({lines:!e.target.value&&k==='start'?undefined:{start:1,...m.lines,[k]:e.target.value?Number(e.target.value):undefined}})}/></label>)}</span>}
  {issue?<small role="status">{issue}</small>:repo&&<Destination caption={sample?'Example file destination':'Link preview'} path={samplePath} refName={m.ref||repo.ref} url={codeLinkUrl(repo,sample?{...m,kind:'file',path:samplePath}:m)}/>}
  {remove&&<button type="button" onClick={remove}>Remove this link</button>}
 </fieldset>;
}

export function RepositoryEditor({fields:f,set}:{fields:Record<string,string>;set:(fields:Record<string,string>)=>void}){
 const patch=(p:Record<string,string>)=>set({...f,...p});
 const provider=f.Provider||(f['Repository URL']&&!f['Repository URL'].includes('gitlab')?'GitHub':'GitLab'),target=f.Target||(f['File path']?'File':'Project');
 const root=f['Repository URL']||'';
 const links=repositoryLinks(f);
 const issue=provider==='GitLab'&&projectProblem(root);
 const problem=target==='Project'&&!f.Revision?undefined:targetProblem(target==='Project'?'.':f['File path']||'',f.Revision||'',f['Start line']?Number(f['Start line']):undefined,f['End line']?Number(f['End line']):undefined,target!=='File');
 const url=issue||problem?undefined:links.at(-1)?.url||root;
 return <fieldset className="git-panel">
  <legend><GitlabLogo size={18}/> Repository reference</legend>
  <p>Save a link for your team. This does not clone code or grant Git access. Private projects open with your own GitLab session.</p>
  <label className="git-wide">Hosting provider<select value={provider} onChange={e=>patch({Provider:e.target.value})}>
   <option value="GitLab">GitLab · self-managed or GitLab.com</option><option>GitHub</option>
   {!['GitLab','GitHub'].includes(provider)&&<option>{provider}</option>}
  </select></label>
  {provider==='GitLab'?<ProjectURL value={root} change={t=>patch({'Repository URL':t.url,Provider:provider,Target:target,...t.ref?{Revision:t.ref}:{},
    ...t.kind?{Target:t.kind==='file'?'File':'Directory','File path':t.path!,'Start line':String(t.start??''),'End line':String(t.end??'')}:{},
    ...t.merge?{'Merge request URL':t.merge}:{}})}/>:<label>Repository URL<input required type="url" value={root} placeholder="https://github.com/team/orders" onChange={e=>patch({'Repository URL':e.target.value})}/></label>}
  <label>What are you linking?<select value={target} onChange={e=>patch({Target:e.target.value,'File path':'','Start line':'','End line':'',Symbol:''})}>
   <option>Project</option><option>Directory</option><option>File</option>
  </select></label>
  <label>Branch, tag or commit {target==='Project'?'(optional)':''}<input required={target!=='Project'} placeholder="main, release/2.0 or commit SHA" value={f.Revision??''} onChange={e=>patch({Revision:e.target.value})}/></label>
  {target!=='Project'&&<label className="git-wide">{target} path<input required value={f['File path']??''} placeholder={target==='File'?'internal/order/handler.go':'internal/order'} onChange={e=>patch({'File path':e.target.value})}/></label>}
  {target==='File'&&<span className="git-lines">{['Start line','End line'].map(k=><label key={k}>{k}<input type="number" min={1} value={f[k]??''} onChange={e=>patch({[k]:e.target.value})}/></label>)}</span>}
  {(target==='File'||f.Symbol)&&<label>Symbol (optional)<input value={f.Symbol??''} placeholder="Handler.Execute" onChange={e=>patch({Symbol:e.target.value})}/></label>}
  {!issue&&problem&&<small role="status">{problem}</small>}
  <Destination url={url} caption={'Preview · '+target} refName={f.Revision} path={f['File path']}/>
  <details open={!!f.Changes||!!f['Merge request URL']}><summary>Merge request and change notes</summary>
   <label>Merge request URL<input type="url" placeholder={root+'/-/merge_requests/42'} value={f['Merge request URL']??''} onChange={e=>patch({'Merge request URL':e.target.value})}/></label>
   <label>Changes<textarea rows={4} value={f.Changes??''} onChange={e=>patch({Changes:e.target.value})}/></label>
  </details>
 </fieldset>;
}
