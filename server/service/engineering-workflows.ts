import {archiveRecord,trim} from './retention.ts';
import {recordEvent} from './activity.ts';
import {disabled,requireModule} from './engineering-settings.ts';
import {randomUUID} from 'node:crypto';
import type {SQL} from './database.ts';
import {access,ancestors,fail,requireAccess,type User} from './security.ts';
import {pageMembers,policies,inheritedRole} from './page-collaboration.ts';
import {canWrite,type PageRole} from '../../shared/pages.ts';
import {recordInput,type Entry} from '../../shared/engineering.ts';

export async function directory(sql:SQL,space:string,user:User){
 const org=(await ancestors(sql,space)).find(n=>n.kind==='organization');
 if(!org)return;
 const {role}=await access(sql,user,org.id);
 if(!role)return;
 const rows=await sql.all<{payload:string}>('SELECT payload FROM engineering_records WHERE space=? ORDER BY id',[org.id]);
 return {org:org.id,name:org.name,manage:role==='owner',teams:rows.map(r=>JSON.parse(r.payload) as Entry)};
}
export async function saveTeam(sql:SQL,org:string,user:User|undefined,body:unknown){
 requireModule('team');
 await requireAccess(sql,user,org,'owner');
 if(!user||!(await sql.all("SELECT id FROM resources WHERE id=? AND kind='organization'",[org])).length)fail(404,'Organization unavailable.');
 const team=recordInput.parse(body);
 if(team.kind!=='team'||team.links.length||team.fields['Directory ID'])fail(400,'Use a standalone team definition.');
 const id=team.id??randomUUID();
 const entry={...team,id,revision:team.revision+1,author:user.email,updated:Date.now(),versions:[]};
 if(team.id){
  await archiveRecord(sql,org,id,team.revision);
  const changed=await sql.all('UPDATE engineering_records SET revision=?,payload=? WHERE space=? AND id=? AND revision=? RETURNING id',[entry.revision,JSON.stringify(entry),org,id,team.revision]);
  if(!changed.length)fail(409,'Team changed. Refresh first.');
 }else{
  if(team.revision!==0)fail(400,'Invalid revision.');
  await sql.run('INSERT INTO engineering_records(space,id,revision,payload) VALUES(?,?,?,?)',[org,id,1,JSON.stringify(entry)]);
 }
 await recordEvent(sql,user.id,team.id?'catalog.team.update':'catalog.team.create',org,entry.updated,{target:id,revision:entry.revision,title:entry.name});
 if(team.id)await trim(sql,org,'catalog',id);
 return entry;
}

export async function requireReviewer(sql:SQL,space:string,page:string,email:string){
 const [person]=await sql.all<User>('SELECT id,email,name,verified FROM users WHERE email=? AND verified=1 AND NOT EXISTS (SELECT 1 FROM suspended_users s WHERE s.user_id=users.id)',[email.toLowerCase()]);
 const {role}=await access(sql,person,space);
 if(!role||!canWrite(role)||!(await pageMembers(sql,space,page)).some(p=>p.id===person.id))fail(422,'Choose a reviewer who can edit this page.');
 let effective:PageRole=role;
 for(const p of (await policies(sql,page)).reverse())effective=inheritedRole(p.policy,effective,person.email);
 if(!canWrite(effective))fail(422,'Choose a reviewer who can edit this page.');
}

export async function reviewNotice(sql:SQL,space:string,entry:Entry,kind:'review'|'due'|'changes'|'approved',actor:string,recipient?:string){
 const page=entry.links[0]?.split('/pages/')[1]?.split('/')[0];
 const email=(recipient??entry.fields.Reviewer)?.toLowerCase();
 if(!page||!email)return;
 const [person]=await sql.all<{id:string}>('SELECT id FROM users WHERE email=? AND verified=1',[email]);
 if(!person||!(await pageMembers(sql,space,page)).some(p=>p.id===person.id))return;
 const id=kind==='due'?entry.id:randomUUID();
 await sql.run('INSERT INTO wiki_notices(id,recipient,page,actor,kind,thread,created,seen) VALUES(?,?,?,?,?,?,?,0) ON CONFLICT(id) DO NOTHING',[id,person.id,page,actor,kind,entry.id,Date.now()]);
}
export async function remindReviews(sql:SQL,now=new Date()){
 if(disabled('review'))return;
 const today=now.toISOString().slice(0,10);
 const rows=await sql.all<{space:string;payload:string}>("SELECT space,payload FROM engineering_records WHERE payload LIKE ?",['%"kind":"review"%']);
 for(const row of rows){
  const entry:Entry=JSON.parse(row.payload);
  if(entry.kind==='review'&&entry.fields.Status!=='Deprecated'&&entry.fields['Next review']&&entry.fields['Next review']<=today)
   await reviewNotice(sql,row.space,entry,'due','OmniDocs');
 }
}

export async function validateLearners(sql:SQL,space:string,emails:string[],pages:Set<string>){
 if(!emails.length)return;
 if(emails.length>200)fail(422,'Assign at most 200 learners per path.');
 const members=new Set((await pageMembers(sql,space,null)).map(p=>p.id));
 const learners=await sql.all<{id:string;email:string}>('SELECT id,email FROM users WHERE email IN ('+emails.map(()=>'?').join(',')+')',emails);
 if(learners.length!==emails.length||learners.some(u=>!members.has(u.id)))fail(422,'Assign verified space members only.');
 for(const page of pages){
  const allowed=new Set((await pageMembers(sql,space,page)).map(p=>p.id));
  if(learners.some(u=>!allowed.has(u.id)))fail(422,'Every learner must have access to every step.');
 }
}
