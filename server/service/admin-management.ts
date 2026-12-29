import {reviewServer,serverRequests} from './git-scopes.ts';
import {debugUntil,setDebug} from './mail-debug.ts';
import {mailDiagnostic} from './mail-diagnostics.ts';
import {jiraSchema} from './jira.ts';
import {analyticsInput,readAnalytics} from './analytics.ts';
import {deliveryHistory,recordDelivery,trackMail} from './mail-delivery.ts';
import {queueInvitation,queueMail,readSmtp,templates,type MailService} from './mail.ts';
import {randomUUID} from 'node:crypto';
import type {Request} from 'express';
import {z} from 'zod';
import type {Database,SQL} from './database.ts';
import {readZitadelSettings,setZitadelGeneration,zitadelCallback,zitadelAdminInput} from './zitadel.ts';
import {ancestors,fail,secret,rateLimit} from './security.ts';
import {registrationModes} from '../../shared/registration.ts';
import {registrationMode} from './registration.ts';
import type {AdminActivity,AdminMembership,AdminResource,AdminUser,ResourceCounts} from '../../shared/admin-directory.ts';
import type {ResourceKind} from '../../shared/plans.ts';
import {listPlans} from './plans.ts';

const limit=z.number().int().min(0).max(2147483647).nullable();
const planInput=z.object({
 id:z.string().max(36).optional(),name:z.string().trim().min(1).max(48),
 organization:limit,project:limit,space:limit,history:z.object({versions:z.number().int().min(1).max(1000000).nullable(),days:z.number().int().min(1).max(36500).nullable()}).strict().optional(),jira:z.boolean().optional(),
}).strict();

export const managementSchema=[
 jiraSchema,
 'CREATE TABLE IF NOT EXISTS suspended_users (user_id TEXT PRIMARY KEY REFERENCES users(id))',
 'CREATE TABLE IF NOT EXISTS archived_resources (resource_id TEXT PRIMARY KEY REFERENCES resources(id))',
 'CREATE TABLE IF NOT EXISTS admin_events (id TEXT PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, user_id TEXT REFERENCES users(id), resource_id TEXT REFERENCES resources(id), created_at BIGINT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS resource_owner_kind ON resources(owner_id,kind)',
 'CREATE INDEX IF NOT EXISTS audit_user_time ON audit_events(user_id,created_at)',
 'CREATE INDEX IF NOT EXISTS admin_action_time ON admin_events(created_at)',
];

type Context={sql:SQL;req:Request;prepared?:unknown};
export type ManagementRoute=(method:'get'|'post',path:string,handler:(ctx:Context)=>Promise<{body?:unknown;cookie?:string;afterCommit?:()=>Promise<void>}>,csrf:false,prepare?:(req:Request)=>Promise<unknown>)=>void;
const pagination=z.object({q:z.string().trim().max(160).default(''),page:z.coerce.number().int().min(1).max(1_000_000).default(1)});
const userFilters=pagination.extend({status:z.enum(['all','verified','pending','suspended']).default('all')});
const resourceFilters=pagination.extend({kind:z.enum(['all','organization','project','space']).default('all'),status:z.enum(['all','active','archived']).default('all')});
const activityFilters=pagination.pick({page:true}).extend({source:z.enum(['all','users','admin']).default('all')});
const name=z.string().trim().min(1).max(160);
const userMutation=z.discriminatedUnion('action',[
 z.object({action:z.literal('resend_invitation'),invitationId:z.string().uuid()}).strict(),
 z.object({action:z.literal('assign_plan'),planId:z.string().min(1).max(36)}).strict(),
 z.object({action:z.literal('rename'),name}).strict(),
 z.object({action:z.enum(['suspend','restore','revoke_sessions','approve','resend_activation'])}).strict(),
]);
const resourceMutation=z.discriminatedUnion('action',[
 z.object({action:z.literal('edit'),name,description:z.string().trim().min(1).max(2000)}).strict(),
 z.object({action:z.enum(['archive','restore'])}).strict(),
]);
const membershipMutation=z.discriminatedUnion('action',[
 z.object({action:z.literal('change_role'),role:z.enum(['viewer','editor'])}).strict(),
 z.object({action:z.literal('revoke')}).strict(),
]);
const idSchema=z.string().uuid();
const search=(q:string)=>`%${q.toLowerCase().replace(/[!%_]/g,'!$&')}%`;
const pageSize=25;

