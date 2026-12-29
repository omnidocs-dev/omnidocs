import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {ancestors,requireAccess,fail,type User} from './security.ts';
import type {SQL} from './database.ts';
import {owner,type IntegrationRoute} from './connections.ts';

const day=86400000;
export async function recordEvent(sql:SQL,user:string|null,action:string,resource:string,at=Date.now(),version?:{target:string;revision:number;title:string}){
 const id=randomUUID();
 await sql.run('INSERT INTO audit_events(id,user_id,action,resource_id,created_at) VALUES(?,?,?,?,?)',[id,user,action,resource,at]);
 if(version)await sql.run('INSERT INTO revision_events(event,target,revision,title) VALUES(?,?,?,?)',[id,version.target,version.revision,version.title]);
}

// Global sign-ins must never be broadcast to every customer of a shared account.
export async function recordLogin(sql:SQL,user:User,method:'password'|'sso',sessionHash?:string,organization?:string){
 if(organization)return recordEvent(sql,user.id,'login.'+method+(sessionHash?'.success':'.failed'),organization);
 const orgs=await sql.all<{org:string}>(`SELECT DISTINCT COALESCE(g.id,p.id,r.id) AS org FROM resources r
  LEFT JOIN resources p ON p.id=r.parent_id LEFT JOIN resources g ON g.id=p.parent_id
  WHERE (r.owner_id=? OR EXISTS (SELECT 1 FROM memberships m WHERE m.scope_id=r.id AND m.email=?))
  AND NOT EXISTS (SELECT 1 FROM archived_resources a WHERE a.resource_id IN (r.id,p.id,g.id)) LIMIT 2`,[user.id,user.email]);
 if(orgs.length===1)return recordEvent(sql,user.id,'login.'+method+(sessionHash?'.success':'.failed'),orgs[0].org);
 if(orgs.length>1&&sessionHash)await sql.run('INSERT INTO pending_login_scope(session_hash,method,started) VALUES(?,?,?)',[sessionHash,method,Date.now()]);
}

export async function pulse(sql:SQL,user:User|undefined,session:string,id:string,now=Date.now()){
 await requireAccess(sql,user,id);
 const org=(await ancestors(sql,id)).at(-1);
 if(!org||org.kind!=='organization')fail(404,'Organization unavailable.');
 const [pending]=await sql.all<{method:string;started:number}>('SELECT method,started FROM pending_login_scope WHERE session_hash=?',[session]);
 if(pending){
  await sql.run('DELETE FROM pending_login_scope WHERE session_hash=?',[session]);
  if(now-Number(pending.started)<900000)await recordEvent(sql,user!.id,'login.'+pending.method+'.success',org.id,Number(pending.started));
 }
 // Concurrent tabs share a clock. Discard gaps instead of counting sleep or lost connections.
 await sql.run(`INSERT INTO organization_usage(organization,member,day_start,last_seen,active_ms) VALUES(?,?,?,?,0)
 ON CONFLICT(organization,day_start,member) DO UPDATE SET
 active_ms=organization_usage.active_ms+CASE WHEN excluded.last_seen-organization_usage.last_seen BETWEEN 1 AND 45000
 THEN excluded.last_seen-organization_usage.last_seen ELSE 0 END,last_seen=excluded.last_seen
 WHERE excluded.last_seen>organization_usage.last_seen`,[org.id,user!.id,Math.floor(now/day)*day,now]);
}

