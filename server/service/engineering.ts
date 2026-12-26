import {recoverSources} from './legacy-table-source.ts';
import {reconcile,verifyRevision} from './table-review.ts';
import type {Tracking} from '../../shared/database/drift.ts';
import {importTables} from './table-import.ts';
import {archiveRecord,trim} from './retention.ts';
import {recordEvent} from './activity.ts';
import {readMachine} from '../../shared/machine.ts';
import {disabledModules,requireModule} from './engineering-settings.ts';
import {directory,reviewNotice,requireReviewer,validateLearners} from './engineering-workflows.ts';
import {operationKey,operationContent,operationSource,sourceKey,uniqueOperations} from '../../shared/source-identity.ts';
import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {compileModel,type SourceFile} from '../../shared/model.ts';
import {knowledge} from '../../shared/knowledge.ts';
import {canWrite,modelUrl,pageUrl,type PageItem,type PageRole} from '../../shared/pages.ts';
import {apiOperations} from '../../shared/reference.ts';
import {latestRelease,bindTable,dictionary,remapSequence,assignees,attachEntries,entryUrl,recordInput,type Entry} from '../../shared/engineering.ts';
import type {SQL} from './database.ts';
import {fail,type User} from './security.ts';
import {jiraSettings} from './jira.ts';

