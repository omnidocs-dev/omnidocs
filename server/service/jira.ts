import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Request} from 'express';
import {z} from 'zod';
import {jiraKey,jiraSite,type JiraSettings,type JiraIssue} from '../../shared/jira.ts';
import {fail,rateLimit,type User} from './security.ts';
import type {Database,SQL} from './database.ts';

export const jiraSchema='CREATE TABLE IF NOT EXISTS jira_accounts (member TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, secret TEXT NOT NULL)';
export const jiraInput=z.object({enabled:z.boolean(),site:z.string().trim().max(512)}).strict()
 .refine(v=>!v.enabled&&!v.site||!!jiraSite(v.site),'Enter the HTTPS base URL of your Jira server, including its context path.')
 .transform(v=>({...v,site:jiraSite(v.site)}));
type Config=JiraSettings&{generation:string};
async function config(sql:SQL):Promise<Config>{
 const [row]=await sql.all<{value:string}>("SELECT value FROM service_settings WHERE key='jira'");
 return row?JSON.parse(row.value):{enabled:false,site:'',generation:''};
}
export async function jiraSettings(sql:SQL){
 const {enabled,site}=await config(sql);
 return {enabled,site};
}
export async function saveJira(sql:SQL,input:unknown){
 const settings=jiraInput.parse(input);
 const old=await config(sql);
 if(old.site===settings.site&&old.enabled===settings.enabled)return;
 await sql.run('DELETE FROM jira_accounts');
 await sql.run("INSERT INTO service_settings(key,value) VALUES('jira',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  [JSON.stringify({...settings,generation:randomUUID()})]);
}

async function jiraGet(site:string,token:string,resource:string){
 const response=await fetch(site+'/rest/api/2/'+resource,{
  redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json',Authorization:'Bearer '+token},
 }).catch(()=>fail(502,'Jira could not be reached. Check the base URL, network and TLS certificate.'));
 if(!response.ok){
  await response.body?.cancel();
  if(response.status===401)fail(401,'Jira rejected the token. Reconnect your Jira account.');
  if(response.status===429)fail(429,'Jira is busy. Try again later.');
  if([403,404].includes(response.status))fail(404,'Jira resource unavailable or access denied.');
  fail(502,'Jira request failed.');
 }
 if(!response.headers.get('content-type')?.includes('application/json'))fail(502,'Expected JSON from Jira. Check the context path and SSO configuration.');
 return response.json().catch(()=>fail(502,'Jira returned invalid data.'));
}

type Context={sql:SQL;user?:User;req:Request};
type Route=(method:'get'|'post',url:string,handler:(ctx:Context)=>Promise<{body?:unknown;afterCommit?:()=>Promise<void>}>)=>void;
const field=z.string().min(1).max(1000);
const issueResult=z.object({key:z.string().regex(jiraKey),fields:z.object({
 summary:field,status:z.object({name:field}),issuetype:z.object({name:field}),assignee:z.object({displayName:field}).nullish(),
})});
export function registerJira(route:Route,db:Database,root:string,secure:boolean){
 async function key(create=false){
  const filename=path.join(root,'.jira-key');
  if(create)try{await writeFile(filename,randomBytes(32),{flag:'wx',mode:0o600});}
  catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}
  return readFile(filename);
 }
 function member(user?:User){
  if(!user?.verified)fail(403,'Sign in with a verified account.');
  return user.id;
 }
 const base='/api/jira';
 route('get',base,async({sql,user})=>{
  const id=member(user),settings=await jiraSettings(sql);
  if(!settings.enabled||!secure)return {body:{enabled:false,site:''}};
  const [account]=await sql.all<{name:string}>('SELECT name FROM jira_accounts WHERE member=?',[id]);
  return {body:{...settings,name:account?.name}};
 });
 route('post',base+'/disconnect',async({sql,user})=>{
  await sql.run('DELETE FROM jira_accounts WHERE member=?',[member(user)]);
  return {};
 });
 route('post',base+'/connect',async({sql,user,req})=>{
  const id=member(user),{site,enabled,generation}=await config(sql);
  if(!enabled||!secure||req.body?.site!==site)fail(409,'Jira settings changed. Reload before connecting.');
  const token=z.string().trim().min(1).max(4096).regex(/^[!-~]+$/).parse(req.body.token);
  await rateLimit(sql,'jira-connect:'+id,10,60000);
  const body={name:''};
  return {body,afterCommit:async()=>{
   const result=z.object({displayName:field}).safeParse(await jiraGet(site,token,'myself'));
   if(!result.success)fail(502,'Jira account could not be verified.');
   body.name=result.data.displayName;
   await db.transaction(async tx=>{
    if((await config(tx)).generation!==generation)fail(409,'Jira settings changed. Reload before connecting.');
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',await key(true),iv);
    cipher.setAAD(Buffer.from(id+generation));
    const data=Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);
    const secret=Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64');
    await tx.run('INSERT INTO jira_accounts(member,name,secret) VALUES(?,?,?) ON CONFLICT(member) DO UPDATE SET name=excluded.name,secret=excluded.secret',[id,body.name,secret]);
   });
  }};
 });
 route('get',base+'/issues/:key',async({sql,user,req})=>{
  const id=member(user),{site,enabled,generation}=await config(sql);
  const issue=z.string().regex(jiraKey).parse(req.params.key);
  if(!enabled||!secure||req.query.site!==site)fail(409,'This issue belongs to another Jira site.');
  const [row]=await sql.all<{secret:string}>('SELECT secret FROM jira_accounts WHERE member=?',[id]);
  if(!row)fail(403,'Connect your Jira account first.');
  const body:Partial<JiraIssue>={};
  return {body,afterCommit:async()=>{
   await db.transaction(tx=>rateLimit(tx,'jira-read:'+id,90,60000),'independent');
   let token:string;
   try{
    const bytes=Buffer.from(row.secret,'base64');
    const cipher=createDecipheriv('aes-256-gcm',await key(),bytes.subarray(0,12));
    cipher.setAuthTag(bytes.subarray(12,28));cipher.setAAD(Buffer.from(id+generation));
    token=Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString();
   }catch{fail(409,'Reconnect your Jira account.');}
   const data=issueResult.safeParse(await jiraGet(site,token,'issue/'+issue+'?fields=summary,status,assignee,issuetype'));
   if(!data.success)fail(502,'Jira returned incomplete issue details.');
   const {key:current,fields}=data.data;
   Object.assign(body,{key:current,summary:fields.summary,status:fields.status.name,type:fields.issuetype.name,assignee:fields.assignee?.displayName??null});
  }};
 });
}
