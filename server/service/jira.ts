import {jiraAvailable} from './plans.ts';
import {approved,connection,credential,owner,saveConnection,type IntegrationRoute} from './connections.ts';
import {z} from 'zod';
import {jiraKey,jiraSite,type JiraIssue} from '../../shared/jira.ts';
import {fail,rateLimit,requireAccess} from './security.ts';
import type {Database,SQL} from './database.ts';

// Keep legacy personal accounts dormant. Never promote member tokens to shared credentials.
export const jiraSchema='CREATE TABLE IF NOT EXISTS jira_accounts (member TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, secret TEXT NOT NULL)';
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

const field=z.string().min(1).max(1000);
const issueResult=z.object({key:z.string().regex(jiraKey),fields:z.object({
 summary:field,status:z.object({name:field}),issuetype:z.object({name:field}),assignee:z.object({displayName:field}).nullish(),
})});
type Settings={site:string;name:string;projects:string[]};
const input=z.object({
 site:z.string().trim().max(512).transform(jiraSite).refine(Boolean,'Enter an HTTPS Jira base URL.'),
 token:z.string().trim().max(4096).regex(/^[!-~]+$/).optional(),
 projects:z.array(z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{0,62}$/)).min(1,'Choose at least one Jira project key.').max(200)
}).strict();
async function orgFor(sql:SQL,space:string){
 const [row]=await sql.all<{org:string}>("SELECT p.parent_id AS org FROM resources s JOIN resources p ON s.parent_id=p.id WHERE s.id=? AND s.kind='space' AND p.kind='project'",[space]);
 if(!row)fail(404,'Space unavailable.');
 return row.org;
}
const load=(sql:SQL,org:string)=>connection(sql,org,org,'jira');
export async function jiraSettings(sql:SQL,space:string){
 const org=await orgFor(sql,space),row=await load(sql,org);
 if(row){
  const {name,site}:Settings=JSON.parse(row.settings);
  if(approved(org,site)&&await jiraAvailable(sql,org))return {enabled:true,site,name};
 }
 return {enabled:false,site:''};
}
export function registerJira(route:IntegrationRoute,db:Database,secure:boolean){
 const path='/api/organizations/:id/jira',base='/api/spaces/:id/jira';
 route('get',path,async({sql,user,req})=>{
  const org=String(req.params.id);
  await owner(sql,user,org,'organization');
  const row=await load(sql,org);
  return {body:row?JSON.parse(row.settings):{site:'',projects:[]}};
 });
 route('post',path,async({sql,user,req})=>{
  const org=String(req.params.id);
  await owner(sql,user,org,'organization');
  if(req.body?.disconnect===true){
   await sql.run("DELETE FROM integration_connections WHERE scope=? AND kind='jira'",[org]);
   return {};
  }
  const {site,projects,token}=input.parse(req.body);
  if(!await jiraAvailable(sql,org))fail(403,'Jira is disabled for this organization plan.');
  if(!secure||!approved(org,site))fail(403,'Use HTTPS and ask your operator to approve this exact Jira base URL for organization '+org+'.');
  const old=await load(sql,org);
  const value=token||(old&&JSON.parse(old.settings).site===site?credential(sql,old):'');
  if(!value)fail(422,'Enter a new token for this Jira site.');
  await rateLimit(sql,'jira-connect:'+org,10,60000);
  const body={name:''};
  return {body,afterCommit:async()=>{
   const result=z.object({displayName:field}).safeParse(await jiraGet(site,value,'myself'));
   if(!result.success)fail(502,'Jira account could not be verified.');
   body.name=result.data.displayName;
   await db.transaction(async tx=>{
    await owner(tx,user,org,'organization');
    if((await load(tx,org))?.secret!==old?.secret)fail(409,'Jira settings changed. Reload first.');
    await saveConnection(tx,org,org,'jira',{site,name:body.name,projects:[...new Set(projects)]},value);
   });
  }};
 });
 route('get',base,async({sql,user,req})=>{
  const space=String(req.params.id);
  await requireAccess(sql,user,space);
  return {body:secure?await jiraSettings(sql,space):{enabled:false,site:''}};
 });
 route('get',base+'/issues/:key',async({sql,user,req})=>{
  const space=String(req.params.id);
  await requireAccess(sql,user,space);
  const org=await orgFor(sql,space),row=await load(sql,org);
  if(!row||!secure||!await jiraAvailable(sql,org))fail(404,'Jira unavailable.');
  const {site,projects}:Settings=JSON.parse(row.settings);
  const issue=z.string().regex(jiraKey).parse(req.params.key);
  if(req.query.site!==site)fail(409,'This issue belongs to another Jira site.');
  if(!approved(org,site)||!projects.includes(issue.split('-')[0]))fail(403,'Jira project unavailable.');
  const token=credential(sql,row),body:Partial<JiraIssue>={};
  return {body,afterCommit:async()=>{
   await db.transaction(tx=>rateLimit(tx,'jira-read:'+org+':'+user!.id,90,60000),'independent');
   const data=issueResult.safeParse(await jiraGet(site,token,'issue/'+issue+'?fields=summary,status,assignee,issuetype'));
   if(!data.success)fail(502,'Jira returned incomplete issue details.');
   const {key:current,fields}=data.data;
   if(!projects.includes(current.split('-')[0]))fail(403,'Jira project unavailable.');
   await db.transaction(async tx=>{
    await requireAccess(tx,user,space);
    if(!await jiraAvailable(tx,org)||await orgFor(tx,space)!==org||(await load(tx,org))?.secret!==row.secret)fail(409,'Jira settings changed.');
   },'read');
   Object.assign(body,{key:current,summary:fields.summary,status:fields.status.name,type:fields.issuetype.name,assignee:fields.assignee?.displayName??null});
  }};
 });
}
