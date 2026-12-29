import {cloudGitHint} from '../../shared/git-host.ts';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {rulesSchema,type ProjectChoice} from '../../shared/code-index.ts';
import {owner,saveConnection,type IntegrationRoute} from './connections.ts';
import type {SQL} from './database.ts';
import {requireModule} from './engineering-settings.ts';
import {github,servers} from './git-client.ts';
import {vault} from './secret-storage.ts';
import {ancestors,fail} from './security.ts';

export const cloud:{server:string;provider:string;name:string;id?:string;approved?:boolean}[]=[{server:github,provider:'github',name:'GitHub.com'},{server:'https://gitlab.com',provider:'gitlab',name:'GitLab.com'}];
type Installation={approved?:boolean;server:string;provider:string;name:string;id:string};
type Assignment={connection:string;server:string;project:ProjectChoice;ref:string;area:string};
async function records<T>(sql:SQL,scope:string,kind:string){
 const rows=await sql.all<{id:string;settings:string}>('SELECT id,settings FROM integration_connections WHERE scope=? AND kind=? ORDER BY id',[scope,kind]);
 return rows.map(r=>({...JSON.parse(r.settings) as T,id:r.id}));
}
export const assignments=(sql:SQL,scope:string)=>records<Assignment>(sql,scope,'git-repository');
const hosts=(org:string)=>servers(org).filter(s=>!cloud.some(c=>c.server===s.url));
const installations=(sql:SQL,scope:string)=>records<Installation>(sql,scope,'git-server');
function status(org:string,item:Installation){
 const configured=hosts(org).find(h=>h.url===item.server);
 return configured?(configured.provider===item.provider?'configured':'conflict'):item.approved?'approved':'pending';
}
function normalizeServer(input:string){
 let url:URL;
 try{url=new URL(input);}catch{fail(422,'Enter a valid HTTPS server URL.');}
 if(url.username||url.password)fail(422,'Remove the username and password from the server URL.');
 if(/[?#]/.test(input))fail(422,'Remove the query string and fragment from the server URL.');
 const hint=cloudGitHint(input);
 if(hint)fail(422,hint);
 if(url.protocol!=='https:'||!/^https:\/\//i.test(input))fail(422,'This server requires an HTTPS address. Check the URL with your administrator.');
 if(/[\\\s]/.test(input)||!/^[/a-zA-Z0-9._~-]*$/.test(url.pathname))fail(422,'Use the installation base path without spaces or special characters.');
 return url.href.replace(/\/+$/,'');
}
export async function serverRequests(sql:SQL){
 const rows=await sql.all<{scope:string;id:string;settings:string;organization:string}>("SELECT c.id,c.scope,c.settings,r.name AS organization FROM integration_connections c JOIN resources r ON r.id=c.scope WHERE c.kind='git-server' AND r.kind='organization' ORDER BY r.name,c.id");
 return rows.map(({scope,id,settings,organization})=>{
  const item:Installation=JSON.parse(settings);
  return {scope,id,organization,name:item.name,server:item.server,provider:item.provider,status:status(scope,item)};
 });
}
export async function reviewServer(sql:SQL,body:unknown){
 const {scope,id,approve,server,provider}=z.object({scope:z.string().uuid(),id:z.string().uuid(),approve:z.boolean(),server:z.string(),provider:z.enum(['github','gitlab'])}).parse(body);
 const item=(await installations(sql,scope)).find(s=>s.id===id);
 if(!item||item.server!==server||item.provider!==provider||status(scope,item)!==(approve?'pending':'approved'))fail(409,'Server changed. Reload the list.');
 await saveConnection(sql,scope,id,'git-server',{server,provider,name:item.name,approved:approve},'');
 return {scope,approve};
}
export function registerServers(route:IntegrationRoute){
 const path='/api/organizations/:id/git';
 route('get',path,async({sql,req,user})=>{
  const org=z.string().uuid().parse(req.params.id);
  await owner(sql,user,org,'organization');
  requireModule('repo');
  return {body:{servers:(await installations(sql,org)).map(s=>({...s,status:status(org,s)})),approved:hosts(org).map(({url,provider})=>({server:url,provider}))}};
 });
 route('post',path,async({sql,req,user})=>{
  const org=z.string().uuid().parse(req.params.id);
  await owner(sql,user,org,'organization');
  requireModule('repo');
  const current=await installations(sql,org);
  if(req.body?.op==='delete'){
   const id=z.string().uuid().parse(req.body.id);
   const item=current.find(s=>s.id===id);
   if(!item)fail(404,'Unknown server.');
   const links=await sql.all<{settings:string}>("SELECT c.settings FROM integration_connections c JOIN resources r ON c.scope=r.id WHERE r.parent_id=? AND c.kind='git'",[org]);
   if(links.some(l=>JSON.parse(l.settings).server===item.server))fail(409,'Remove project connections first.');
   await sql.run("DELETE FROM integration_connections WHERE scope=? AND kind='git-server' AND id=?",[org,id]);
   return {};
  }
  const input=z.object({op:z.literal('create'),name:z.string().trim().min(1).max(100),server:z.string().trim().max(512),provider:z.enum(['github','gitlab']).optional()}).parse(req.body);
  const server=normalizeServer(input.server),name=input.name;
  const host=hosts(org).find(h=>h.url===server);
  const provider=input.provider??host?.provider;
  if(!provider)fail(403,'Choose a server type.');
  if(host&&host.provider!==provider)fail(422,'The provider does not match the approved server.');
  if(current.length>=32)fail(422,'Limit of 32 servers per organization.');
  if(current.some(s=>s.server===server))fail(409,'Server already registered.');
  await saveConnection(sql,org,randomUUID(),'git-server',{name,server,provider},'');
  return {};
 });
}
export async function providers(sql:SQL,project:string){
 const org=(await ancestors(sql,project))[1]?.id;
 if(!org)return {org,list:cloud};
 const inherited=(await installations(sql,org)).filter(s=>['approved','configured'].includes(status(org,s)));
 return {org,list:[...cloud,...inherited]};
}
// Keep pre-existing project-scoped installations usable without advertising them to new connections.
export async function gitScope(sql:SQL,project:string,settings:{server:string;provider?:string}){
 if(!settings.provider)return project;
 const {org,list}=await providers(sql,project);
 const match=list.find(p=>p.server===settings.server&&p.provider===settings.provider);
 if(!match)fail(409,'Git server unavailable in this organization.');
 if('approved' in match&&match.approved&&!hosts(org).some(h=>h.url===match.server))return {url:match.server,provider:match.provider};
 return org;
}
export async function bind(sql:SQL,space:string,a:Assignment){
 const {server,project,connection,ref,area}=a;
 if((await sql.all('SELECT id FROM git_indexes WHERE space=?',[space])).length>=32)fail(422,'Limit of 32 repositories per Space.');
 if((await sql.all('SELECT id FROM git_indexes WHERE space=? AND server=? AND project_id=? AND revision=?',[space,server,project.id,ref])).length)fail(409,'This repository and revision are already assigned in a Space.');
 const id=randomUUID();
 const secret=vault(sql).seal('git_indexes:'+id,JSON.stringify({server,project:project.id,binding:connection}));
 await sql.run("INSERT INTO git_indexes(id,space,server,project_id,project,revision,secret,rules,history) VALUES(?,?,?,?,?,?,?,?,'[]')",
 [id,space,server,project.id,JSON.stringify(project),ref,secret,JSON.stringify(rulesSchema.parse({area}))]);
 await sql.run('INSERT INTO git_bindings(repo,connection_id) VALUES(?,?)',[id,connection]);
}
export async function inheritRepositories(sql:SQL,project:string,space:string){
 for(const a of await assignments(sql,project))await bind(sql,space,a);
}
export async function assignProject(sql:SQL,scope:string,a:Assignment){
 const current=await assignments(sql,scope);
 if(current.length>=32)fail(422,'Limit of 32 repositories per project.');
 if(current.some(r=>r.server===a.server&&r.project.id===a.project.id&&r.ref===a.ref))fail(409,'Repository already assigned.');
 await saveConnection(sql,scope,randomUUID(),'git-repository',a,'');
 for(const {id} of await sql.all<{id:string}>("SELECT id FROM resources WHERE parent_id=? AND kind='space'",[scope]))await bind(sql,id,a);
}
export async function unassignProject(sql:SQL,scope:string,id:string){
 const a=(await assignments(sql,scope)).find(r=>r.id===id);
 if(!a)fail(404,'Unknown project repository.');
 await sql.run("DELETE FROM git_indexes WHERE server=? AND project_id=? AND revision=? AND space IN (SELECT id FROM resources WHERE parent_id=?) AND id IN (SELECT repo FROM git_bindings WHERE connection_id=?)",[a.server,a.project.id,a.ref,scope,a.connection]);
 await sql.run("DELETE FROM integration_connections WHERE id=? AND scope=? AND kind='git-repository'",[id,scope]);
}
