import {cloudGitHint} from '../shared/git-host';
import {useEffect,useState} from 'react';
import {pageRequest} from './page-client';
import type {Resource} from './WorkspaceBrowser';
import type {ProjectChoice} from '../shared/code-index';
import './integrations.css';

type Run=(input:Record<string,unknown>)=>Promise<any>;
type Props={resource:Resource;spaces:Resource[];csrf:string;close:()=>void};
type Provider={name:string;server:string;provider:string};
type OrgGit={servers:(Provider&{id:string;status:string})[];approved:Omit<Provider,'name'>[]};
const label=(p:Omit<Provider,'name'>)=>(p.provider==='github'?'GitHub Enterprise':'GitLab')+' · '+p.server;
type Git={githubOAuth:boolean;providers:Provider[];shared:{id:string;connection:string;project:ProjectChoice;ref:string}[];connections:{id:string;name:string;server:string;legacy?:boolean}[];bindings:{id:string;space:string;connection_id:string;project:ProjectChoice;revision:string}[]};
type Jira={site:string;name?:string;projects:string[]};
export function Integrations({resource,spaces,csrf,close}:Props){
 const org=resource.kind==='organization';
 const url=org?'/api/organizations/'+resource.id+'/jira':'/api/projects/'+resource.id+'/git';
 const [jira,setJira]=useState<Jira>(),[git,setGit]=useState<Git>(),[busy,wait]=useState(false),[error,report]=useState(''),[notice,notify]=useState('');
 const [hosts,setHosts]=useState<OrgGit>(),[selected,select]=useState('');
 const [serverHint,setServerHint]=useState('');
 const orgUrl='/api/organizations/'+resource.id+'/git';
 const connection=git?.connections.find(c=>c.id===selected);
 function load(){
  return org?Promise.allSettled([pageRequest<Jira>(url).then(setJira),pageRequest<OrgGit>(orgUrl).then(setHosts)]).then(results=>{for(const r of results)if(r.status==='rejected')report(r.reason.message);}):pageRequest<Git>(url).then(setGit);
 }
 useEffect(()=>{void load().catch(e=>report(e.message));},[url]);
 async function run(body:Record<string,unknown>,target=url){
  wait(true);report('');notify('');
  try{
   const result=await pageRequest<{id?:string}>(target,csrf,body);
   if(body.op!=='browse'){
    await load();
    if(result.id)select(result.id);
    notify('Changes saved.');
   }
   return result;
  }catch(e){report((e as Error).message);}
  finally{wait(false);}
 }
 async function authorize(name:string,privateRepos:boolean){
  const popup=window.open('about:blank','_blank','popup,width=700,height=760');
  if(!popup){report('Allow popups to connect to GitHub.');return;}
  popup.opener=null;
  wait(true);report('');notify('');
  const channel=new BroadcastChannel('omnidocs-github');
  try{
   const {url:target,state,ticket}=await pageRequest<{url:string;state:string;ticket:string}>(url,csrf,{op:'authorize',privateRepos});
   const code=await new Promise<string>((resolve,reject)=>{
    const end=Date.now()+600000;
    const timer=setInterval(()=>{
     if(Date.now()>end||popup.closed){clearInterval(timer);reject(Error('Authorization cancelled or expired.'));}
    },1000);
    channel.onmessage=({data})=>{
     if(data?.state!==state)return;
     clearInterval(timer);
     if(data.code)resolve(data.code);else reject(Error('GitHub access was not approved.'));
    };
    popup.location.replace(target);
   });
   await run({op:'oauth',name,state,ticket,code});
  }catch(e){report((e as Error).message);}
  finally{channel.close();popup.close();wait(false);}
 }
 const index=(id:string)=>'/api/spaces/'+id+'/code-index';
 return <section className="service-modal tenant-integration">
  <header className="service-resource-heading"><div><small>{resource.kind} · {resource.name}</small><h2>Integrations</h2></div><button className="button secondary" onClick={close} disabled={busy}>Close</button></header>
  <small>{org?'Organization':'Project'} ID · {resource.id}</small>
  {error&&<p role="alert" className="editor-error">{error}</p>}
  <div role="status">{busy?'Checking connection…':notice}</div>
  {jira&&<form className="editor-form" key={JSON.stringify(jira)} onSubmit={async e=>{
   e.preventDefault();
   const form=e.currentTarget,fields=new FormData(form),token=String(fields.get('token')).trim();
   if(await run({site:fields.get('site'),token:token||undefined,projects:String(fields.get('projects')).split(/[\s,]+/).filter(Boolean)}))form.reset();
  }}>
   <h3>Jira Server / Data Center</h3>
   {jira.name&&<strong>Connected as {jira.name}</strong>}
   <p>All members with access to a Space can look up issues in the projects below. Use a dedicated read-only account.</p>
   <label>Jira base URL<input required type="url" name="site" placeholder="https://jira.example.org" defaultValue={jira.site}/></label>
   <label>Access token<input required={!jira.name} type="password" autoComplete="new-password" name="token" placeholder={jira.name?'Leave blank to keep this token':''}/></label>
   <label>Allowed project keys<input name="projects" required defaultValue={jira.projects.join(', ')} placeholder="OPS, WEB"/></label>
   <button className="button primary" disabled={busy}>Test &amp; save Jira</button>
   {jira.name&&<button type="button" className="text-button" disabled={busy} onClick={()=>{if(confirm('Disconnect Jira for this organization? Saved issue links will remain.'))void run({disconnect:true});}}>Disconnect Jira</button>}
  </form>}
  {org&&hosts&&<section>
   <h3>Self-hosted Git servers</h3>
   <p>Register an internal server for {resource.name}. For GitHub.com and GitLab.com, open Project → Integrations directly.</p>
   {hosts.servers.map(h=><article key={h.id}><strong>{h.name}</strong>{label(h)}
    <small>{h.status==='pending'?'Pending approval · Ask a site administrator to review this server in Admin → Settings.':h.status==='conflict'?'Provider mismatch · Check server configuration.':'Available to project owners'}</small>
    <button className="text-button" disabled={busy} onClick={()=>{if(confirm('Remove this server from the organization?'))void run({op:'delete',id:h.id},orgUrl);}}>Remove server</button>
   </article>)}
   <form className="editor-form" onSubmit={async e=>{
    e.preventDefault();const form=e.currentTarget;
    if(await run({op:'create',...Object.fromEntries(new FormData(form))},orgUrl))form.reset();
   }}>
    <label>Server name<input name="name" required maxLength={100} placeholder="Engineering Git"/></label>
    <label>Server type<select name="provider" required><option value="gitlab">GitLab Self-Managed</option><option value="github">GitHub Enterprise Server</option></select></label>
    <label>Server URL<input name="server" onChange={e=>setServerHint(cloudGitHint(e.target.value))} type="url" required maxLength={512} placeholder="https://git.example.com" list="approved-git-hosts"/></label>
    <datalist id="approved-git-hosts">{hosts.approved.filter(h=>!hosts.servers.some(s=>s.server===h.server)).map(h=><option key={h.server} value={h.server}>{label(h)}</option>)}</datalist>
    {serverHint?<strong role="status">{serverHint}</strong>:<small>Enter the HTTPS base URL without a repository path or token. New servers need site administrator approval before projects can connect.</small>}
    <button className="button primary" disabled={busy||!!serverHint}>Register server</button>
   </form>
  </section>}
  {org&&<OrgSSO org={resource.id} csrf={csrf}/>}
  {!org&&<ProjectSources {...{resource,spaces,csrf,close}}/>}
  {git&&<>
   <h3>GitHub &amp; GitLab</h3>
   {git.githubOAuth&&<form className="editor-form" onSubmit={e=>{
    e.preventDefault();const fields=new FormData(e.currentTarget);
    void authorize(String(fields.get('name')),fields.has('private'));
   }}>
    <label>GitHub.com connection name<input name="name" required maxLength={100} defaultValue="GitHub"/></label>
    <label><input type="checkbox" name="private"/> Request private repository access</label>
    <small>GitHub’s private repo permission includes write access. OmniDocs only reads. For narrower access, use a fine-grained read-only token below.</small>
    <button className="button primary" disabled={busy}>Connect with GitHub</button>
   </form>}
   <details open={!git.connections.length&&!git.githubOAuth}><summary>Add connection with a token</summary>
    <form className="editor-form" onSubmit={async e=>{
     e.preventDefault();const form=e.currentTarget;
     if(await run({op:'create',...Object.fromEntries(new FormData(form))}))form.reset();
    }}>
     <label>Name<input name="name" required maxLength={100} placeholder="Platform team"/></label>
     <label>Provider<select name="server">{git.providers.map(p=><option key={p.server} value={p.server}>{p.name}{p.server!=='https://github.com'&&p.server!=='https://gitlab.com'?' · '+label(p):''}</option>)}</select></label>
     <small>Self-hosted servers are registered in Organization → Integrations.</small>
     <label>Read-only token<input name="token" required minLength={8} type="password" autoComplete="new-password"/></label>
     <button className="button primary" disabled={busy}>Test &amp; connect</button>
    </form>
   </details>
   {git.connections.map(c=><article key={c.id}>
    <div><strong>{c.name}</strong> · {c.server}</div>
    {c.legacy&&<p>Imported connection · limited to its original repository and Space.</p>}
    {git.shared.filter(a=>a.connection===c.id).map(a=><div key={a.id} className="service-access-row"><span>{a.project.path} @ {a.ref} · All Spaces</span>
     <button className="text-button" disabled={busy} onClick={()=>{if(confirm('Remove this repository, its indexes and sync history from all Spaces? Saved documents stay intact.'))void run({op:'unassign',id:a.id});}}>Remove from project</button></div>)}
    {git.bindings.filter(b=>b.connection_id===c.id).map(b=><div key={b.id} className="service-access-row"><span>{spaces.find(s=>s.id===b.space)?.name||'Archived space'} · {b.project.path} @ {b.revision}</span>
     <button className="text-button" disabled={busy} onClick={()=>{if(confirm('Remove this assignment, its index and sync history? Saved documents stay intact.'))void run({op:'remove',id:b.id},index(b.space));}}>Unassign</button></div>)}
    <details><summary>Manage credentials</summary>
     <form className="editor-form" onSubmit={async e=>{
      e.preventDefault();const form=e.currentTarget;
      if(await run({op:'rotate',id:c.id,token:new FormData(form).get('token')}))form.reset();
     }}>
      <label>Replacement token<input name="token" type="password" autoComplete="new-password" minLength={8} required/></label>
      <button className="button secondary" disabled={busy}>Test &amp; replace</button>
     </form>
     <button disabled={busy||git.shared.some(a=>a.connection===c.id)||git.bindings.some(b=>b.connection_id===c.id)} className="text-button" onClick={()=>{if(confirm('Delete this connection?'))void run({op:'delete',id:c.id});}}>Delete connection</button>
    </details>
    {!c.legacy&&<button className="button secondary" disabled={busy} onClick={()=>select(c.id)}>Assign repositories</button>}
   </article>)}
   {connection&&!connection.legacy&&<section className="editor-form">
    <h3>Assign from {connection.name}</h3>
    <p>All current and future Spaces in {resource.name} will have access to the selected repositories. All Space members, including viewers, can read file contents and see indexed paths, signatures and change history.</p>
    <Assign key={connection.id} connection={connection.id} github={git.providers.find(p=>p.server===connection.server)?.provider==='github'} busy={busy} run={input=>run(input)} done={()=>select('')}/>
   </section>}
  </>}
 </section>;
}
function Assign({connection,run,busy,done,github}:{connection:string;run:Run;busy:boolean;done:()=>void;github:boolean}){
 const [search,query]=useState(''),[page,setPage]=useState(1);
 const [list,set]=useState<{items:ProjectChoice[];more:boolean}>(),[selected,select]=useState<{id:number;area:string;ref:string}[]>([]);
 async function browse(n:number){
  set(undefined);
  const result=await run({op:'browse',connection,search,page:n});
  if(result){set(result);setPage(n);}
 }
 return <section>
 {github&&<small>Paste a GitHub repository URL or enter owner/repository for a direct lookup. Short names filter the current page.</small>}
 <form onSubmit={e=>{e.preventDefault();void browse(1);}}>
 <div className="intel-controls"><input type="search" value={search} onChange={e=>query(e.target.value)} placeholder={github?"Repository URL or owner/repository":"Project name or group"}/><button className="primary" disabled={busy}>Find repositories</button></div></form>
 {list&&<><p>Connected · {list.items.length} repositories on this page</p>
 {list.items.map(p=>{
  const item=selected.find(x=>x.id===p.id);
  return <div key={p.id} className="intel-controls"><label><input type="checkbox" checked={!!item} onChange={()=>select(item?selected.filter(x=>x!==item):[...selected,{id:p.id,ref:p.branch,area:'backend'}])}/>{p.path}</label>
  {item&&<><input aria-label={'Revision '+p.path} placeholder="Branch, tag or SHA" value={item.ref} onChange={e=>select(selected.map(x=>x===item?{...x,ref:e.target.value}:x))}/>
  <select aria-label={'Area '+p.path} value={item.area} onChange={e=>select(selected.map(x=>x===item?{...x,area:e.target.value}:x))}>{areas}</select></>}</div>;
 })}
 <div className="intel-controls"><button disabled={busy||page===1} onClick={()=>browse(page-1)}>Previous</button>{page}<button disabled={busy||!list.more} onClick={()=>browse(page+1)}>Next</button>
 <button className="primary" disabled={busy||!selected.length||selected.length>12||selected.some(s=>!s.ref)} onClick={async()=>{if(await run({op:'attach',connection,projects:selected})){done();}}}>Assign {selected.length} repositories</button></div>
 <small>Choose up to 12 at once. Set the analysis root before the first sync.</small></>}
 </section>;
}
const areas=['backend','frontend','shared'].map(a=><option key={a}>{a}</option>);