type Scope={space:string;pages:Map<string,PageItem>;user:User;role:PageRole};
export async function engineering(sql:SQL,{space,pages,user,role}:Scope,files:SourceFile[],body?:unknown,release?:string,searchModel?:{model:ReturnType<typeof compileModel>;operations:Map<string,ReturnType<typeof apiOperations>>},restoring=false){
 requireModule('*');
 const off=disabledModules();
 const jira=await jiraSettings(sql,space);
 const model=searchModel?.model??compileModel(files);
 const graph=knowledge(space,model,[...pages.values()],jira.enabled?jira.site:undefined);
 const sources=new Map<string,PageItem>();
 for(const p of pages.values())if(!p.archived)sources.set(pageUrl(space,p.id),p);
 const contracts=new Map<string,unknown>();
 const requested=new Set<string>();
 if(body&&typeof body==='object'&&'kind' in body&&body.kind==='release'&&'links' in body&&Array.isArray(body.links))
  for(const link of body.links)if(typeof link==='string')requested.add(sourceKey(link));
 const operations=searchModel?.operations??new Map<string,ReturnType<typeof apiOperations>>();
 if(!searchModel){
  const ids=[...pages.values()].filter(p=>!p.archived).map(p=>p.id);
  for(let i=0;i<ids.length;i+=40){
   const batch=ids.slice(i,i+40);
   const docs=await sql.all<{id:string;content:string}>(`SELECT p.id,v.content FROM wiki_pages p JOIN wiki_versions v ON p.id=v.page AND p.version=v.version WHERE p.id IN (${batch.map(()=>'?').join(',')})`,batch);
   for(const row of docs){
    const doc=JSON.parse(row.content);
    const url=pageUrl(space,row.id);
    if(requested.has(url))contracts.set(url,doc);
    if(doc.content?.[1]?.attrs?.category!=='API reference')continue;
    const ops=apiOperations(doc,space);
    operations.set(row.id,ops);
    if(requested.size)for(const op of uniqueOperations(ops)){
     const key=operationKey(space,row.id,op.heading);
     if(requested.has(key))contracts.set(key,operationContent(doc,op,ops));
    }
   }
  }
 }
 for(const [id,ops] of operations){
  const page=sources.get(pageUrl(space,id));
  if(!page)continue;
  for(const op of uniqueOperations(ops)){
   const url=operationKey(space,id,op.heading);
   const item={url,name:op.heading,kind:'operation',detail:page.title};
   graph.items.push(item);graph.index.set(url,item);
   graph.edges.push({from:pageUrl(space,id),to:url,kind:'contains',label:'Operation'});
   for(const to of op.refs)if(graph.index.has(to))graph.edges.push({from:url,to,kind:'reference',label:'Implementation'});
   sources.set(url,page);
  }
 }
 const rows=await sql.all<{payload:string}>('SELECT payload FROM engineering_records WHERE space=? ORDER BY id',[space]);
 const org=await directory(sql,space,user);
 const snapshots=new Map<string,Record<string,string>>();
 const all:Entry[]=rows.map(r=>{
  const {snapshot,...entry}=JSON.parse(r.payload);
  const keys=entry.links.map(sourceKey);
  // Never merge distinct legacy rows sharing the same method and path.
  if(new Set(keys).size===keys.length)entry.links=keys;
  if(snapshot&&entry.id===release){
   const values=Object.entries(snapshot);
   const canonical=new Set(values.map(([key])=>sourceKey(key))).size===values.length;
   snapshots.set(entry.id,Object.fromEntries(values.map(([k,v])=>[canonical?sourceKey(k):k,String(v)])));
  }
  return entry;
 });
 for(const entry of all)if(entry.kind==='team'&&entry.fields['Directory ID']){
  const team=org?.teams.find(t=>t.id===entry.fields['Directory ID']);
  if(team){entry.name=team.name;entry.fields={...team.fields,'Directory ID':team.id};}
 }
 const {entries,allowed,missing,byURL}=visibleEntries(space,all,sources,new Set(graph.index.keys()));
 if(!searchModel&&!release&&!off.has('repo')&&!off.has('table'))await recoverSources(sql,space,entries);
 for(const e of entries)if(e.kind==='review'){
  const due=e.fields['Next review'];
  e.outdated=e.fields.Status!=='Deprecated'&&(!!e.missing?.length||e.versions[0]!==String(sources.get(e.links[0])?.version)||!!due&&due<new Date().toISOString().slice(0,10));
 }
 attachEntries(graph,space,entries);
 const editable=canWrite(role);
 // Count even hidden paths so access changes cannot reassign old progress.
 const pathFor=new Map<string,string|null>();
 for(const e of all)if(e.kind==='path')for(const link of e.links){
  const key=sourceKey(link);
  pathFor.set(key,pathFor.has(key)?null:e.id);
 }
 const scoped=(action:string,target:string)=>action==='done'&&pathFor.get(target)?'done:'+pathFor.get(target):action;
 let savedId:string|undefined;
 if(body!==undefined){
  if(body&&typeof body==='object'&&'action' in body){
   const {target:raw,action:requestedAction,enabled}=z.object({target:z.string(),action:z.string().regex(/^(?:favorite|done(?::[a-f0-9-]{36})?)$/),enabled:z.boolean()}).parse(body);
   const action=scoped(requestedAction,sourceKey(raw));
   if(action==='done'&&pathFor.has(sourceKey(raw)))fail(409,'Choose an onboarding path for this step.');
   requireModule(action==='favorite'?'workspace':'path');
   const target=sourceKey(raw);
   if(enabled&&missing.has(target))fail(409,'Repair the source first.');
   if(action.startsWith('done:')&&!entries.some(e=>e.kind==='path'&&e.id===action.slice(5)&&e.links.includes(target)))fail(404,'Step unavailable.');
   if(!allowed.has(target))fail(404,'Source unavailable.');
   const aliases=await sql.all<{target:string;action:string}>("SELECT target,action FROM engineering_personal WHERE space=? AND member=? AND action IN (?,'done')",[space,user.id,action]);
   for(const a of aliases)if((a.target!==target||a.action!==action)&&sourceKey(a.target)===target&&scoped(a.action,target)===action)
    await sql.run('DELETE FROM engineering_personal WHERE space=? AND member=? AND target=? AND action=?',[space,user.id,a.target,a.action]);
   await sql.run(enabled?'INSERT INTO engineering_personal(space,member,target,action) VALUES(?,?,?,?) ON CONFLICT DO NOTHING':
    'DELETE FROM engineering_personal WHERE space=? AND member=? AND target=? AND action=?',[space,user.id,target,action]);
  }else{
   if(!editable)fail(403,'Editing is restricted.');
   if(body&&typeof body==='object'&&'importTables' in body){
    requireModule('table');
    await importTables(body.importTables,entries,saveRecord);
   }else if(body&&typeof body==='object'&&'reviewTable' in body){
    requireModule('table');
    const {input,tracking}=reconcile(body.reviewTable,entries,space);
    await saveRecord(input,tracking);
   }else await saveRecord(body);
  }
 }
 async function saveRecord(payload:unknown,tracking?:Tracking){
   if(tracking?.review.source.id){
    requireModule('repo');
    await verifyRevision(sql,space,tracking.review.source);
   }
   const input=recordInput.parse(payload);
   requireModule(input.kind);
   input.links=input.links.map(sourceKey);
   if(new Set(input.links).size!==input.links.length)fail(409,'Duplicate source. Select distinct operations.');
   const old=entries.find(e=>e.id===input.id);
   if(input.id&&!old)fail(404,'Record unavailable.');
   if((old?.revision??0)!==input.revision||old&&old.kind!==input.kind)fail(409,'Record changed. Reload before editing.');
   const repairs=new Map<string,string>();
   for(const {from,to} of input.repairs??[]){
    if(!old?.missing?.includes(from)||!input.links.includes(to)||old.links.includes(to)||input.links.includes(from)||repairs.has(from)||[...repairs.values()].includes(to))fail(409,'Invalid replacement. Reload the current sources.');
    repairs.set(from,to);
   }
   delete input.repairs;
   if(!restoring&&old?.kind==='sequence'&&old.links.some((url,i)=>url!==input.links[i])){
    const expected=remapSequence(old.fields.Messages,old.links.map(l=>repairs.get(l)??l),input.links);
    if(!expected||expected!==remapSequence(input.fields.Messages,input.links,input.links))
     fail(409,'Edit and save the affected messages before removing or moving participants.');
   }
   if(old?.kind==='release')fail(409,'Create a new release to change the bundle.');
   const id=input.id??randomUUID(),url=entryUrl(space,id);
   savedId=id;
   const blocked=new Set([url]);
   for(const e of entries)if(e.links.some(l=>blocked.has(l)))blocked.add(entryUrl(space,e.id));
   for(const link of old?.links??[])if(sources.has(link)&&!canWrite(sources.get(link)!.role))fail(403,'Page editing is restricted.');
   for(const link of input.links){
    if(!allowed.has(link)||missing.has(link)||blocked.has(link))fail(400,'Unavailable or circular link.');
    if(sources.has(link)&&!canWrite(sources.get(link)!.role))fail(403,'Page editing is restricted.');
   }
   if(input.wire){
    const w=input.wire;
    const record=w.machine===undefined?undefined:byURL.get(input.links[w.machine]);
    const machine=record?.kind==='machine'?readMachine(record.fields.Definition):undefined;
    if(w.machine!==undefined&&!machine)fail(400,'Choose an available state machine.');
    for(const box of w.boxes){
     if([...box.states??[],...box.enabled??[]].some(id=>!machine?.states.some(s=>s.id===id)))
      fail(400,'Review state rules on '+box.text);
     if(box.events?.some(a=>a.do==='Transition'&&!machine?.transitions.some(t=>t.id===a.target)))
      fail(400,'Review the transition on '+box.text);
    }
   }
   const guards=new Set<string>();
   if(input.kind==='path'||input.kind==='release'){
    const reachable=new Set(input.links);
    for(const url of reachable){
     const page=sources.get(url);
     if(page)guards.add(pageUrl(space,page.id));
     const record=byURL.get(url);
     record?.links.forEach(l=>reachable.add(l));
     record?.pageGuards?.forEach(p=>guards.add(p));
    }
   }
   if(input.kind==='path')await validateLearners(sql,space,assignees(input),new Set([...guards].map(url=>sources.get(url)!.id)));
   if(input.kind==='path'){
    // Pin unambiguous old completions before changing path membership.
    // Preserve ambiguous marks separately rather than guessing their owner.
    const changed=new Set([...input.links,...old?.links??[]].filter(l=>input.links.includes(l)!==!!old?.links.includes(l)));
    if(changed.size){
     const legacy=await sql.all<{member:string;target:string}>("SELECT member,target FROM engineering_personal WHERE space=? AND action='done'",[space]);
     for(const row of legacy){
      const target=sourceKey(row.target);
      if(!changed.has(target))continue;
      const path=pathFor.get(target);
      await sql.run('INSERT INTO engineering_personal(space,member,target,action) VALUES(?,?,?,?) ON CONFLICT DO NOTHING',[space,row.member,row.target,path?'done:'+path:'legacy']);
      await sql.run("DELETE FROM engineering_personal WHERE space=? AND member=? AND target=? AND action='done'",[space,row.member,row.target]);
     }
    }
   }
   if(input.kind==='team'&&input.fields['Directory ID']){
    const team=org?.teams.find(t=>t.id===input.fields['Directory ID']);
    if(!team)fail(403,'Organization team unavailable.');
    input.name=team.name;input.fields={'Directory ID':team.id};
   }
   if(input.kind==='review'){
    const page=sources.get(input.links[0]);
    if(!page)fail(400,'Choose a page or API operation.');
    if(old&&old.links[0]!==input.links[0]&&!(old.missing?.length&&input.fields.Status==='Draft'))fail(409,'Start a separate review for a different source.');
    if(entries.some(e=>e.kind==='review'&&e.id!==input.id&&e.links[0]===input.links[0]))fail(409,'Update the existing review for this source.');
    if(input.fields.Status==='In review'&&input.fields.Reviewer.toLowerCase()===user.email.toLowerCase())
     fail(422,'Assign another editor to independently review your submission.');
    if(input.fields.Status==='In review')await requireReviewer(sql,space,page.id,input.fields.Reviewer);
    if(input.fields.Status==='Changes requested'&&!input.fields.Notes)fail(422,'Explain the requested changes.');
    if(['Approved','Changes requested'].includes(input.fields.Status)&&(!old||old.author.toLowerCase()===user.email.toLowerCase()||old.fields.Status!=='In review'||old.fields.Reviewer?.toLowerCase()!==user.email.toLowerCase()||old.links[0]!==input.links[0]||old.versions[0]!==String(page.version)||old.fields.Reviewer!==input.fields.Reviewer))
     fail(403,'Only the assigned reviewer can decide on the submitted version.');
   }
   const [head]=await sql.all<{version:number}>('SELECT version FROM space_versions WHERE space_id=? ORDER BY version DESC LIMIT 1',[space]);
   const versions=input.links.map(link=>String(sources.get(link)?.version??byURL.get(link)?.revision??head?.version??0));
   const entry:Entry={...input,id,versions,author:user.email,updated:Date.now(),revision:input.revision+1};
   if(old?.sync)entry.sync=old.sync;
   if(input.kind==='table'){
    if(tracking||old?.tracking)entry.tracking=tracking??old?.tracking;
    const targets=input.links.flatMap(link=>{
     const t=byURL.get(link);
     return t?.kind==='table'?[t]:[];
    });
    entry.tableMeta=bindTable(input,old,targets,randomUUID);
    for(const r of dictionary(entry,targets).relations){
     if(!r.target&&entry.tableMeta.refs.some(b=>b.line===r.line))
      fail(409,'A bound column is unavailable. Remove or reconnect its foreign key.');
    }
   }
   if(input.kind==='environment'||input.kind==='repo'){
    const version=input.fields.Deployment||input.fields.Revision||'Unknown';
    const status=input.kind==='environment'?input.fields.Health:input.fields['File path'];
    entry.activity=[...(old?.activity??[]),{at:entry.updated,by:user.email,status:status||'',version}].slice(-100);
   }
   let releaseContent:string|undefined;
   if(input.kind==='release'){
    if(all.some(e=>e.kind==='release'&&e.name.trim()===input.name&&e.fields.Version.trim()===input.fields.Version))
     fail(409,'Choose a distinct release name and version for this space.');
    entry.names=input.links.map(l=>graph.index.get(l)!.name);
    const snapshot:Record<string,string>={};
    entry.pageGuards=[...guards];
    const content=new Map<string,unknown>();
    // Structurizr raw contains the entire workspace and a global checksum.
    // The parsed item already includes its own body, properties and bindings.
    for(const {raw:_,...entity} of model.entities)content.set(modelUrl(space,'entity',entity.id),entity);
    for(const {raw:_,...view} of model.views)content.set(modelUrl(space,'view',view.id),view);
    for(const rel of model.relations)content.set(modelUrl(space,'relation',rel.id),rel);
    let bytes=0;
    for(const l of input.links){
     const record=byURL.get(l);
     const data=contracts.get(l)??(record?{name:record.name,fields:record.fields['Directory ID']?{}:record.fields,links:record.links,tableMeta:record.tableMeta,wire:record.wire}:content.get(l)??graph.index.get(l));
     snapshot[l]=JSON.stringify(data,null,2);
     bytes+=Buffer.byteLength(snapshot[l]);
     if(bytes>8*1024*1024)fail(413,'Split this release into smaller bundles.');
    }
    entry.hashes=input.links.map(l=>createHash('sha256').update(snapshot[l]).digest('hex'));
    releaseContent=JSON.stringify(snapshot);
   }
   if(input.kind==='review'){
    await sql.run("DELETE FROM wiki_notices WHERE thread=? AND kind IN ('review','due')",[id]);
    if(old&&['Approved','Changes requested'].includes(input.fields.Status))await reviewNotice(sql,space,entry,input.fields.Status==='Approved'?'approved':'changes',user.name,old.author);
    if(input.fields.Status==='In review')await reviewNotice(sql,space,entry,'review',user.name);
   }
   if(input.kind==='review')entry.activity=[...(old?.activity??[]),{at:entry.updated,by:user.email,status:input.fields.Status,version:versions[0]}];
   if(old&&!entry.wire)await archiveRecord(sql,space,id,old.revision);
   if(old)await sql.run('UPDATE engineering_records SET payload=?,revision=? WHERE space=? AND id=? AND revision=?',[JSON.stringify(entry),entry.revision,space,id,old.revision]);
   else await sql.run('INSERT INTO engineering_records(space,id,revision,payload) VALUES(?,?,?,?)',[space,id,1,JSON.stringify(entry)]);
   await recordEvent(sql,user.id,'catalog.'+input.kind+(restoring?'.restore':old?'.update':'.create'),space,entry.updated,{target:id,revision:entry.revision,title:entry.name});
   if(entry.wire)await sql.run('INSERT INTO engineering_wire_versions(space,id,revision,payload) VALUES(?,?,?,?)',[space,id,entry.revision,JSON.stringify(entry)]);
   if(old)await trim(sql,space,'catalog',id);
   if(releaseContent)await sql.run('INSERT INTO engineering_snapshots(space,id,content) VALUES(?,?,?)',[space,id,releaseContent]);
   if(input.kind==='table'&&!old){
    allowed.add(url);
    byURL.set(url,entry);
   }
   return url;
 }
 // Legacy releases carry inline snapshots. New releases load content only
 // after resolving the requester's complete authorization chain.
 if(release&&entries.some(e=>e.id===release&&e.kind==='release')&&!snapshots.has(release)){
  const [stored]=await sql.all<{content:string}>('SELECT content FROM engineering_snapshots WHERE space=? AND id=?',[space,release]);
  if(stored)snapshots.set(release,JSON.parse(stored.content));
 }
 const personal=searchModel||release?[]:await sql.all<{target:string;action:string}>('SELECT target,action FROM engineering_personal WHERE space=? AND member=?',[space,user.id]);
 for(const p of personal){p.target=sourceKey(p.target);p.action=scoped(p.action,p.target);}
 if(!searchModel&&!release)for(const row of await sql.all<{page:string;action:string}>("SELECT page,'watch' AS action FROM wiki_watch WHERE member=? UNION SELECT page,'mention' AS action FROM wiki_notices WHERE recipient=? AND kind='mention'",[user.id,user.id]))
  personal.push({target:pageUrl(space,row.page),action:row.action});
 const progress:Record<string,{email:string;done:number}[]>={};
 if(!searchModel&&role==='owner'&&body===undefined&&!release){
  const paths=entries.filter(e=>e.kind==='path'&&assignees(e).length);
  if(paths.length){
   const steps=await sql.all<{email:string;target:string;action:string}>("SELECT u.email,p.target,p.action FROM engineering_personal p JOIN users u ON u.id=p.member WHERE p.space=? AND p.action LIKE 'done%'",[space]);
   const completed=new Map<string,Set<string>>();
   for(const step of steps){
    const target=sourceKey(step.target),action=scoped(step.action,target);
    const key=action+'/'+step.email;
    if(!completed.has(key))completed.set(key,new Set());
    completed.get(key)!.add(target);
   }
   for(const path of paths)progress[path.id]=assignees(path).map(email=>{
    const done=completed.get('done:'+path.id+'/'+email);
    return {email,done:done?path.links.filter(link=>done.has(link)).length:0};
   });
  }
 }
 return {graph,savedId,snapshot:release&&entries.some(e=>e.id===release&&e.kind==='release')?snapshots.get(release):undefined,board:{disabled:[...off],entries,progress,directory:org,editable,email:user.email,personal:personal.filter(p=>allowed.has(p.target)&&(!p.action.startsWith('done:')||entries.some(e=>e.kind==='path'&&e.id===p.action.slice(5)&&e.links.includes(p.target)))).map(p=>({...p,name:graph.index.get(p.target)?.name}))}};
}

