import type {Dashboard,DashboardItem} from '../../shared/dashboard.ts';
import {canWrite,pageUrl,type PageRole} from '../../shared/pages.ts';
import type {SQL} from './database.ts';
import {access,type Resource,type User} from './security.ts';
import {inheritedRole} from './page-collaboration.ts';

export function reachable(sql:SQL,user:User){
 return sql.all<Resource>(`WITH RECURSIVE reachable(id) AS (
  SELECT id FROM resources WHERE owner_id=?
  UNION SELECT scope_id FROM memberships WHERE email=?
  UNION SELECT r.id FROM resources r JOIN reachable p ON p.id=r.parent_id
 ) SELECT r.* FROM resources r JOIN reachable v ON v.id=r.id`,[user.id,user.email]);
}

type Page={id:string;parent:string|null;title:string;policy:string;created:number;author:string;watcher:string|null};
const day=86400000;
export async function dashboard(sql:SQL,user:User,offset:number):Promise<Dashboard>{
 const start=Math.floor((Date.now()-offset*60000)/day)*day+offset*60000-6*day;
 const days=Array.from({length:7},(_,i)=>({start:start+i*day,pages:0,models:0}));
 const recent:DashboardItem[]=[],drafts:DashboardItem[]=[],reviews:DashboardItem[]=[],watching:DashboardItem[]=[];
 for(const space of await reachable(sql,user)){
  if(space.kind!=='space')continue;
  const {role}=await access(sql,user,space.id);
  if(!role)continue;
  const home='#/space/'+space.id;
  const rows=await sql.all<Page>(`SELECT p.id,p.parent,p.title,p.policy,v.created,v.author,w.member AS watcher
   FROM wiki_pages p JOIN wiki_versions v ON v.page=p.id AND v.version=p.version
   LEFT JOIN wiki_watch w ON w.page=p.id AND w.member=?
   WHERE p.space_id=? AND p.archived=0`,[user.id,space.id]);
  const children=new Map<string|null,Page[]>(),visible=new Map<string,{title:string;role:PageRole}>();
  for(const row of rows){
   if(!children.has(row.parent))children.set(row.parent,[]);
   children.get(row.parent)!.push(row);
  }
  // Start at roots so hidden and archived branches cannot contribute to any feed or count.
  function visit(parent:string|null,inherited:PageRole){
   for(const row of children.get(parent)??[]){
    const effective=inheritedRole(JSON.parse(row.policy),inherited,user.email);
    if(effective==='none')continue;
    visible.set(row.id,{title:row.title,role:effective});
    const item:DashboardItem={kind:'page',space:space.name,title:row.title,actor:row.author,updated:Number(row.created),href:pageUrl(space.id,row.id)};
    recent.push(item);
    if(row.watcher)watching.push(item);
    visit(row.id,effective);
   }
  }
  visit(null,role);
  for(const row of await sql.all<{page:string;created:number}>(`SELECT v.page,v.created FROM wiki_versions v
   JOIN wiki_pages p ON p.id=v.page WHERE p.space_id=? AND v.created>=?`,[space.id,start])){
   const bucket=days[Math.floor((Number(row.created)-start)/day)];
   if(bucket&&visible.has(row.page))bucket.pages++;
  }
  const versions=await sql.all<{title:string;author:string;created_at:number}>(`SELECT title,author,created_at FROM space_versions
   WHERE space_id=? AND author_id IS NOT NULL AND presentation=0
   AND (created_at>=? OR version=(SELECT MAX(version) FROM space_versions WHERE space_id=? AND author_id IS NOT NULL AND presentation=0))
   ORDER BY version DESC`,[space.id,start,space.id]);
  if(versions.length){
   const latest=versions[0];
   recent.push({kind:'model',space:space.name,title:latest.title,actor:latest.author,updated:Number(latest.created_at),href:home});
   for(const version of versions){
    const bucket=days[Math.floor((Number(version.created_at)-start)/day)];
    if(bucket)bucket.models++;
   }
  }
  for(const row of await sql.all<{target:string;updated:number}>('SELECT target,updated FROM wiki_drafts WHERE space=? AND writer=?',[space.id,user.id])){
   const fresh=row.target.startsWith('new-'),root=row.target==='new-root';
   const page=visible.get(fresh?row.target.slice(4):row.target);
   if(!canWrite(root?role:page?.role??'none'))continue;
   const title=fresh?(page?'New page in '+page.title:'New page'):page!.title;
   drafts.push({kind:'draft',space:space.name,title,updated:Number(row.updated),href:pageUrl(space.id,fresh?'new/'+row.target.slice(4):row.target+'/edit')});
  }
  for(const row of await sql.all<{page:string;thread:string;actor:string;created:number}>(`SELECT n.page,n.thread,n.actor,n.created FROM wiki_notices n
   JOIN wiki_pages p ON n.page=p.id WHERE p.space_id=? AND n.recipient=? AND n.kind='review' AND n.thread IS NOT NULL`,[space.id,user.id])){
   const page=visible.get(row.page);
   if(page)reviews.push({kind:'review',space:space.name,title:page.title,actor:row.actor,updated:Number(row.created),href:home+'/knowledge/work/'+encodeURIComponent(row.thread)});
  }
  if(role==='owner'||role==='editor'&&(await sql.all('SELECT 1 FROM space_reviewers WHERE space_id=? AND email=?',[space.id,user.email])).length){
   for(const row of await sql.all<{id:string;title:string;author:string;created_at:number}>(`SELECT id,title,author,created_at FROM space_proposals
    WHERE space_id=? AND state='pending' AND author_id<>?`,[space.id,user.id])){
    reviews.push({kind:'proposal',space:space.name,title:row.title,actor:row.author,updated:Number(row.created_at),href:home+'/proposal/'+row.id});
   }
  }
 }
 function feed(items:DashboardItem[]){
  return {total:items.length,items:items.sort((a,b)=>b.updated-a.updated||a.href.localeCompare(b.href)).slice(0,30)};
 }
 return {days,feeds:{recent:feed(recent),watching:feed(watching),drafts:feed(drafts),reviews:feed(reviews)}};
}
