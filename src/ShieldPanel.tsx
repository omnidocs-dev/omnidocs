import {useEffect,useState} from 'react';
import {ArrowClockwise,ShieldCheck,WarningCircle,Database,Scan,SlidersHorizontal,Gauge,ShieldChevron,MagnifyingGlass,CaretRight} from '@phosphor-icons/react';
import {adminRequest,AdminRequestError} from './admin-client';
import type {OmniShield} from '../server/service/omni-shield';
import './shield.css';

type Report=ReturnType<OmniShield['report']>&{runtime:ReturnType<OmniShield['runtime']>};
type Row=Report['routes'][number];
const fmt=(n:number)=>n.toLocaleString();
const time=(n:number)=>new Date(n).toLocaleTimeString();
const modes=['learning','monitor','enforce','strict'];
const tabs=['Overview','API policies','Events','Blocked IPs','Rules','Coverage','Client IP'];
const names=new Intl.DisplayNames(['en'],{type:'region'});
const region=(code:string)=>/^[A-Z]{2}$/.test(code)?names.of(code)+' · '+code:code;
const custom=[
 ['OD-100','Diagnostic check · 403 without an IP block'],
 ['OD-101','Repository metadata · immediate IP block'],
 ['OD-102','Private configuration and secrets · immediate IP block'],
 ['OD-103','Backup and deployment files · immediate IP block'],
 ['OD-104','Active IP restriction · 429 with Retry-After'],
 ['11001','Parse JSON request bodies'],
 ['11002','Use application validation for rich content and signed webhooks'],
 ['11003','Allow GET, HEAD, POST and DELETE'],
 ['11004','Block at level 1, detect through level 2, inbound threshold 5'],
 ['920350','Disabled · numeric hosts are checked against the configured origin']
];
const blocking=(mode:string)=>mode==='enforce'||mode==='strict';