function visibleEntries(space:string,all:Entry[],sources:Map<string,PageItem>,allowed:Set<string>){
 // Recompute visibility through the entire chain on every request, including after revocation.
 const entries:Entry[]=[];
 const missing=new Set<string>();
 // A deleted model element or operation can be repaired. A denied page
 // must hide every downstream record, even when a frozen copy exists.
 for(const e of all)for(const link of e.links){
  if(allowed.has(link))continue;
  const page=operationSource(link)?.page;
  const prefix='#/space/'+space+'/';
  if(page&&sources.has(page)||link.startsWith(prefix)&&/^(entity|relation|view)\//.test(link.slice(prefix.length))){
   missing.add(link);
   allowed.add(link);
   if(page)sources.set(link,sources.get(page)!);
  }
 }
 // Resolve the dependency DAG once. Missing permissions and cyclic groups
 // stay inaccessible. Parents are emitted before their dependents.
 const waiting=new Map<string,Entry[]>(),pending=new Map<Entry,number>();
 const ready:Entry[]=[],byURL=new Map<string,Entry>();
 for(const e of all){
  if(e.pageGuards?.some(page=>!sources.has(page)))continue;
  const dependencies=e.links.filter(link=>!allowed.has(link));
  if(!dependencies.length)ready.push(e);
  pending.set(e,dependencies.length);
  for(const key of dependencies){
   if(!waiting.has(key))waiting.set(key,[]);
   waiting.get(key)!.push(e);
  }
 }
 for(const entry of ready){
  const url=entryUrl(space,entry.id);
  entry.missing=entry.links.filter(link=>missing.has(link));
  if(entry.missing.length&&entry.kind!=='release')missing.add(url);
  entries.push(entry);allowed.add(url);byURL.set(url,entry);
  for(const child of waiting.get(url)??[]){
   const left=pending.get(child)!-1;
   pending.set(child,left);
   if(!left)ready.push(child);
  }
 }
 return {entries,allowed,missing,byURL};
}

// Reuse the board's access checks without fetching snapshots or parsing the workspace.
export async function visibleRelease(sql:SQL,{space,pages}:Scope){
 const rows=await sql.all<{payload:string}>('SELECT payload FROM engineering_records WHERE space=? ORDER BY id',[space]);
 const all=rows.map(({payload})=>JSON.parse(payload) as Entry);
 if(!all.some(e=>e.kind==='release'))return null;
 const sources=new Map<string,PageItem>();
 for(const page of pages.values())if(!page.archived)sources.set(pageUrl(space,page.id),page);
 for(const entry of all){
  const keys=entry.links.map(sourceKey);
  if(new Set(keys).size===keys.length)entry.links=keys;
 }
 const {entries}=visibleEntries(space,all,sources,new Set(sources.keys()));
 return latestRelease(entries);
}