type UserRow=Omit<AdminUser,'owned'|'verified'|'suspended'|'created_at'>&{
 verified:number;suspended:number;created_at:number|string;organization_count:number|string;project_count:number|string;space_count:number|string;
};
type ResourceRow=Omit<AdminResource,'archived'|'blocked'|'created_at'>&{archived:number;blocked:number;created_at:number|string};
type ActivityRow=Omit<AdminActivity,'management'|'created_at'>&{management:number;created_at:number|string};

const userSelect=`SELECT u.id,u.name,u.email,u.verified,u.created_at,u.platform_role,u.login_name,p.id AS plan_id,p.name AS plan_name,
 CASE WHEN s.user_id IS NULL THEN 0 ELSE 1 END AS suspended,
 (SELECT COUNT(*) FROM resources r WHERE r.owner_id=u.id AND r.kind='organization') AS organization_count,
 (SELECT COUNT(*) FROM resources r WHERE r.owner_id=u.id AND r.kind='project') AS project_count,
 (SELECT COUNT(*) FROM resources r WHERE r.owner_id=u.id AND r.kind='space') AS space_count`;
const userFrom=`FROM users u LEFT JOIN suspended_users s ON s.user_id=u.id
 LEFT JOIN user_plans up ON up.user_id=u.id JOIN plans p ON p.id=COALESCE(up.plan_id,'free')`;
const resourceFrom=`FROM resources r
 JOIN users u ON u.id=r.owner_id
 LEFT JOIN resources p ON p.id=r.parent_id
 LEFT JOIN resources g ON g.id=p.parent_id
 LEFT JOIN archived_resources ar ON ar.resource_id=r.id
 LEFT JOIN archived_resources ap ON ap.resource_id=p.id
 LEFT JOIN archived_resources ag ON ag.resource_id=g.id`;
const resourceSelect=`SELECT r.id,r.kind,r.parent_id,p.name AS parent_name,r.owner_id,u.name AS owner_name,
 u.email AS owner_email,r.name,r.description,r.created_at,CASE WHEN ar.resource_id IS NULL THEN 0 ELSE 1 END AS archived,
 CASE WHEN ap.resource_id IS NULL AND ag.resource_id IS NULL THEN 0 ELSE 1 END AS blocked`;

function publicUser(row:UserRow):AdminUser {
 const {organization_count,project_count,space_count,...user}=row;
 return {...user,verified:Boolean(user.verified),suspended:Boolean(user.suspended),created_at:Number(user.created_at),
  owned:{organization:Number(organization_count),project:Number(project_count),space:Number(space_count)}};
}
function publicResource(row:ResourceRow):AdminResource {
 return {...row,archived:Boolean(row.archived),blocked:Boolean(row.blocked),created_at:Number(row.created_at)};
}
function activitySource(userId?:string) {
 const actFilter=userId?'WHERE a.user_id=?':'';
 const reviewFilter=userId?'WHERE h.actor_id=?':'';
 const managementFilter=userId?'WHERE a.user_id=?':'';
 return `
  SELECT a.id AS id,a.action,a.created_at AS created_at,COALESCE(u.name,'Former user') AS actor,r.name AS target,0 AS management
  FROM audit_events a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN resources r ON r.id=a.resource_id ${actFilter}
  UNION ALL
  SELECT h.id,'review.' || h.action AS action,h.created_at,h.actor,r.name AS target,0 AS management
  FROM space_history_events h JOIN space_proposals p ON p.id=h.proposal_id JOIN resources r ON r.id=p.space_id ${reviewFilter}
  UNION ALL
  SELECT a.id,a.action,a.created_at,a.actor,COALESCE(r.name,u.name) AS target,1 AS management
  FROM admin_events a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN resources r ON r.id=a.resource_id ${managementFilter}
 `;
}
function publicActivity(row:ActivityRow):AdminActivity {
 return {...row,management:Boolean(row.management),created_at:Number(row.created_at)};
}
async function readActivity(sql:SQL,userId?:string) {
 const rows=await sql.all<ActivityRow>(`${activitySource(userId)} ORDER BY created_at DESC,id DESC LIMIT 30`,
  userId?[userId,userId,userId]:[]);
 return rows.map(publicActivity);
}

