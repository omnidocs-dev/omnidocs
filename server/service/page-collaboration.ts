import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {access,ancestors,fail,type Role,type User} from './security.ts';
import type {SQL} from './database.ts';
import {disabled} from './engineering-settings.ts';
import type {PageMember,PagePolicy,PageRole,PageNotice} from '../../shared/pages.ts';

export const collaborationSchema=[
 'CREATE TABLE IF NOT EXISTS wiki_drafts (space TEXT NOT NULL REFERENCES resources(id),writer TEXT NOT NULL REFERENCES users(id),target TEXT NOT NULL,revision TEXT NOT NULL,base INTEGER NOT NULL,content TEXT NOT NULL,updated BIGINT NOT NULL,PRIMARY KEY(space,writer,target))',
 'CREATE TABLE IF NOT EXISTS wiki_watch (page TEXT NOT NULL REFERENCES wiki_pages(id),member TEXT NOT NULL REFERENCES users(id),PRIMARY KEY(page,member))',
 'CREATE TABLE IF NOT EXISTS wiki_notices (id TEXT PRIMARY KEY,recipient TEXT NOT NULL REFERENCES users(id),page TEXT NOT NULL REFERENCES wiki_pages(id),actor TEXT NOT NULL,kind TEXT NOT NULL,thread TEXT,created BIGINT NOT NULL,seen INTEGER NOT NULL DEFAULT 0)',
 'CREATE INDEX IF NOT EXISTS notices_by_recipient ON wiki_notices(recipient,created)',
];

export function inheritedRole(policy:PagePolicy,role:PageRole,email:string):PageRole{
 if(role==='owner'||role==='none')return role;
 return policy.rules.find(item=>item.email===email)?.role??(policy.inherit?role:'none');
}

export async function policies(sql:SQL,page:string){
 const rows=await sql.all<{policy:string;archived:number}>(`WITH RECURSIVE branch(id,parent,policy,archived) AS (
  SELECT id,parent,policy,archived FROM wiki_pages WHERE id=?
  UNION ALL SELECT p.id,p.parent,p.policy,p.archived FROM wiki_pages p JOIN branch b ON b.parent=p.id
 ) SELECT policy,archived FROM branch`,[page]);
 // A blocked ancestor always excludes the whole branch, regardless of child overrides.
 return rows.map(row=>({archived:!!row.archived,policy:JSON.parse(row.policy) as PagePolicy}));
}
function visible(branch:Awaited<ReturnType<typeof policies>>,email:string,owner:boolean){
 return branch.every(p=>!p.archived&&inheritedRole(p.policy,owner?'owner':'viewer',email)!=='none');
}

export async function pageMembers(sql:SQL,space:string,page:string|null):Promise<PageMember[]>{
 const scopes=await ancestors(sql,space);
 const owners=new Set(scopes.map(s=>s.owner_id));
 const members=await sql.all<PageMember&{email:string}>(`SELECT DISTINCT u.id,u.name,u.email FROM users u
  JOIN resources r ON r.owner_id=u.id OR EXISTS(SELECT 1 FROM memberships m WHERE m.scope_id=r.id AND m.email=u.email)
  WHERE r.id IN (${scopes.map(()=>'?').join(',')}) AND u.verified=1 AND NOT EXISTS(SELECT 1 FROM suspended_users s WHERE s.user_id=u.id)
  ORDER BY u.name`,scopes.map(s=>s.id));
 const branch=page?await policies(sql,page):[];
 return members.filter(m=>visible(branch,m.email,owners.has(m.id))).map(({id,name})=>({id,name}));
}

export async function watch(sql:SQL,page:string,user:string,enabled:boolean){
 if(enabled)await sql.run('INSERT INTO wiki_watch(page,member) VALUES(?,?) ON CONFLICT(page,member) DO NOTHING',[page,user]);
 else await sql.run('DELETE FROM wiki_watch WHERE page=? AND member=?',[page,user]);
}

export async function notify(sql:SQL,space:string,page:string,actor:User,kind:PageNotice['kind'],mentions:Set<string>,thread?:string){
 const watchers=new Set((await sql.all<{member:string}>('SELECT member FROM wiki_watch WHERE page=?',[page])).map(r=>r.member));
 if(mentions.size||watchers.size){
  for(const person of await pageMembers(sql,space,page)){
   if(person.id===actor.id||!mentions.has(person.id)&&!watchers.has(person.id))continue;
   await sql.run('INSERT INTO wiki_notices(id,recipient,page,actor,kind,thread,created) VALUES(?,?,?,?,?,?,?)',
    [randomUUID(),person.id,page,actor.name,mentions.has(person.id)?'mention':kind,thread??null,Date.now()]);
  }
 }
}

export async function inbox(sql:SQL,user?:User){
 if(!user?.verified)fail(401,'Sign in to continue.');
 const rows=await sql.all<PageNotice>(`SELECT n.id,n.page,n.actor,n.kind,n.thread,n.created,n.seen,p.title,p.space_id AS space
  FROM wiki_notices n JOIN wiki_pages p ON n.page=p.id WHERE n.recipient=? ORDER BY n.created DESC LIMIT 100`,[user.id]);
 const roles=new Map<string,Role|null>(),allowed=new Map<string,boolean>();
 const result:(PageNotice&{repo?:string})[]=[];
 for(const item of rows){
  if(!roles.has(item.space))roles.set(item.space,(await access(sql,user,item.space)).role);
  const role=roles.get(item.space);
  if(!role)continue;
  if(!allowed.has(item.page))allowed.set(item.page,visible(await policies(sql,item.page),user.email,role==='owner'));
  if(allowed.get(item.page))result.push(item);
 }
 if(!disabled('repo')){
  const updates=await sql.all<{id:string;space:string;title:string;created:number;seen:number;repo:string}>(`SELECT n.id,n.repo,n.created,n.seen,g.space,r.name AS title
   FROM git_notices n JOIN git_indexes g ON g.id=n.repo JOIN resources r ON r.id=g.space
   WHERE n.recipient=? AND r.owner_id=? ORDER BY n.created DESC LIMIT 100`,[user.id,user.id]);
  for(const u of updates)if((await access(sql,user,u.space)).role==='owner')
   result.push({...u,page:'',actor:'GitLab',kind:'code',thread:u.repo});
 }
 return result.sort((a,b)=>Number(b.created)-Number(a.created)).slice(0,100);
}

export async function clearDraft(sql:SQL,space:string,writer:string,target:string,revision:unknown){
 if(!revision)return;
 const rows=await sql.all('DELETE FROM wiki_drafts WHERE space=? AND writer=? AND target=? AND revision=? RETURNING target',[space,writer,target,z.string().uuid().parse(revision)]);
 if(!rows.length)fail(409,'Your draft changed in another tab. Copy your edits before reloading.');
}
