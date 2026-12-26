import type {Request,Response} from 'express';
import {connection,credential,owner,saveConnection} from './connections.ts';
import {randomUUID,timingSafeEqual,createHmac} from 'node:crypto';
import {z} from 'zod';
import {ServiceError,access,ancestors,requireAccess,rateLimit,secret,digest,fail,type User} from './security.ts';
import {vault} from './secret-storage.ts';
import type {Database,SQL} from './database.ts';
import {queueMail} from './mail.ts';
import {disabled,requireModule} from './engineering-settings.ts';
import {finishGitHub,oauthReady,startGitHub} from './github-oauth.ts';
import {assignments,assignProject,bind,gitScope,providers,registerServers,unassignProject} from './git-scopes.ts';
import {gitClient,github,GitError,type GitRead} from './git-client.ts';
import {compileModel,type SourceFile} from '../../shared/model.ts';
import {rulesSchema,within,delta,type Snapshot,type RepoReport,type ProjectChoice,type Rules} from '../../shared/code-index.ts';


type Row={id:string;space:string;server:string;project_id:number;project:string;revision:string;secret:string;rules:string;hook:string|null;latest:string|null;baseline:string|null;history:string;changed:number;checked:number;due:number;lease:number;failure:string|null};
type Route=(method:'get'|'post',url:string,handler:(ctx:{req:Request;sql:SQL;user?:User})=>Promise<{body?:unknown;afterCommit?:()=>Promise<void>}>)=>void;
const key=z.string().uuid();
const token=z.string().trim().min(8).max(512).regex(/^[!-~]+$/);
const ref=z.string().trim().min(1).max(255).regex(/^[^\s\\?#\x00-\x1f]+$/).refine(v=>v.split('/').every(p=>!!p&&p!=='.'&&p!=='..'));
const login={connection:key};
const action=z.discriminatedUnion('op',[
 z.object({op:z.literal('browse'),...login,search:z.string().max(768),page:z.number().int().min(1).max(500)}),
 z.object({op:z.literal('attach'),...login,projects:z.array(z.object({id:z.number().int().positive(),ref,area:z.enum(['backend','frontend','shared'])})).min(1).max(12)}),
 z.object({op:z.literal('configure'),id:key,rules:rulesSchema,previous:z.string()}),

 z.object({op:z.enum(['sync','remove','hook','disable-hook','ack']),id:key,sha:z.string().optional()})
]);
const friendly=(e:unknown)=>e instanceof GitError?e.message:'Git read failed. Check TLS, access, limits and project settings.';
function report(row:Row,detail=false){
 const history:RepoReport['history']=JSON.parse(row.history);
 const current:Snapshot|undefined=row.latest?JSON.parse(row.latest):undefined;
 return {id:row.id,project:JSON.parse(row.project) as ProjectChoice,ref:row.revision,rules:JSON.parse(row.rules) as Rules,
  status:Number(row.lease)>Date.now()?'syncing':row.failure?'failed':current?'ready':'not analyzed',
  last:Number(row.checked),sha:current?.sha,error:row.failure||undefined,changes:row.changed,hook:!!row.hook,
  ...(detail?{current,baseline:row.baseline?JSON.parse(row.baseline) as Snapshot:undefined,history}:{})};
}
async function open(sql:SQL,row:Row){
 const data=JSON.parse(vault(sql).open('git_indexes:'+row.id,row.secret));
 if(data.server!==row.server||data.project!==Number(row.project_id))throw Error();
 const [entry]=await sql.all<{scope:string}>("SELECT parent_id AS scope FROM resources WHERE id=? AND kind='space'",[row.space]);
 const link=await connection(sql,entry.scope,data.binding,'git');
 if(!link||JSON.parse(link.settings).server!==row.server)throw Error('Missing Git connection');
 return {value:credential(sql,link),scope:await gitScope(sql,entry.scope,JSON.parse(link.settings))};
}
const one=async(sql:SQL,id:string)=>(await sql.all<Row>('SELECT * FROM git_indexes WHERE id=?',[id]))[0];
function schedule(rules:Rules){return rules.interval?Date.now()+rules.interval*60000:0;}
export function gitIntegration(db:Database,origin:string,read?:GitRead){
 const jobs=new Map<string,Promise<void>>();
 const stop=new AbortController();
 async function run(id:string){
  if(disabled('repo')||stop.signal.aborted)return;
  const lease=Date.now()+240000;
  const work=await db.transaction(async sql=>{
   const row=await one(sql,id);
   if(!row||Number(row.lease)>Date.now())return;
   const [owner]=await sql.all<User>('SELECT u.id,u.verified,u.email,u.name FROM users u JOIN resources r ON r.owner_id=u.id WHERE r.id=?',[row.space]);
   if(!owner||!(await access(sql,owner,row.space)).role){
    await sql.run('UPDATE git_indexes SET due=?,lease=0 WHERE id=?',[Date.now()+3600000,id]);return;
   }
   try{
    const auth=await open(sql,row);
    await sql.run('UPDATE git_indexes SET lease=?,due=0 WHERE id=?',[lease,id]);
    return {row,...auth};
   }catch(error){
    if(!(error instanceof ServiceError)||error.status!==409)throw error;
    await sql.run('UPDATE git_indexes SET lease=0,due=?,failure=? WHERE id=?',[schedule(JSON.parse(row.rules)),error.message,id]);
    return;
   }
  });
  if(!work)return;
  const {row,value}=work,rules:Rules=JSON.parse(row.rules);
  let snapshot:Snapshot|undefined,error:string|undefined,project:ProjectChoice|undefined;
  try{
   const client=gitClient(row.server,value,read,AbortSignal.any([stop.signal,AbortSignal.timeout(180000)]),work.scope);
   project=await client.project(Number(row.project_id));
   const {scanProject}=await import('./git-indexer.ts');
   snapshot=await scanProject(client,project.id,row.revision,rules,row.latest?JSON.parse(row.latest):undefined);
  }catch(e){error=friendly(e);}
  await db.transaction(async sql=>{
   const current=await one(sql,id);
   if(!current||Number(current.lease)!==lease)return;
   if(snapshot){
    const [budget]=await sql.all<{used:string}>('SELECT COALESCE(SUM(length(latest)),0) AS used FROM git_indexes WHERE space=? AND id<>?',[row.space,id]);
    if(Number(budget.used)+JSON.stringify(snapshot).length>24000000){
     snapshot=undefined;error='Space index is full. Narrow the root directory or exclude generated sources.';
    }
   }
   const base:Snapshot|undefined=row.baseline?JSON.parse(row.baseline):undefined;
   const ignored=new Set(rules.ignored.map(i=>i.key));
   const changes=snapshot?delta(snapshot,base).filter(c=>!ignored.has(c.symbol.key)&&!snapshot!.files[c.symbol.path]?.warning&&!['baseline','unchanged'].includes(c.state)).length:row.changed;
   const now=Date.now(),history=[{at:now,sha:snapshot?.sha,error,changes},...JSON.parse(row.history)].slice(0,20);
   const saved=snapshot?JSON.stringify(snapshot):row.latest;
   await sql.run('UPDATE git_indexes SET lease=0,checked=?,due=?,failure=?,latest=?,baseline=?,history=?,changed=?,project=? WHERE id=?',
    [now,Number(current.due)||schedule(rules),error??null,saved,row.baseline??saved,JSON.stringify(history),changes,project?JSON.stringify(project):row.project,id]);
   if(snapshot&&!changes)await sql.run('DELETE FROM git_notices WHERE repo=?',[id]);
   if(snapshot&&changes&&snapshot.sha!==report(row).sha){
    const [user]=await sql.all<{id:string;email:string}>('SELECT users.id AS id,email FROM users JOIN resources ON users.id=resources.owner_id WHERE resources.id=?',[row.space]);
    if(user)await sql.run('INSERT INTO git_notices(id,repo,recipient,created) VALUES(?,?,?,?) ON CONFLICT(repo) DO UPDATE SET id=excluded.id,recipient=excluded.recipient,created=excluded.created,seen=0',[randomUUID(),id,user.id,now]);
    if(user)await queueMail(sql,user.email,{subject:'OmniDocs · Code changes to review',text:changes+' indexed declarations differ from the reviewed version. Open Code intelligence in your Space.\n'+origin+'/#/space/'+row.space+'/code-index/'+id});
   }
  });
 }
 function start(id:string){
  const prior=jobs.get(id);
  if(prior)return prior;
  const job=run(id).finally(()=>jobs.delete(id));jobs.set(id,job);return job;
 }
 let timer:ReturnType<typeof setInterval>|undefined;
 async function tick(){
  if(stop.signal.aborted||disabled('repo'))return;
  const now=Date.now();
  const due=await db.transaction(sql=>sql.all<{id:string}>('SELECT id FROM git_indexes WHERE (due>0 AND due<=? AND lease=0) OR (lease>0 AND lease<=?) ORDER BY due LIMIT 4',[now,now]),'read');
  for(const r of due)await start(r.id);
 }
 function register(route:Route,load:(sql:SQL,space:string)=>Promise<SourceFile[]>){
  const path='/api/spaces/:id/code-index';
  async function check(sql:SQL,user:User|undefined,id:string,write=false){
   requireModule('repo');
   const {role}=await requireAccess(sql,user,id,write?'owner':'viewer');
   if(!(await sql.all("SELECT 1 FROM resources WHERE id=? AND kind='space'",[id])).length)fail(404,'Space unavailable.');
   return role;
  }
  registerServers(route);
  async function repositories(sql:SQL,user:User|undefined,scope:string,input:Extract<z.infer<typeof action>,{op:'browse'|'attach'}>,space?:string){
    await owner(sql,user,scope,'project');
    const link=await connection(sql,scope,input.connection,'git');
    if(!link)fail(404,'Unknown project connection.');
    const {server,legacy}=JSON.parse(link.settings);
    if(legacy)fail(403,'Legacy access is restricted to the original repository.');
    const value=credential(sql,link),installation=await gitScope(sql,scope,JSON.parse(link.settings));
    const validate=async(tx:SQL)=>{
     if(space)await check(tx,user,space,true);
     await gitScope(tx,scope,JSON.parse(link.settings));
     await owner(tx,user,scope,'project');
     if((await connection(tx,scope,input.connection,'git'))?.secret!==link.secret)fail(409,'Connection changed. Reload first.');
    };
    const result:Record<string,unknown>={};
    return {body:result,afterCommit:async()=>{
     try{
      const client=gitClient(server,value,read,AbortSignal.timeout(45000),installation);
      if(input.op==='browse'){
       const page=await client.browse(input.search,input.page);
       await db.transaction(validate,'read');Object.assign(result,page);return;
      }
      const list:(typeof input.projects[number]&{project:ProjectChoice})[]=[];
      for(const p of input.projects){
       const project=await client.project(p.id);
       await client.head(p.id,p.ref);
       list.push({project,...p});
      }
      await db.transaction(async tx=>{
       await validate(tx);
       for(const {project,ref,area} of list){
        const assignment={connection:link.id,server,project,ref,area};
        if(space)await bind(tx,space,assignment);
        else await assignProject(tx,scope,assignment);
       }
      },space?{space}:'global');
     }catch(e){if(e instanceof ServiceError)throw e;fail(502,friendly(e));}
    }};
  }
  const projectPath='/api/projects/:id/git';
  route('get',projectPath,async({sql,req,user})=>{
   const scope=key.parse(req.params.id);
   await owner(sql,user,scope,'project');
   requireModule('repo');
   const links=await sql.all<{id:string;settings:string}>("SELECT id,settings FROM integration_connections WHERE scope=? AND kind='git' ORDER BY id",[scope]);
   const bindings=await sql.all<{id:string;space:string;connection_id:string;project:string;revision:string}>("SELECT g.id,g.space,b.connection_id,g.project,g.revision FROM git_indexes g JOIN git_bindings b ON b.repo=g.id JOIN resources r ON r.id=g.space WHERE r.parent_id=?",[scope]);
   const {list}=await providers(sql,scope),shared=await assignments(sql,scope);
   return {body:{githubOAuth:oauthReady(origin),servers:list.map(p=>p.server),providers:list,shared,connections:links.map(l=>({id:l.id,...JSON.parse(l.settings)})),
    bindings:bindings.map(b=>({...b,project:JSON.parse(b.project)})).filter(b=>!shared.some(a=>a.connection===b.connection_id&&a.project.id===b.project.id&&a.ref===b.revision))}};
  });
  route('post',projectPath,async({sql,req,user})=>{
   const scope=key.parse(req.params.id);
   await owner(sql,user,scope,'project');
   requireModule('repo');
   if(req.body?.op==='unassign'){
    await unassignProject(sql,scope,key.parse(req.body.id));
    return {};
   }
   if(req.body?.op==='browse'||req.body?.op==='attach'){
    const request=action.parse(req.body);
    if(request.op==='browse'||request.op==='attach')return repositories(sql,user,scope,request);
   }
   const context='git-oauth:'+scope+':'+user!.id;
   if(req.body?.op==='authorize'){
    await rateLimit(sql,'git-oauth:'+scope,30,60000);
    return {body:startGitHub(sql,origin,context,req.body.privateRepos===true)};
   }
   const exchange=req.body?.op==='oauth'?finishGitHub(sql,origin,context,req.body):undefined;
   const input=z.discriminatedUnion('op',[
    z.object({op:z.literal('create'),server:z.string().max(512),name:z.string().trim().min(1).max(100),token:exchange?z.undefined():token}),
    z.object({op:z.literal('rotate'),id:key,token}),
    z.object({op:z.literal('delete'),id:key})
   ]).parse(exchange?{op:'create',server:github,name:req.body.name}:req.body);
   const id=input.op==='create'?randomUUID():input.id;
   const old=await connection(sql,scope,id,'git');
   if(input.op!=='create'&&!old)fail(404,'Unknown connection.');
   const shared=(await assignments(sql,scope)).filter(a=>a.connection===id);
   if(input.op==='delete'){
    if(shared.length)fail(409,'Remove the assigned repositories first.');
    if((await sql.all('SELECT 1 FROM git_bindings WHERE connection_id=?',[id])).length)fail(409,'Remove the assigned repositories first.');
    await sql.run("DELETE FROM integration_connections WHERE scope=? AND id=?",[scope,id]);
    return {};
   }
   const provider=input.op==='create'?(await providers(sql,scope)).list.find(p=>p.server===input.server)?.provider:undefined;
   if(input.op==='create'&&!provider)fail(502,'Git server is not registered in this organization.');
   const settings=input.op==='create'?{server:input.server,name:input.name,provider}:JSON.parse(old!.settings);
   await rateLimit(sql,'git-connect:'+scope,30,60000);
   const bound=await sql.all<{project_id:number;revision:string}>('SELECT project_id,revision FROM git_indexes JOIN git_bindings ON repo=id WHERE connection_id=?',[id]);
   for(const a of shared)if(!bound.some(b=>Number(b.project_id)===a.project.id&&b.revision===a.ref))bound.push({project_id:a.project.id,revision:a.ref});
   const installation=await gitScope(sql,scope,settings);
   return {body:{id},afterCommit:async()=>{
    const accessToken=exchange?await exchange():input.token!;
    try{
     const client=gitClient(settings.server,accessToken,read,AbortSignal.timeout(45000),installation);
     if(!bound.length)await client.browse('',1);
     for(const row of bound)await client.head(Number(row.project_id),row.revision);
    }catch(error){fail(502,friendly(error));}
    await db.transaction(async tx=>{
     await owner(tx,user,scope,'project');
     if((await connection(tx,scope,id,'git'))?.secret!==old?.secret)fail(409,'Connection changed. Reload first.');
     await gitScope(tx,scope,settings);
     await saveConnection(tx,scope,id,'git',settings,accessToken);
    });
   }};
  });
  route('get',path,async({sql,req,user})=>{
   const space=key.parse(req.params.id),role=await check(sql,user,space);
   const state=await sql.all('SELECT id,checked,lease,changed,rules,hook FROM git_indexes WHERE space=? ORDER BY id',[space]);
   const version=digest(JSON.stringify([role,state]));
   if(req.query.version===version)return {body:{version}};
   const rows=await sql.all<Row>('SELECT * FROM git_indexes WHERE space=? ORDER BY id',[space]);
   return {body:{version,owner:role==='owner',repos:rows.map(r=>report(r,true))}};
  });
  // The caller names a file, never a provider URL or arbitrary Git object.
  route('post',path+'/preview',async({sql,req,user})=>{
   const space=key.parse(req.params.id);
   await check(sql,user,space);
   const file=z.string().min(1).max(1024);
   const revision={id:key,sha:z.string().regex(/^[a-f0-9]{40,64}$/i)};
   const input=z.union([z.object({...revision,path:file}).strict(),
    z.object({...revision,paths:z.array(file).min(1).max(20).refine(a=>new Set(a).size===a.length)}).strict()]).parse(req.body);
   const paths='paths' in input?input.paths:[input.path];
   async function resolve(tx:SQL){
    const row=await one(tx,input.id);
    if(!row||row.space!==space)fail(404,'Repository unavailable.');
    for(const json of [row.latest,row.baseline]){
     if(!json)continue;
     const snapshot:Snapshot=JSON.parse(json);
     if(input.sha!==snapshot.sha)continue;
     const visible=new Set(snapshot.pathsOnly);
     if(paths.some(p=>!Object.hasOwn(snapshot.files,p)&&!visible.has(p)))continue;
     const hashes=paths.map(p=>Object.hasOwn(snapshot.files,p)?snapshot.files[p].sha:undefined);
     return {row,hashes,auth:await open(tx,row)};
    }
    fail(404,'File unavailable at this revision. Refresh analysis.');
   }
   await rateLimit(sql,'git-preview:'+user!.id,90,60000);
   if('paths' in input)await rateLimit(sql,'git-batch:'+user!.id,5,60000);
   const {row,hashes,auth}=await resolve(sql);
   const result:{image?:string;text?:string;files?:{path:string;text:string}[]}={};
   return {body:result,afterCommit:async()=>{
    try{
     const client=gitClient(row.server,auth.value,read,AbortSignal.timeout(30000),auth.scope);
     const id=Number(row.project_id);
     // Older snapshots only retained names for non-source files. Resolve at the pinned commit.
     const tree=hashes.some(h=>!h)?await client.tree(id,input.sha,JSON.parse(row.rules).root):[];
     let total=0;
     for(const [index,path] of paths.entries()){
      const blob=hashes[index]??tree.find(f=>f.path===path&&!f.link)?.id;
      if(!blob)fail(422,'Links and submodules cannot be previewed.');
      const bytes=await client.bytes(id,blob);
      total+=bytes.length;
      if('paths' in input){
       if(total>1000000)fail(413,'Select up to 1 MB of source files.');
       try{
        if(bytes.includes(0))throw Error();
        (result.files??=[]).push({path,text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)});
       }catch{fail(422,'Select UTF-8 text files only.');}
       continue;
      }
      if(bytes.length>2000000)fail(413,'Preview is limited to 2 MB.');
      const sig=bytes.subarray(0,12).toString('hex');
      const image=sig.startsWith('89504e470d0a1a0a')?'png':sig.startsWith('ffd8ff')?'jpeg':sig.startsWith('47494638')?'gif':/^52494646.{8}57454250/.test(sig)?'webp':'';
      if(image)result.image='data:image/'+image+';base64,'+bytes.toString('base64');
      else{
       try{
        if(bytes.includes(0))throw Error();
        result.text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
       }catch{fail(422,'No preview available for this binary or non-UTF-8 file.');}
      }
     }
     await db.transaction(async tx=>{
      await check(tx,user,space);
      const current=await resolve(tx);
      if(current.auth.value!==auth.value||current.row.secret!==row.secret)fail(409,'Connection changed. Retry the preview.');
     },'read');
    }catch(error){if(error instanceof ServiceError)throw error;fail(502,friendly(error));}
   }};
  });
  route('post',path,async({sql,req,user})=>{
   const space=key.parse(req.params.id);
   await check(sql,user,space,true);
   const input=action.parse(req.body);

   if(input.op==='browse'||input.op==='attach'){
    const chain=await ancestors(sql,space);
    const scope=chain[1].id;
    return repositories(sql,user,scope,input,space);
   }
   const row=await one(sql,input.id);
   if(!row||row.space!==space)fail(404,'Repository unavailable.');
   const id=row.id;
   if(Number(row.lease)>Date.now()&&input.op!=='remove')fail(409,'Sync in progress.');
   if(input.op==='sync')return {afterCommit:async()=>{
    const job=start(id);
    // Keep slow scans alive after the HTTP response. Leases recover interrupted scans.
    await Promise.race([job,new Promise<void>(resolve=>{const timer=setTimeout(resolve,4000);timer.unref();})]);
   }};
   if(input.op==='remove'){
    const chain=await ancestors(sql,space);
    await owner(sql,user,chain[1].id,'project');
    const [bound]=await sql.all<{connection_id:string}>('SELECT connection_id FROM git_bindings WHERE repo=?',[id]);
    if((await assignments(sql,chain[1].id)).some(a=>a.connection===bound?.connection_id&&a.project.id===Number(row.project_id)&&a.ref===row.revision))fail(409,'Manage shared repositories in Project integrations.');
    await sql.run('DELETE FROM git_indexes WHERE id=?',[id]);
    const old=bound&&await connection(sql,chain[1].id,bound.connection_id,'git');
    if(old&&JSON.parse(old.settings).legacy)await sql.run('DELETE FROM integration_connections WHERE id=?',[old.id]);
   }
   if(input.op==='hook'||input.op==='disable-hook'){
    const value=input.op==='hook'?secret():undefined;
    await sql.run('UPDATE git_indexes SET hook=? WHERE id=?',[value?((row.server===github||JSON.parse(row.project).provider==='github')?vault(sql).seal('github-hook:'+id,value):digest(value)):null,id]);
    return {body:{value}};
   }
   if(input.op==='ack'){
    if(row.failure||!row.latest||Object.values(report(row,true).current?.files??{}).some(f=>f.warning)||report(row).sha!==input.sha)fail(409,'Reload the latest analysis before review.');
    await sql.run('UPDATE git_indexes SET baseline=latest,changed=0 WHERE id=?',[id]);
   }
   if(input.op==='ack')await sql.run('DELETE FROM git_notices WHERE repo=?',[id]);
   if(input.op==='configure'){
    const old:Rules=JSON.parse(row.rules),rules=input.rules;
    if(input.previous!==row.rules)fail(409,'Settings changed. Reload first.');
    const model=compileModel(await load(sql,space));
    for(const s of rules.scopes)if(!within(s.path,rules.root)||!model.entities.some(e=>e.id===s.entity&&['system','container','component'].includes(e.kind)))fail(422,'Choose a valid C1–C3 element and directory inside the analysis root.');
    for(const item of rules.ignored)item.by=old.ignored.find(x=>x.key===item.key&&x.reason===item.reason)?.by||user!.email;
    const filters=({scopes,ignored,interval,area,...rest}:Rules)=>JSON.stringify(rest);
    const reset=filters(old)!==filters(rules);
    if(reset)await sql.run('DELETE FROM git_notices WHERE repo=?',[id]);
    await sql.run('UPDATE git_indexes SET rules=?,due=?'+(reset?',latest=NULL,baseline=NULL,changed=0,checked=0,failure=NULL':'')+' WHERE id=?',[JSON.stringify(rules),schedule(rules),id]);
   }
   return {};
  });
  timer=setInterval(()=>void tick().catch(()=>console.warn('Code sync failed')),60000);timer.unref();
 }
 async function hook(req:Request,res:Response){
  try{
   const id=key.parse(req.params.key);
   const ok=await db.transaction(async sql=>{
    const row=await one(sql,id);
    if(disabled('repo')||!row?.hook)return false;
    if((row.server===github||JSON.parse(row.project).provider==='github')){
     if(!Buffer.isBuffer(req.body)||req.get('X-GitHub-Event')!=='push')return false;
     const expected='sha256='+createHmac('sha256',vault(sql).open('github-hook:'+id,row.hook)).update(req.body).digest('hex');
     const sent=Buffer.from(req.get('X-Hub-Signature-256')??'');
     if(sent.length!==expected.length||!timingSafeEqual(sent,Buffer.from(expected)))return false;
     const event=JSON.parse(req.body.toString());
     if(event.repository?.id!==Number(row.project_id)||event.ref!=='refs/heads/'+row.revision)return false;
    }else{
    if(!timingSafeEqual(Buffer.from(row.hook),Buffer.from(digest(req.get('X-Gitlab-Token')??''))))return false;
    if(req.body?.object_kind!=='push'||req.body.project?.id!==Number(row.project_id)||req.body.ref!=='refs/heads/'+row.revision)return false;
    }
    await sql.run('UPDATE git_indexes SET due=? WHERE id=?',[Date.now(),id]);return true;
   });
   res.sendStatus(ok?202:404);
  }catch{res.sendStatus(404);}
 }
 return {register,hook,tick,async close(){clearInterval(timer);stop.abort();await Promise.allSettled(jobs.values());}};
}
