import type {Request,Response} from 'express';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {ServiceError,access,requireAccess,secret,digest,fail,type User} from './security.ts';
import {vault} from './secret-storage.ts';
import type {Database,SQL} from './database.ts';
import {queueMail} from './mail.ts';
import {disabled,requireModule} from './engineering-settings.ts';
import {gitClient,servers,GitError,type GitRead} from './git-client.ts';
import {compileModel,type SourceFile} from '../../shared/model.ts';
import {rulesSchema,within,delta,type Snapshot,type RepoReport,type ProjectChoice,type Rules} from '../../shared/code-index.ts';


type Row={id:string;space:string;server:string;project_id:number;project:string;revision:string;secret:string;rules:string;hook:string|null;latest:string|null;baseline:string|null;history:string;changed:number;checked:number;due:number;lease:number;failure:string|null};
type Route=(method:'get'|'post',url:string,handler:(ctx:{req:Request;sql:SQL;user?:User})=>Promise<{body?:unknown;afterCommit?:()=>Promise<void>}>)=>void;
const key=z.string().uuid();
const token=z.string().trim().min(8).max(512).regex(/^[!-~]+$/);
const ref=z.string().trim().min(1).max(255).regex(/^[^\s\\?#\x00-\x1f]+$/).refine(v=>v.split('/').every(p=>!!p&&p!=='.'&&p!=='..'));
const login={server:z.string().max(512),token};
const action=z.discriminatedUnion('op',[
 z.object({op:z.literal('browse'),...login,search:z.string().max(120),page:z.number().int().min(1).max(500)}),
 z.object({op:z.literal('attach'),...login,projects:z.array(z.object({id:z.number().int().positive(),ref,area:z.enum(['backend','frontend','shared'])})).min(1).max(12)}),
 z.object({op:z.literal('configure'),id:key,rules:rulesSchema,previous:z.string()}),
 z.object({op:z.literal('rotate'),id:key,token}),
 z.object({op:z.enum(['sync','remove','hook','disable-hook','ack']),id:key,sha:z.string().optional()})
]);
const friendly=(e:unknown)=>e instanceof GitError?e.message:'GitLab read failed. Check TLS, access, limits and project settings.';
function report(row:Row,detail=false){
 const history:RepoReport['history']=JSON.parse(row.history);
 const current:Snapshot|undefined=row.latest?JSON.parse(row.latest):undefined;
 return {id:row.id,project:JSON.parse(row.project) as ProjectChoice,ref:row.revision,rules:JSON.parse(row.rules) as Rules,
  status:Number(row.lease)>Date.now()?'syncing':row.failure?'failed':current?'ready':'not analyzed',
  last:Number(row.checked),sha:current?.sha,error:row.failure||undefined,changes:row.changed,hook:!!row.hook,
  ...(detail?{current,baseline:row.baseline?JSON.parse(row.baseline) as Snapshot:undefined,history}:{})};
}
const seal=(sql:SQL,id:string,server:string,project:number,value:string)=>vault(sql).seal('git_indexes:'+id,JSON.stringify({server,project,value}));
function open(sql:SQL,row:Row){
 const data=JSON.parse(vault(sql).open('git_indexes:'+row.id,row.secret));
 if(data.server!==row.server||data.project!==Number(row.project_id))throw Error();
 return data.value as string;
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
   await sql.run('UPDATE git_indexes SET lease=?,due=0 WHERE id=?',[lease,id]);
   return {row,value:open(sql,row)};
  });
  if(!work)return;
  const {row,value}=work,rules:Rules=JSON.parse(row.rules);
  let snapshot:Snapshot|undefined,error:string|undefined,project:ProjectChoice|undefined;
  try{
   const client=gitClient(row.server,value,read,AbortSignal.any([stop.signal,AbortSignal.timeout(180000)]));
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
  if(stop.signal.aborted||disabled('repo')||!servers().length)return;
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
  route('get',path,async({sql,req,user})=>{
   const space=key.parse(req.params.id),role=await check(sql,user,space);
   const state=await sql.all('SELECT id,checked,lease,changed,rules,hook FROM git_indexes WHERE space=? ORDER BY id',[space]);
   const version=digest(JSON.stringify([role,state]));
   if(req.query.version===version)return {body:{version}};
   const rows=await sql.all<Row>('SELECT * FROM git_indexes WHERE space=? ORDER BY id',[space]);
   return {body:{version,owner:role==='owner',servers:role==='owner'?servers().map(s=>s.url):[],repos:rows.map(r=>report(r,true))}};
  });
  route('post',path,async({sql,req,user})=>{
   const space=key.parse(req.params.id);
   await check(sql,user,space,true);
   const input=action.parse(req.body);
   const recheck=async(tx:SQL)=>check(tx,user,space,true);
   if(input.op==='browse'||input.op==='attach'){
    const result:Record<string,unknown>={};
    return {body:result,afterCommit:async()=>{
     try{
      const client=gitClient(input.server,input.token,read,AbortSignal.timeout(45000));
      if(input.op==='browse'){
       const page=await client.browse(input.search,input.page);
       await db.transaction(recheck,'read');Object.assign(result,page);return;
      }
      const list:(typeof input.projects[number]&{project:ProjectChoice})[]=[];
      for(const p of input.projects){
       const project=await client.project(p.id);
       await client.head(p.id,p.ref);
       list.push({project,...p});
      }
      await db.transaction(async tx=>{
       await recheck(tx);
       if((await tx.all('SELECT id FROM git_indexes WHERE space=?',[space])).length+list.length>32)fail(422,'Limit of 32 repositories per Space.');
       for(const p of list){
        if((await tx.all('SELECT id FROM git_indexes WHERE space=? AND server=? AND project_id=? AND revision=?',[space,input.server,p.id,p.ref])).length)fail(409,'This project and revision are already connected.');
        const id=randomUUID();
        await tx.run("INSERT INTO git_indexes(id,space,server,project_id,project,revision,secret,rules,history) VALUES(?,?,?,?,?,?,?,?,'[]')",
         [id,space,input.server,p.id,JSON.stringify(p.project),p.ref,seal(tx,id,input.server,p.id,input.token),JSON.stringify(rulesSchema.parse({area:p.area}))]);
       }
      },{space});
     }catch(e){if(e instanceof ServiceError)throw e;fail(502,friendly(e));}
    }};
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
   if(input.op==='remove')await sql.run('DELETE FROM git_indexes WHERE id=?',[id]);
   if(input.op==='rotate')return {afterCommit:async()=>{
    try{
     const client=gitClient(row.server,input.token,read);
     await client.head(Number(row.project_id),row.revision);
    }catch(e){fail(502,friendly(e));}
    await db.transaction(async tx=>{
     await recheck(tx);
     const current=await one(tx,id);
     if(!current||current.secret!==row.secret)fail(409,'Connection changed. Reload first.');
     await tx.run('UPDATE git_indexes SET secret=? WHERE id=?',[seal(tx,id,row.server,Number(row.project_id),input.token),id]);
    },{space});
   }};
   if(input.op==='hook'||input.op==='disable-hook'){
    const value=input.op==='hook'?secret():undefined;
    await sql.run('UPDATE git_indexes SET hook=? WHERE id=?',[value?digest(value):null,id]);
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
    if(disabled('repo')||!row?.hook||!timingSafeEqual(Buffer.from(row.hook),Buffer.from(digest(req.get('X-Gitlab-Token')??''))))return false;
    if(req.body?.object_kind!=='push'||req.body.project?.id!==Number(row.project_id)||req.body.ref!=='refs/heads/'+row.revision)return false;
    await sql.run('UPDATE git_indexes SET due=? WHERE id=?',[Date.now(),id]);return true;
   });
   res.sendStatus(ok?202:404);
  }catch{res.sendStatus(404);}
 }
 return {register,hook,tick,async close(){clearInterval(timer);stop.abort();await Promise.allSettled(jobs.values());}};
}