export function ShieldPanel({token,onExpired}:{token:string;onExpired:()=>Promise<void>}){
 const [minutes,setMinutes]=useState(5),[batchMode,setBatchMode]=useState('monitor');
 const [selected,choose]=useState<Record<string,number>>({});
 const [report,setReport]=useState<Report>(),[revision,refresh]=useState(0);
 const [search,filter]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [offline,setOffline]=useState(false),[tab,select]=useState(0),[mode,setMode]=useState(''),[page,setPage]=useState(0);
 const [notice,setNotice]=useState(''),[checking,check]=useState(true);
 useEffect(()=>{
  let active=true;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),9000);
  check(true);
  fetch('/admin/api/shield',{cache:'no-store',signal:controller.signal}).then(async res=>{
   if(res.status===401){if(active)void onExpired();throw Error()}
   if(!res.ok)throw Error();
   const data:Report=await res.json();
   if(!data.runtime)throw Error();
   if(active){setReport(data);setOffline(false)}
  }).catch(()=>{if(active)setOffline(true)}).finally(()=>{if(active)check(false)});
  const timer=setTimeout(()=>refresh(n=>n+1),15000);
  return ()=>{active=false;controller.abort();clearTimeout(timeout);clearTimeout(timer)};
 },[revision,onExpired]);
 async function submit(body:unknown,message:string){
  setBusy(true);setError('');setNotice('');
  try{
   await adminRequest('shield',body,token);
   setNotice(message);choose({});refresh(n=>n+1);
  }catch(e){if(e instanceof AdminRequestError&&e.status===401)void onExpired();setError((e as Error).message)}finally{setBusy(false)}
 }
 const rt=report?.runtime,gw=rt?.gateway;
 const stale=offline||!rt;
 const paused=!!gw?.until;
 useEffect(()=>{
  if(!gw?.until||!rt||stale)return;
  const timer=setTimeout(()=>refresh(n=>n+1),Math.max(1000,gw.until-rt.checkedAt+150));
  return ()=>clearTimeout(timer);
 },[gw,rt,stale]);
 const services=rt?[
  {icon:ShieldChevron,name:'Web firewall',detail:gw?'Coraza · OWASP CRS · '+gw.mode:report?.gateway?'No gateway evidence':'Gateway not configured',status:gw?blocking(gw.mode)?'Enforcing':'Detect only':report?.gateway?'Unknown':'Off'},
  {icon:SlidersHorizontal,name:'API policies',detail:report?.routes.length+' operations · '+report?.routes.filter(r=>blocking(r.policy.mode)).length+' enforcing',status:rt.policies?'Running':'Unknown'},
  {icon:Gauge,name:'Rate limiter',detail:'Request budget check',status:rt.limiter?'Passed':'Unknown'},
  {icon:Scan,name:'Response screening',detail:'Sensitive field self-test',status:rt.screening?'Passed':'Failed'},
  {icon:Database,name:'Policy storage',detail:rt.savedAt?'Last write '+time(rt.savedAt):'Waiting for first write',status:rt.saveFailed?'Failed':rt.savedAt?'Saved':'Pending'}
 ]:[];
 const healthy=!stale&&services.every(s=>['Enforcing','Running','Passed','Saved'].includes(s.status));
 const rows=(report?.routes??[]).filter(r=>(r.key+' '+r.profile).toLowerCase().includes(search.toLowerCase())&&(!mode||r.policy.mode===mode)).sort((a,b)=>b.blocked-a.blocked||b.alerts-a.alerts||a.key.localeCompare(b.key));
 const editable=rows.filter(r=>r.editable);
 const count=Object.keys(selected).length;

 const matches=(...fields:unknown[])=>fields.join(' ').toLowerCase().includes(search.toLowerCase().trim());
 const events=(report?.events??[]).filter(e=>matches(e.key,e.reason,e.decision,e.detail?.ID,e.detail?.IP,region(e.detail?.Country??''),e.detail?.Status,JSON.stringify(e.detail?.Rules)));
 const blocks=(report?.blocks??[]).filter(b=>matches(b.IP,region(b.Country),b.Reason));
 const pages=Math.max(1,Math.ceil((tab===3?blocks.length:rows.length)/12)),offset=Math.min(page,pages-1)*12;
 const catalog=report?.catalog,identity=report?.identity;
 const groups=Object.entries(catalog?.Groups??{});
 const rules=groups.filter(([group,ids])=>matches(group,ids.join(' ')));
 function go(i:number){choose({});select(i);filter('');setMode('');setPage(0);setError('');setNotice('')}
 return <section className="shield-panel">
  <header><div><h1>Security</h1><span>OmniShield · {rt?'Last checked '+time(rt.checkedAt):'Checking services'} · Every 15s</span></div>
   <button onClick={()=>refresh(n=>n+1)} disabled={checking}><ArrowClockwise size={17}/>{checking?'Checking…':'Refresh'}</button>
  </header>
  {offline&&<p role="alert">Live checks unavailable. {rt?'Showing the last report. Policy changes paused.':'Retrying automatically.'}</p>}
  {report&&rt&&<>
   <nav aria-label="Security views">{tabs.map((t,i)=><button key={t} aria-current={tab===i?'page':undefined} onClick={()=>go(i)}>{t}{i===3&&<small>{report.blocks.length}</small>}{i===1&&<small>{report.routes.length}</small>}</button>)}</nav>
   {!report.blockStorage&&<p role="alert">Cannot save IP restrictions. Current blocks may be lost on restart.</p>}
   {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
   {(tab===0||paused)&&<article className={'os-switch'+(paused?' os-paused':'')}>
    <div><strong>{stale?'WAF status unknown':paused?'WAF blocking paused until '+time(gw!.until):'WAF blocking'}</strong>
     <span>{paused?'Automatic restart scheduled. Rules still detect and record matches.':gw?.controllable?'Temporarily stop blocking across all routes. IP blocks, private file protection and API policies stay active.':'Live controls require an enforcing gateway.'}</span></div>
    {gw?.controllable&&<div className="shield-actions">
     {!paused&&<select aria-label="Pause duration" value={minutes} onChange={e=>setMinutes(Number(e.target.value))}>{[1,5,15].map(n=><option key={n} value={n}>{n} min</option>)}</select>}
     <button disabled={busy||stale||checking} onClick={()=>{
      if(!paused&&!confirm('Pause WAF blocking on all routes for '+minutes+' minutes? Requests will still be inspected.'))return;
      void submit({action:'firewall',minutes:paused?0:minutes},paused?'Gateway confirmed blocking resumed.':'Gateway confirmed the temporary pause.');
     }}>{paused?'Resume blocking':'Pause blocking'}</button>
    </div>}
   </article>}
   {tab===0?<><div className="os-grid">
    <article><div className={'os-banner '+(healthy?'':'os-warn')}>
     {healthy?<ShieldCheck size={32} weight="duotone"/>:<WarningCircle size={32}/>}
     <div><h2>{stale?'Status unknown':healthy?'All checks passed':'Review protection'}</h2><span>{stale?'Connection lost':'Security services · Current process'}</span></div>
    </div>
    {services.map(({name,detail,status,icon:Icon})=><div key={name} className="os-service">
     <Icon size={22} weight="duotone"/><div><strong>{name}</strong><span>{detail}</span></div>
     <b className={!stale&&['Enforcing','Running','Passed','Saved'].includes(status)?'os-ok':'os-check'}>{stale?'Unknown':status}</b>
    </div>)}</article>
    <article className="os-activity">
     <header><h2>API activity</h2><span>Last 15 minutes</span></header>
     <div className="os-totals">{(['hits','alerts','blocks'] as const).map((field,i)=><div key={field}><span>{['Requests','Policy alerts','Policy blocks'][i]}</span><strong>{fmt(rt.traffic.reduce((n,b)=>n+b[field],0))}</strong></div>)}</div>
     <div className="os-chart" aria-label="Requests per minute">{rt.traffic.map(b=>{
      const label=time(b.at)+' · '+(b.available?fmt(b.hits)+' requests · '+b.blocks+' blocks':'Before startup');
      return <div key={b.at} tabIndex={0} aria-label={label} data-tip={label}><i style={{height:Math.max(2,b.hits*92/Math.max(1,...rt.traffic.map(x=>x.hits)))+'%',background:!b.available?'transparent':!b.hits?'#cbc8bc':b.blocks?'#b4452f':'#257c70'}}/></div>
     })}</div>
     <div className="os-axis"><span>14 min ago</span><span>7 min ago</span><span>Current minute</span></div>
     <p>Requests per minute · Red marks minutes with blocks. Health and dashboard checks excluded.</p>
     <footer><strong>Gateway since startup</strong><span>{gw?fmt(gw.inspected)+' inspected · '+fmt(gw.refused)+' refused':'No gateway data'}</span></footer>
    </article>
   </div>
   <div className="os-versions"><span>Coraza <strong>{catalog?.Coraza||'Unverified'}</strong></span><span>OWASP CRS <strong>{catalog?.CRS||'Unverified'}</strong></span>
    <span>Caddy <strong>{rt.caddy||'v2.11.9 · build only, not observed'}</strong></span>
    <span>Active blocks <strong>{stale?'Unknown':report.blocks.length}</strong></span></div>
   <article><header><h2>Recent events</h2><button onClick={()=>go(2)}>View events <CaretRight/></button></header><Events items={events.slice(0,4)}/></article></>:tab===6?<div className="os-origin">
    <article><header><h2>Client IP &amp; trusted proxies</h2><strong>{stale||!gw?'Unverified':identity?.mode||'Unknown'}</strong></header>
     <p>Current dashboard request · {time(rt.checkedAt)}</p>
     <div className="os-versions"><span>Client IP <strong>{rt.client.ip||'Unknown'}</strong></span>
      <span>Source <strong>{rt.client.source||'Unknown'}</strong></span></div>
     <p>Network peer → client</p><code>{rt.client.chain?.join(' → ')||'No verified chain'}</code>
    </article>
    <article><header><h2>Trust configuration</h2><span>Deployment settings · read only</span></header>
     {!identity||!gw||stale?<p>Refresh to verify the running gateway configuration.</p>:identity.mode==='TCP'||identity.mode==='Direct'?<p>Direct connection. Client address headers are ignored.</p>:<>
      <p>Default source · <strong>{identity.header}</strong></p>
      <p>Trusted peers · {identity.networks?.join(', ')||'Isolated Caddy connection'}</p>
      {identity.profiles?.map(p=><footer key={p.Network}><code>{p.Network}</code><strong>{p.Headers.join(' + ')}</strong></footer>)}
      <p>The most specific matching network selects the headers. All selected headers must resolve to the same address. Chains stop at the first untrusted address from the right.</p>
     </>}
     <p>Configure trusted networks with <code>OMNIDOCS_WAF_NETWORKS</code> and header overrides with <code>OMNISHIELD_PROXY_PROFILES</code>. Verify the client address here after deployment.</p>
    </article>
   </div>:<>
    <div className="os-tools"><label><MagnifyingGlass size={18}/><input type="search" placeholder={tab===1||tab===5?'Search method, path or profile':tab===3?'Search IP, country or reason':tab===4?'Search rule ID or family':'Search IP, country, request ID, rule or status'} aria-label="Search security" value={search} onChange={e=>{filter(e.target.value);choose({});setPage(0)}}/></label>
     {tab===1&&<select aria-label="Filter by mode" value={mode} onChange={e=>{setMode(e.target.value);choose({});setPage(0)}}><option value="">All modes</option>{modes.map(m=><option key={m}>{m}</option>)}</select>}
    </div>
    {tab===5?<article className="os-coverage">
     <header><h2>Contract coverage</h2><span>{rows.length} matching operations</span></header>
     <div className="os-versions">{[['Tested success',rows.filter(r=>r.evidence?.success).length],['Tested 4xx',rows.filter(r=>r.evidence?.error).length],['Live requests',rows.filter(r=>r.hits).length],['Approved',rows.filter(r=>r.policy.baseline.length).length]].map(([label,n])=><span key={label}>{label} <strong>{n} / {rows.length}</strong></span>)}</div>
     <p>Tests cover example responses. Live counts include rejected requests. Only an administrator can approve observed shapes. Alerts include policy drift and screening decisions.</p>
     <div className="os-row os-head"><span>Operation</span><span>Test status</span><span>4xx test</span><span>Shapes</span><span>Alerts</span></div>
     {rows.map(r=><div key={r.key} className="os-row"><div><strong>{r.key}</strong>
      <span>{r.transport?'Transport':r.requestSchema?'JSON body':'Parameters'} · {r.fields.length?'Query: '+r.fields.join(', '):'No query'} · {r.policy.mode}</span></div>
      <span>{r.evidence?.status?.join(', ')||'Missing'}</span><span>{r.evidence?.error?'Yes':'—'}</span>
      <span>{r.samples.length} seen<br/>{r.policy.baseline.length} approved</span><span>{fmt(r.alerts)}</span></div>)}
    </article>:tab===3?<article>
     <header><h2>Blocked IPs</h2><span>{blocks.length} shown · {catalog?.BlockMinutes??'—'} min per block</span></header>
     <p>Private files trigger an immediate block. Three CRS rejections within one minute also block the client. A release applies to this block only.</p>
     {!blocks.length&&<p>{stale||!gw?'Waiting for gateway data.':search?'No matching IPs.':'No active IP blocks.'}</p>}
     {blocks.slice(offset,offset+12).map(b=><div className="os-ban" key={b.IP}>
      <div><strong>{b.IP}</strong><span>{region(b.Country)}</span></div>
      <div><strong>{b.Reason}</strong><span>Since {new Date(b.Since).toLocaleString()}</span></div>
      <div><strong>Until {time(b.Until)}</strong><span>{Math.max(1,Math.ceil((b.Until-rt.checkedAt)/60000))} min left</span></div>
      <button disabled={busy||stale||!gw} onClick={()=>{
       if(confirm('Release '+b.IP+' now? Future matches can block it again.'))void submit({action:'release',ip:b.IP,until:b.Until},'Gateway released '+b.IP);
      }}>Unblock</button>
     </div>)}
     {blocks.length>12&&<footer><button disabled={!offset} onClick={()=>setPage(offset/12-1)}>Previous</button>Page {offset/12+1} of {pages}<button disabled={offset/12+1>=pages} onClick={()=>setPage(offset/12+1)}>Next</button></footer>}
    </article>:tab===4?<article>
     <header><h2>Rule inventory</h2><span>Coraza {catalog?.Coraza} · CRS {catalog?.CRS}</span></header>
     {catalog?<><div className="os-versions"><span>Loaded entries <strong>{catalog.Loaded}</strong></span><span>Numeric IDs <strong>{groups.reduce((n,[,ids])=>n+ids.length,0)}</strong></span><span>Blocking level <strong>1</strong></span><span>Detection level <strong>2</strong></span></div>
      <p>Loaded entries include setup, exclusions and control flow. Only matching rules contribute to a decision. Rules with level tags include {Object.entries(catalog.Levels).map(([k,v])=>k.replace('paranoia-level/','PL')+' · '+v).join(', ')}.</p>
      <header><h2>OmniDocs controls</h2></header>
      {custom.filter(pair=>matches(...pair)).map(([id,title])=><div key={id} className="os-custom"><code>{id}</code>{title}</div>)}
      <header><h2>Loaded rule families</h2><span>{rules.length} shown</span></header>
      {rules.map(([group,ids])=><details className="os-family" key={group}><summary><strong>{group}</strong> · {ids.length}</summary><code>{ids.join('  ·  ')}</code></details>)}
     </>:<p>Rule inventory unavailable. Check the gateway connection.</p>}
    </article>:tab===2?<article><header><h2>Security events</h2><span>Latest 100 · {events.length} shown</span></header><Events items={events}/></article>:<>

     <article><header><h2>Route policies</h2><span>{rows.length} results · Cumulative totals</span></header>
     <div className="os-batch">
      <label><input type="checkbox" disabled={!editable.length} checked={!!count&&count===editable.length} onChange={e=>choose(e.target.checked?Object.fromEntries(editable.map(r=>[r.key,r.policy.revision])):{})}/> All editable matches ({editable.length})</label>
      <span>{count} selected across pages</span>
      <select aria-label="Group policy mode" value={batchMode} onChange={e=>setBatchMode(e.target.value)}>{modes.map(m=><option key={m}>{m}</option>)}</select>
      <button disabled={!count||stale||busy||checking} onClick={()=>{
       if(confirm('Apply '+batchMode+' to '+count+' selected API policies? The gateway will keep its current settings.'))
        void submit({action:'batch',mode:batchMode,routes:Object.entries(selected).map(([key,revision])=>({key,revision}))},'Group policy update saved.');
      }}>Apply to selected</button>
     </div>
     <div className="os-row os-head"><span>Method &amp; path</span><span>Mode</span><span>Requests</span><span>Alerts</span><span>Blocked</span></div>
     {!rows.length&&<p>No policies match this filter.</p>}
     {rows.slice(offset,offset+12).map(r=>
      <div key={r.key} className="os-selectable">
       <input type="checkbox" aria-label={'Select '+r.key} disabled={!r.editable} checked={r.key in selected} onChange={e=>{
        const next={...selected};if(e.target.checked)next[r.key]=r.policy.revision;else delete next[r.key];choose(next);
       }}/>
       <details><summary className="os-row"><strong><CaretRight/>{r.key}</strong><span>{r.policy.mode}</span><span>{fmt(r.hits)}</span><span>{fmt(r.alerts)}</span><span>{fmt(r.blocked)}</span></summary>
       <div className="os-body"><strong>{r.profile} · Revision {r.policy.revision}</strong>
       <p>Base budget {r.limit}/min · Peak {fmt(r.maxInput)} B in / {fmt(r.maxOutput)} B out</p>
       <p>Request {r.transport?'transport':r.requestSchema?'JSON':'parameters'} · Response {r.transport?'transport':r.responseSchema?'JSON':'unverified'} · {r.policy.baseline.length} approved shapes</p>
       {r.samples.map((s,i)=><p key={i}><strong>{s.hits}× </strong><code>{s.input} → {s.output}</code></p>)}
       {r.editable?<form key={r.policy.revision} className="shield-actions" onSubmit={e=>{
        e.preventDefault();const mode=String(new FormData(e.currentTarget).get('mode'));
        const action=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')??'apply';
        if(action==='approve'&&!confirm('Replace the approved baseline with all displayed successful shapes?'))return;
        void submit({action,sampleCount:r.samples.length,key:r.key,mode,revision:r.policy.revision},'Policy updated for '+r.key);
       }}>
        <select aria-label={'Policy for '+r.key} name="mode" defaultValue={r.policy.mode}>{modes.map(m=><option key={m}>{m}</option>)}</select>
        <button disabled={busy||stale} value="apply">Apply mode</button>
        <button disabled={busy||stale||!r.samples.length} value="approve">Approve shapes</button>
        <button disabled={busy||stale||!r.rollback} value="rollback">Roll back</button>
       </form>:<p>Managed by the application</p>}</div>
      </details></div>)}
      <footer><button disabled={!offset} onClick={()=>setPage(offset/12-1)}>Previous</button>Page {offset/12+1} of {pages}<button disabled={offset/12+1>=pages} onClick={()=>setPage(offset/12+1)}>Next</button></footer>
     </article>
    </>}
   </>}
   <p className="os-source">Country estimates from <a href="https://db-ip.com" rel="noreferrer" target="_blank">IP Geolocation by DB-IP</a> · December 2026 · Private networks have no country.</p>
  </>}
 </section>;
}
function Events({items}:{items:Report['events']}){
 return items.length?<>{items.map((e,i)=>{
  const d=e.detail;
  const row=<><span>{new Date(e.time).toLocaleString()}</span><code>{e.key}</code><strong>{e.reason}</strong><b className={e.decision==='blocked'?'os-check':'os-neutral'}>{e.decision}</b></>;
  return d?<details className="os-trace" key={d.ID||i}><summary className="os-event">{row}<span>{d.IP} · {region(d.Country)}</span><span>HTTP {d.Status} · {d.Duration} ms</span><span>Request details ↓</span></summary>
   <div className="os-body"><dl>
    <dt>Request ID</dt><dd>{d.ID||'Unavailable'}</dd>
    <dt>Source</dt><dd>{d.IP} · {region(d.Country)} · Network peer {d.Peer||'Unknown'} · {d.Source||'Source unavailable'}</dd>{!!d.Chain?.length&&<><dt>Address chain</dt><dd>{d.Chain.join(' → ')}</dd></>}
    <dt>Request</dt><dd>{d.Method} {d.Path} · {d.QueryFields} query fields</dd>
    <dt>Client</dt><dd>{d.Agent||'Unspecified'}</dd>
    <dt>Content</dt><dd>{d.ContentType||'Unspecified'} · {d.Bytes<0?'Unknown size':fmt(d.Bytes)+' bytes'}</dd>
    <dt>Decision</dt><dd>{d.Mode} · {e.reason} · {d.Decision}</dd>
   </dl>
   {d.Rules?.map((rule,j)=><div className="os-hit" key={j}><strong>{rule.ID} · {rule.Title||rule.Group}</strong><span>Phase {rule.Phase} · {rule.Severity} · {rule.Target} · {rule.Group}</span></div>)}
   <strong>Request body · redacted</strong><pre>{d.Body}</pre></div>
  </details>:<div className="os-event" key={e.time+'-'+i}>{row}</div>
 })}</>:<p>No events to show. Rule matches and policy decisions appear here.</p>
}