export function registerManagementRoutes(register:ManagementRoute,origin:string,local:boolean,mail:MailService,db:Database,authorize:(ctx:Context,write?:boolean)=>Promise<string>) {
 const prefix='/admin/api';
 function route(method:'get'|'post',path:string,handler:(ctx:Context & {actor:string})=>ReturnType<Parameters<ManagementRoute>[2]>,csrf:false){
  register(method,path,async ctx=>{
   const actor=await authorize(ctx,method==='post');
   return handler({...ctx,actor});
  },csrf);
 }
 async function log(sql:SQL,actor:string,action:string,userId:string|null,resourceId:string|null) {
  await sql.run('INSERT INTO admin_events(id,actor,action,user_id,resource_id,created_at) VALUES(?,?,?,?,?,?)',
   [randomUUID(),actor,action,userId,resourceId,Date.now()]);
 }
 route('get',`${prefix}/shield`,async({req})=>({body:{...req.app.locals.shield.report(),runtime:req.app.locals.shield.runtime(req,req.res)}}),false);
 route('post',`${prefix}/shield`,async({req,sql,actor})=>{
  await req.app.locals.shield.administer(req.body);
  const action=req.body.action==='firewall'?'firewall.'+(req.body.minutes||'resume'):req.body.action==='batch'?'batch.'+req.body.mode:req.body.action;
  await log(sql,actor,'admin.shield.'+action,null,null);
  return {body:{ok:true}};
 },false);
 route('get',`${prefix}/git-servers`,async ctx=>{
  return {body:await serverRequests(ctx.sql)};
 },false);
 route('post',`${prefix}/git-servers`,async ctx=>{
  const {actor}=ctx;
  const {scope,approve}=await reviewServer(ctx.sql,ctx.req.body);
  await log(ctx.sql,actor,approve?'admin.git.approve':'admin.git.revoke',null,scope);
  return {};
 },false);
 route('get',`${prefix}/analytics`,async ctx=>{
  return {body:await readAnalytics(ctx.sql)};
 },false);
 route('post',`${prefix}/analytics`,async ctx=>{
  const {actor}=ctx;
  const settings=analyticsInput.parse(ctx.req.body);
  await ctx.sql.run("INSERT INTO service_settings(key,value) VALUES('analytics',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[JSON.stringify(settings)]);
  await log(ctx.sql,actor,'admin.analytics.save',null,null);
  return {};
 },false);
 route('get',`${prefix}/plans`,async ctx=>{
  return {body:await listPlans(ctx.sql)};
 },false);
 route('post',`${prefix}/plans`,async ctx=>{
  const {actor}=ctx;
  const {sql}=ctx,p=planInput.parse(ctx.req.body),id=p.id??randomUUID();
  if(p.id!==undefined){
   const [current]=await sql.all<{name:string}>('SELECT name FROM plans WHERE id=?',[id]);
   if(!current)fail(404,'Plan unavailable.');
   if(!idSchema.safeParse(id).success&&current.name!==p.name)fail(409,'Built-in plans keep their names.');
  }
  if((await sql.all('SELECT id FROM plans WHERE LOWER(name)=LOWER(?) AND id<>?',[p.name,id])).length)
   fail(409,'This plan name is already in use.');
  await sql.run(`INSERT INTO plans(id,name,organization,project,space) VALUES(?,?,?,?,?)
   ON CONFLICT(id) DO UPDATE SET name=excluded.name,organization=excluded.organization,project=excluded.project,space=excluded.space`,
   [id,p.name,p.organization,p.project,p.space]);
  if(p.history)await sql.run('INSERT INTO history_limits(plan_id,versions,days) VALUES(?,?,?) ON CONFLICT(plan_id) DO UPDATE SET versions=excluded.versions,days=excluded.days',[id,p.history.versions,p.history.days]);
  if(p.jira!==undefined)await sql.run("INSERT INTO service_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",['plan_jira_'+id,p.jira?'on':'off']);
  await log(sql,actor,p.id?'admin.plan.edit':'admin.plan.create',null,null);
  return {body:{id}};
 },false);
 route('get',`${prefix}/mail/history`,async ctx=>{
  const {id,userId}=z.object({id:idSchema.optional(),userId:idSchema.optional()}).strict().parse(ctx.req.query);
  return {body:await deliveryHistory(ctx.sql,id,userId)};
 },false);
 route('get',`${prefix}/mail`,async ctx=>{
  return {body:await mail.setup(ctx.sql)};
 },false);
 route('post',`${prefix}/mail`,async ctx=>{
  const {actor}=ctx;
  await mail.save(ctx.sql,ctx.req.body);
  await log(ctx.sql,actor,'admin.mail.save',null,null);
  return {};
 },false);
 route('get',`${prefix}/mail/debug`,async ctx=>{
  return {body:{until:await debugUntil(ctx.sql),now:Date.now()}};
 },false);
 route('post',`${prefix}/mail/debug`,async ctx=>{
  const {actor}=ctx;
  const {enabled}=z.object({enabled:z.boolean()}).strict().parse(ctx.req.body);
  const until=await setDebug(ctx.sql,enabled);
  await log(ctx.sql,actor,enabled?'admin.mail.debug.start':'admin.mail.debug.stop',null,null);
  return {body:{until,now:Date.now()},afterCommit:async()=>{if(!enabled)mail.debug.stop();}};
 },false);
 route('post',`${prefix}/mail/test`,async ctx=>{
  const {actor}=ctx;
  const {to}=z.object({to:z.string().trim().email().max(254)}).strict().parse(ctx.req.body);
  const config=await readSmtp(ctx.sql);
  if(!config)fail(409,'Save the SMTP settings first.');
  await rateLimit(ctx.sql,'admin:mail:test',10);
  await log(ctx.sql,actor,'admin.mail.test',null,null);
  const {subject,text}=templates(origin).test;
  const mailId=randomUUID(),until=await debugUntil(ctx.sql);
  await trackMail(ctx.sql,mailId,to,subject);
  await recordDelivery(ctx.sql,mailId,1,'sending');
  return {body:{mailId},afterCommit:async()=>{
   let messageId:string;
   const trace=mail.debug.trace(until,mailId,1,'test');
   trace?.start('smtp');
   try{messageId=await mail.send(config,{to,subject,text},trace);trace?.accepted('smtp');}
   catch(error){
    trace?.failed('smtp',error);
    const info=mailDiagnostic('smtp',error);
    console.warn(JSON.stringify({time:new Date().toISOString(),level:'warn',event:'mail.test_failed',route:prefix+'/mail/test',...info}));
    await db.transaction(sql=>recordDelivery(sql,mailId,1,'failed'),'independent');
    const detail=[info.command,info.code,info.originalCode,info.smtpStatus,info.enhancedStatus].filter(Boolean).join(' ');
    fail(502,'SMTP test failed'+(detail?' ('+detail+')':'')+'. '+info.hint);
   }
   await db.transaction(sql=>recordDelivery(sql,mailId,1,'smtp',messageId),'independent');
  }};
 },false);
 route('get',`${prefix}/registration`,async ctx=>{
  const emailAvailable=await mail.available(ctx.sql);
  return {body:{mode:await registrationMode(ctx.sql,local,emailAvailable),automaticAvailable:local,emailAvailable}};
 },false);
 route('post',`${prefix}/registration`,async ctx=>{
  const {actor}=ctx;
  const {sql,req}=ctx,{mode}=z.object({mode:z.enum(registrationModes)}).strict().parse(req.body);
  const emailAvailable=await mail.available(sql);
  if(mode==='automatic'&&!local)fail(403,'Automatic registration is available only on a loopback service URL.');
  if(mode==='email'&&!emailAvailable)fail(409,'Configure email delivery before enabling email verification.');
  await sql.run("INSERT INTO service_settings(key,value) VALUES('registration_mode',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[mode]);
  await log(sql,actor,`admin.registration.${mode}`,null,null);
  return {body:{mode,automaticAvailable:local,emailAvailable}};
 },false);
 route('get',`${prefix}/zitadel`,async ctx=>{
  const {config,generation,allowedNetworks}=await readZitadelSettings(ctx.sql);
  return {body:{allowedNetworks,issuer:config?.issuer??'',clientId:config?.clientId??'',enabled:!!(config&&generation),callbackUrl:origin+zitadelCallback}};
 },false);
 route('post',`${prefix}/zitadel/config`,async ctx=>{
  const {actor}=ctx;
  const {issuer,clientId,allowedNetworks}=zitadelAdminInput.parse(ctx.req.body);
  const {config,generation,allowedNetworks:previous}=await readZitadelSettings(ctx.sql);
  const providerChanged=config?.issuer!==issuer||config.clientId!==clientId;
  if(allowedNetworks!==undefined&&allowedNetworks!==previous){
   await ctx.sql.run("INSERT INTO service_settings(key,value) VALUES('zitadel_networks',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[allowedNetworks]);
   if(!providerChanged&&generation)await setZitadelGeneration(ctx.sql,secret());
   await log(ctx.sql,actor,'admin.zitadel.networks_changed',null,null);
  }
  if(!providerChanged)return {};
  await ctx.sql.run("INSERT INTO service_settings(key,value) VALUES('zitadel_issuer',?),('zitadel_client_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[issuer,clientId]);
  await setZitadelGeneration(ctx.sql,'');
  await log(ctx.sql,actor,'admin.zitadel.configured',null,null);
  return {};
 },false);
 route('post',`${prefix}/zitadel`,async ctx=>{
  const {actor}=ctx;
  const {enabled}=z.object({enabled:z.boolean()}).strict().parse(ctx.req.body);
  const {config,generation}=await readZitadelSettings(ctx.sql);
  if(enabled&&!config)fail(409,'Save the ZITADEL issuer and client ID before enabling SSO.');
  if(enabled===!!generation)return {body:{enabled}};
  await setZitadelGeneration(ctx.sql,enabled?secret():'');
  await log(ctx.sql,actor,enabled?'admin.zitadel.enabled':'admin.zitadel.disabled',null,null);
  return {body:{enabled}};
 },false);
 route('get',`${prefix}/overview`,async ctx=>{
  const {sql}=ctx;
  const [accounts]=await sql.all<{total:number;verified:number;pending:number;suspended:number}>(`
   SELECT COUNT(*) AS total,
   COUNT(CASE WHEN s.user_id IS NULL AND u.verified=1 THEN 1 END) AS verified,
   COUNT(CASE WHEN s.user_id IS NULL AND u.verified=0 THEN 1 END) AS pending,
   COUNT(s.user_id) AS suspended ${userFrom}`);
  const counts:ResourceCounts={organization:0,project:0,space:0};
  for(const row of await sql.all<{kind:ResourceKind;total:number}>('SELECT kind,COUNT(*) AS total FROM resources GROUP BY kind')){
   counts[row.kind]=Number(row.total);
  }
  const [archived]=await sql.all<{total:number}>('SELECT COUNT(*) AS total FROM archived_resources');
  return {body:{users:{total:Number(accounts.total),verified:Number(accounts.verified),pending:Number(accounts.pending),suspended:Number(accounts.suspended)},
   resources:counts,archived:Number(archived.total),activity:await readActivity(sql)}};
 },false);

 route('get',`${prefix}/activity`,async ctx=>{
  const {sql,req}=ctx,{page,source}=activityFilters.parse(req.query);
  const from=`FROM (${activitySource()}) AS activity${source==='all'?'':' WHERE management=?'}`;
  const args=source==='all'?[]:[Number(source==='admin')];
  const [count]=await sql.all<{total:number}>(`SELECT COUNT(*) AS total ${from}`,args);
  const rows=await sql.all<ActivityRow>(`SELECT * ${from} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,[...args,pageSize,(page-1)*pageSize]);
  return {body:{items:rows.map(publicActivity),total:Number(count.total),page,pageSize}};
 },false);

 route('get',`${prefix}/users`,async ctx=>{
  const {sql,req}=ctx,{q,page,status}=userFilters.parse(req.query);
  const statusClause={all:'',verified:' AND s.user_id IS NULL AND u.verified=1',pending:' AND s.user_id IS NULL AND u.verified=0',suspended:' AND s.user_id IS NOT NULL'}[status];
  const where=`WHERE (LOWER(u.name) LIKE ? ESCAPE '!' OR LOWER(u.email) LIKE ? ESCAPE '!' OR LOWER(COALESCE(u.login_name,'')) LIKE ? ESCAPE '!')${statusClause}`;
  const args=[search(q),search(q),search(q)];
  const [count]=await sql.all<{total:number}>(`SELECT COUNT(*) AS total ${userFrom} ${where}`,args);
  const users=await sql.all<UserRow>(`${userSelect} ${userFrom} ${where} ORDER BY u.created_at DESC,u.id DESC LIMIT ? OFFSET ?`,[...args,pageSize,(page-1)*pageSize]);
  return {body:{users:users.map(publicUser),total:Number(count.total),page,pageSize}};
 },false);

 route('get',`${prefix}/users/:id`,async ctx=>{
  const {sql,req}=ctx,id=idSchema.parse(req.params.id);
  const [user]=await sql.all<UserRow>(`${userSelect} ${userFrom} WHERE u.id=?`,[id]);
  if(!user)fail(404,'User unavailable.');
  const resources=await sql.all<ResourceRow>(`${resourceSelect} ${resourceFrom} WHERE r.owner_id=? ORDER BY r.created_at,r.id`,[id]);
  const memberships=await sql.all<Omit<AdminMembership,'archived'>&{archived:number}>(`
   SELECT m.id,m.scope_id,r.name,r.kind,m.role,
    CASE WHEN ar.resource_id IS NULL AND ap.resource_id IS NULL AND ag.resource_id IS NULL THEN 0 ELSE 1 END AS archived
   ${resourceFrom} JOIN memberships m ON m.scope_id=r.id WHERE m.email=? ORDER BY r.name,r.id`,[user.email]);
  const [sessions]=user.platform_role==='admin'
   ?await sql.all<{total:number}>('SELECT COUNT(*) AS total FROM admin_sessions WHERE user_id=? AND expires>?',[id,Date.now()])
   :await sql.all<{total:number}>('SELECT COUNT(*) AS total FROM sessions WHERE user_id=? AND expires>?',[id,Date.now()]);
  const invitations=await sql.all<{id:string;name:string;role:string;expires:number|string}>(`
   SELECT i.id,r.name,i.role,i.expires FROM invitations i JOIN resources r ON r.id=i.scope_id
   WHERE i.email=? AND i.revoked=0 AND i.accepted=0 ORDER BY i.expires DESC`,[user.email]);
  const emailAvailable=await mail.available(sql);
  const approved=(await sql.all("SELECT 1 FROM admin_events WHERE user_id=? AND action='admin.user.approve' LIMIT 1",[id])).length>0;
  const canResend=emailAvailable&&(approved||await registrationMode(sql,local,emailAvailable)==='email');
  return {body:{canResend,emailAvailable,invitations:invitations.map(i=>({...i,expires:Number(i.expires)})),plans:await listPlans(sql),user:publicUser(user),resources:resources.map(publicResource),
   memberships:memberships.map(membership=>({...membership,archived:Boolean(membership.archived)})),
   sessions:Number(sessions.total),activity:await readActivity(sql,id)}};
 },false);

 route('post',`${prefix}/users/:id`,async ctx=>{
  const {actor}=ctx;
  const {sql,req}=ctx,id=idSchema.parse(req.params.id),change=userMutation.parse(req.body);
  const [account]=await sql.all<{id:string;email:string;verified:number;suspended:number;platform_role:string}>(`SELECT u.id,u.email,u.verified,u.platform_role,CASE WHEN s.user_id IS NULL THEN 0 ELSE 1 END AS suspended ${userFrom} WHERE u.id=?`,[id]);
  if(!account)fail(404,'User unavailable.');
  if(account.platform_role==='admin'&&(change.action==='suspend'||change.action==='restore'))fail(409,'The site administrator account cannot be suspended.');
  switch(change.action){
   case 'assign_plan':
    if(account.platform_role==='admin')fail(409,'Plans apply to member accounts.');
    if(!(await sql.all('SELECT id FROM plans WHERE id=?',[change.planId])).length)fail(404,'Plan unavailable.');
    await sql.run('INSERT INTO user_plans(user_id,plan_id) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET plan_id=excluded.plan_id',[id,change.planId]);
    break;
   case 'resend_invitation': {
    if(account.suspended||account.platform_role!=='member')fail(409,'This account cannot receive invitations.');
    if(!await mail.available(sql))fail(409,'Configure email delivery first.');
    const [invite]=await sql.all<{scope_id:string;role:string;expires:number|string}>(`
     SELECT scope_id,role,expires FROM invitations WHERE id=? AND email=? AND accepted=0 AND revoked=0`,
     [change.invitationId,account.email]);
    if(!invite)fail(404,'Invitation unavailable.');
    const chain=await ancestors(sql,invite.scope_id);
    if(!chain.length||chain.some(node=>node.archived))fail(409,'Restore the archived resource before resending.');
    await rateLimit(sql,`admin:invite:${id}`,12);
    const reused=Number(invite.expires)>Date.now();
    const invitationId=reused?change.invitationId:randomUUID();
    const expires=reused?Number(invite.expires):Date.now()+7*86400_000;
    if(!reused){
     await sql.run('UPDATE invitations SET revoked=1 WHERE id=?',[change.invitationId]);
     await sql.run('INSERT INTO invitations(id,scope_id,email,role,expires) VALUES(?,?,?,?,?)',
      [invitationId,invite.scope_id,account.email,invite.role,expires]);
    }
    const receipt=await queueInvitation(sql,origin,invitationId,account.email,chain[0].name,invite.role,expires);
    await log(sql,actor,'admin.user.resend_invitation',id,invite.scope_id);
    return {body:{queued:true,reused,invitationId,...receipt}};
   }
   case 'resend_activation':
   case 'approve': {
    if(account.suspended||account.verified||account.platform_role!=='member')fail(409,'Only pending, active accounts can receive an approval link.');
    const resend=change.action==='resend_activation',queued=await mail.available(sql);
    const approved=!resend||(await sql.all("SELECT 1 FROM admin_events WHERE user_id=? AND action='admin.user.approve' LIMIT 1",[id])).length>0;
    if(resend&&!queued)fail(409,'Configure email delivery first.');
    if(!approved&&await registrationMode(sql,local,queued)!=='email')fail(409,'Approve the account first.');
    await rateLimit(sql,`admin:activation:${id}`,12);
    const {token,expires,reused}=await mail.accountLink(sql,id,'verify',resend);
    await sql.run("DELETE FROM mail_outbox WHERE recipient=? AND subject IN ('Verify your OmniDocs email','Your OmniDocs registration was approved')",[account.email]);
    await log(sql,actor,`admin.user.${change.action}`,id,null);
    const activationUrl=`${origin}/#/verify/${token}`;
    const messages=templates(origin,activationUrl,undefined,undefined,undefined,expires);
    const mailId=queued?await queueMail(sql,account.email,approved?messages.approval:messages.verify,expires):undefined;
    return {body:{activationUrl,expires,queued,mailId,...(resend?{reused}:{})}};
   }
   case 'rename':
    await sql.run('UPDATE users SET name=? WHERE id=?',[change.name,id]);break;
   case 'suspend':
    if(account.suspended)fail(409,'This account is already suspended.');
    await sql.run('INSERT INTO suspended_users(user_id) VALUES(?)',[id]);
    await sql.run('DELETE FROM sessions WHERE user_id=?',[id]);break;
   case 'restore':
    if(!account.suspended)fail(409,'This account is already active.');
    await sql.run('DELETE FROM suspended_users WHERE user_id=?',[id]);break;
   case 'revoke_sessions':
    if(account.platform_role==='admin')await sql.run('DELETE FROM admin_sessions WHERE user_id=?',[id]);
    await sql.run('DELETE FROM sessions WHERE user_id=?',[id]);break;
  }
  await log(sql,actor,`admin.user.${change.action}`,id,null);
  return {};
 },false);

 route('post',`${prefix}/users/:id/memberships/:membership`,async ctx=>{
  const {actor}=ctx;
  const {sql,req}=ctx,id=idSchema.parse(req.params.id),membership=idSchema.parse(req.params.membership);
  const change=membershipMutation.parse(req.body);
  const [grant]=await sql.all<{scope_id:string}>(
   'SELECT m.scope_id FROM memberships m JOIN users u ON u.email=m.email WHERE u.id=? AND m.id=?',[id,membership]);
  if(!grant)fail(404,'Membership unavailable.');
  if(change.action==='change_role')await sql.run('UPDATE memberships SET role=? WHERE id=?',[change.role,membership]);
  else await sql.run('DELETE FROM memberships WHERE id=?',[membership]);
  await log(sql,actor,`admin.membership.${change.action}`,id,grant.scope_id);
  return {};
 },false);

 route('get',`${prefix}/resources`,async ctx=>{
  const {sql,req}=ctx,{q,page,kind,status}=resourceFilters.parse(req.query);
  const filters=["(LOWER(r.name) LIKE ? ESCAPE '!' OR LOWER(u.email) LIKE ? ESCAPE '!' OR LOWER(u.name) LIKE ? ESCAPE '!')"];
  const args:unknown[]=[search(q),search(q),search(q)];
  if(kind!=='all'){filters.push('r.kind=?');args.push(kind);}
  if(status==='active')filters.push('ar.resource_id IS NULL AND ap.resource_id IS NULL AND ag.resource_id IS NULL');
  if(status==='archived')filters.push('(ar.resource_id IS NOT NULL OR ap.resource_id IS NOT NULL OR ag.resource_id IS NOT NULL)');
  const where='WHERE '+filters.join(' AND ');
  const [count]=await sql.all<{total:number}>(`SELECT COUNT(*) AS total ${resourceFrom} ${where}`,args);
  const rows=await sql.all<ResourceRow>(`${resourceSelect} ${resourceFrom} ${where} ORDER BY r.created_at DESC,r.id DESC LIMIT ? OFFSET ?`,[...args,pageSize,(page-1)*pageSize]);
  return {body:{items:rows.map(publicResource),total:Number(count.total),page,pageSize}};
 },false);

 route('post',`${prefix}/resources/:id`,async ctx=>{
  const {actor}=ctx;
  const {sql,req}=ctx,id=idSchema.parse(req.params.id),change=resourceMutation.parse(req.body);
  const [row]=await sql.all<ResourceRow>(`${resourceSelect} ${resourceFrom} WHERE r.id=?`,[id]);
  if(!row)fail(404,'Resource unavailable.');
  if(change.action==='edit'){
   await sql.run('UPDATE resources SET name=?,description=? WHERE id=?',[change.name,change.description,id]);
  }else if(change.action==='archive'){
   if(row.archived)fail(409,'This resource is already archived.');
   await sql.run('INSERT INTO archived_resources(resource_id) VALUES(?)',[id]);
  }else{
   if(!row.archived)fail(409,'This resource is already active or its parent is archived.');
   await sql.run('DELETE FROM archived_resources WHERE resource_id=?',[id]);
  }
  await log(sql,actor,`admin.resource.${change.action}`,row.owner_id,id);
  return {};
 },false);
}