type SourceInfo={items:{id:string;name:string;spaces:string[];record?:string;intervalMinutes?:number}[];records:{id:string;name:string;space:string;kind:string}[]};
function ProjectSources({resource,spaces,csrf}:Props){
 const url='/api/projects/'+resource.id+'/sources';
 const [data,set]=useState<SourceInfo>(),[busy,wait]=useState(false),[error,report]=useState('');
 const [targets,choose]=useState<string[]>([]),[kind,change]=useState('environment'),[record,select]=useState('');
 const load=()=>pageRequest<SourceInfo>(url).then(set);
 useEffect(()=>{void load().catch(e=>report(e.message));},[url]);
 async function save(input:object,form?:HTMLFormElement){
  wait(true);report('');
  try{
   await pageRequest(url,csrf,input);
   await load();
   if(form){form.reset();choose([]);select('');change('environment');}
  }catch(e){report((e as Error).message);}finally{wait(false);}
 }
 return <section><h3>Infrastructure &amp; CI</h3>
  <p>Connect Kubernetes, Argo CD, Grafana, Prometheus, Sentry or CI JSON to selected Spaces.</p>
  {data?.items.map(s=><div key={s.id} className="service-access-row"><span><strong>{s.name}</strong>{spaces.filter(t=>s.spaces.includes(t.id)).map(t=>t.name).join(', ')}
   {s.intervalMinutes&&<small>Every {s.intervalMinutes} min</small>}
   {s.record&&<small>{data.records.find(r=>r.id===s.record&&s.spaces.includes(r.space))?.name} · {location.origin}/api/engineering/hooks/{s.spaces[0]}/{s.record}</small>}</span>
   <button className="text-button" disabled={busy} onClick={()=>{if(confirm('Remove this source and stop future refreshes?'))void save({remove:s.id});}}>Remove</button></div>)}
  <details><summary>Add a project source</summary>
   <form className="editor-form" onSubmit={e=>{
    e.preventDefault();const f=e.currentTarget,d=new FormData(f);
    void save({kind,spaces:targets,name:d.get('name'),url:d.get('url'),token:d.get('token')||undefined,
     record:record||undefined,intervalMinutes:Number(d.get('minutes'))||undefined,hook:d.get('hook')||undefined},f);
   }}>
    <label>Name<input name="name" required maxLength={100}/></label>
    <label>Destination<select value={kind} onChange={e=>{change(e.target.value);select('');}}>
     <option value="environment">Infrastructure</option><option value="requirement">Requirement test result</option><option value="repo">Repository changes</option>
    </select></label>
    <label>Approved HTTPS endpoint<input type="url" required name="url" placeholder="https://monitor.example.org/api/status"/></label>
    <label>Bearer token (optional)<input type="password" autoComplete="new-password" name="token"/></label>
    <fieldset><legend>Spaces with access</legend>
     {spaces.map(s=><label key={s.id}><input type="checkbox" checked={targets.includes(s.id)} onChange={e=>{choose(e.target.checked?[...targets,s.id]:targets.filter(id=>id!==s.id));select('');}}/>{s.name}</label>)}
    </fieldset>
    {targets.length===1&&<label>Refresh target<select value={record} onChange={e=>select(e.target.value)}>
     <option value="">Manual preview</option>
     {data?.records.filter(r=>r.space===targets[0]&&r.kind===kind).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
    </select></label>}
    {record&&<>
     <label>Interval in minutes (optional)<input name="minutes" type="number" min={1} max={1440}/></label>
     <label>Webhook secret (optional)<input type="password" autoComplete="new-password" name="hook" minLength={24}/></label>
    </>}
    <button className="button primary" disabled={busy||!targets.length}>Save source</button>
   </form>
  </details>
  {error&&<p role="alert">{error}</p>}
 </section>;
}

function OrgSSO({org,csrf}:{org:string;csrf:string}){
 const url='/api/organizations/'+org+'/sso';
 type Config={issuer?:string;clientId?:string;configured:boolean;domain?:string;allowedNetworks:string;login:string;callback:string};
 const [settings,set]=useState<Config>(),[busy,wait]=useState(false),[error,report]=useState('');
 const load=()=>pageRequest<Config>(url).then(set);
 useEffect(()=>{void load().catch(e=>report(e.message));},[url]);
 async function save(data:object){
  wait(true);report('');
  try{await pageRequest(url,csrf,data);await load();}catch(e){report((e as Error).message);}finally{wait(false);}
 }
 return <section><h3>Organization SSO · ZITADEL</h3>
  {settings&&<form key={JSON.stringify(settings)} className="editor-form" onSubmit={e=>{e.preventDefault();void save(Object.fromEntries(new FormData(e.currentTarget)));}}>
   <p>Verified members can enter their work email on the sign-in page or use the direct link. Automatic routing requires a unique domain and network match.</p>
   <label>Redirect URI<input readOnly value={settings.callback}/></label>
   <label>Issuer URL<input type="url" required name="issuer" defaultValue={settings.issuer}/></label>
   <label>Client ID<input required name="clientId" defaultValue={settings.clientId}/></label>
   <label>Allowed client IPs or CIDRs (optional)<textarea name="allowedNetworks" defaultValue={settings.allowedNetworks}/></label>
   <button className="button primary" disabled={busy}>Save organization SSO</button>
   {settings.domain&&<label>Sign-in link · {settings.domain}<input readOnly value={settings.login} onFocus={e=>e.target.select()}/></label>}
   {settings.configured&&<button type="button" className="text-button" disabled={busy} onClick={()=>{if(confirm('Disable this organization sign-in link?'))void save({disconnect:true});}}>Disable organization SSO</button>}
  </form>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