const scope=`WITH scope AS (
 SELECT r.id,r.name,r.owner_id,r.kind,p.name AS parent FROM resources r
 LEFT JOIN resources p ON p.id=r.parent_id WHERE r.id=? OR r.parent_id=? OR p.parent_id=?
)`;
const events=scope+`, events AS (
 SELECT a.id,a.user_id AS member,a.action,a.created_at AS at,s.name AS location,
 CASE WHEN s.kind='space' THEN s.parent ELSE NULL END AS project,b.title,b.revision,
 CASE WHEN s.kind='space' THEN s.id END AS space,b.target
 FROM audit_events a JOIN scope s ON s.id=a.resource_id LEFT JOIN revision_events b ON b.event=a.id
 WHERE a.action LIKE 'login.%' OR a.action LIKE 'catalog.%' OR a.action LIKE 'architecture.%' OR a.action IN ('workspace.import','resource.create','invitation.create','invitation.accept','membership.revoke','share.create','share.revoke')
 UNION ALL SELECT a.id,a.user_id,a.action,a.created_at,s.name,s.parent,COALESCE(b.title,w.title),b.revision,s.id,w.id
 FROM scope s JOIN wiki_pages w ON w.space_id=s.id JOIN audit_events a ON a.resource_id=w.id LEFT JOIN revision_events b ON b.event=a.id WHERE a.action LIKE 'page.%'
 UNION ALL SELECT v.id,v.author_id,CASE WHEN v.presentation=1 THEN 'architecture.layout' ELSE 'architecture.publish' END,v.created_at,s.name,s.parent,v.title,v.version,s.id,v.id
 FROM scope s JOIN space_versions v ON v.space_id=s.id WHERE v.author_id IS NOT NULL
 UNION ALL SELECT e.id,e.actor_id,'review.'||e.action,e.created_at,s.name,s.parent,p.title,NULL,s.id,p.id
 FROM scope s JOIN space_proposals p ON p.space_id=s.id JOIN space_history_events e ON e.proposal_id=p.id
)`;

export function registerActivity(route:IntegrationRoute){
 route('get','/api/organizations/:id/activity',async({sql,req,user})=>{
  const id=String(req.params.id);
  await owner(sql,user,id,'organization');
  const {days,member,tab,offset}=z.object({days:z.coerce.number().int().min(1).max(90).default(7),member:z.string().uuid().optional(),
   tab:z.enum(['logins','changes']).default('logins'),offset:z.coerce.number().int().min(0).max(1000000).default(0)}).parse(req.query);
  const now=Date.now(),since=(Math.floor(now/day)-days+1)*day,ids=[id,id,id];
  const people=await sql.all<{id:string;name:string;email:string;seen:number;duration:number}>(scope+` SELECT DISTINCT u.id,u.name,u.email,
    COALESCE(t.seen,0) AS seen,COALESCE(t.duration,0) AS duration FROM users u
    LEFT JOIN (SELECT member,MAX(last_seen) AS seen,SUM(active_ms) AS duration FROM organization_usage WHERE organization=? AND day_start>=? GROUP BY member) t ON t.member=u.id
    WHERE u.id IN (SELECT owner_id FROM scope) OR u.email IN (SELECT m.email FROM memberships m JOIN scope s ON s.id=m.scope_id)
    ORDER BY u.name,u.id`,[...ids,id,since]);
  const counts=await sql.all<{member:string;success:number;failed:number;changes:number}>(events+`
    SELECT member,SUM(CASE WHEN action LIKE 'login.%.success' THEN 1 ELSE 0 END) AS success,
    SUM(CASE WHEN action LIKE 'login.%.failed' THEN 1 ELSE 0 END) AS failed,
    SUM(CASE WHEN action NOT LIKE 'login.%' THEN 1 ELSE 0 END) AS changes FROM events WHERE at>=? GROUP BY member`,[...ids,since]);
  const byId=new Map(counts.map(c=>[c.member,c]));
  const rows=await sql.all<{at:number;id:string;member:string|null;action:string;location:string;project:string|null;title:string|null;revision:number|string|null;space:string|null;target:string|null;name:string|null;email:string|null}>(events+` SELECT e.*,u.name,u.email FROM events e LEFT JOIN users u ON u.id=e.member
   WHERE at>=? AND action ${tab==='changes'?'NOT ':''}LIKE 'login.%' ${member?'AND e.member=?':''}
   ORDER BY at DESC,e.id DESC LIMIT 51 OFFSET ?`,[...ids,since,...(member?[member]:[]),offset]);
  return {body:{since,now,more:rows.length>50,events:rows.slice(0,50).map(r=>({...r,at:Number(r.at)})),
   members:people.map(p=>{const c=byId.get(p.id);return {...p,seen:Number(p.seen),online:now-Number(p.seen)<75000,duration:Number(p.duration),
    success:Number(c?.success||0),failed:Number(c?.failed||0),changes:Number(c?.changes||0)};}),
   totals:counts.reduce((sum,c)=>({success:sum.success+Number(c.success),failed:sum.failed+Number(c.failed),changes:sum.changes+Number(c.changes)}),{success:0,failed:0,changes:0})}};
 });
}
