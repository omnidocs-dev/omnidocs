import {timeline} from './time-machine.ts';
import {catalogHistory} from './catalog-history.ts';
import {trim,pin,pins,pinInput} from './retention.ts';
import {recordEvent} from './activity.ts';
import {knowledge} from '../../shared/knowledge.ts';
import {disabled} from './engineering-settings.ts';
import {architectureReview} from '../../shared/architecture-review.ts';
import {saveTeam,directory} from './engineering-workflows.ts';
import {availableSources,preview} from './engineering-sources.ts';
import {jiraKey,jiraSite} from '../../shared/jira.ts';
import {assistant,published} from './knowledge-integrations.ts';
import {snapshot,updates,acceptSteps,liveSchema} from './live-pages.ts';
import {categories,apiOperations,type ReferenceEntry} from '../../shared/reference.ts';
import {compileModel,type SourceFile} from '../../shared/model.ts';
import {engineering,visibleRelease} from './engineering.ts';
import {pageUrl,modelUrl} from '../../shared/pages.ts';
import {collaborationSchema,watch,notify,pageMembers,clearDraft,inheritedRole,inbox} from './page-collaboration.ts';
import {draftKey} from '../../shared/pages.ts';
import {randomUUID} from 'node:crypto';
import type {Request} from 'express';
import {getSchema} from '@tiptap/core';
import {z} from 'zod';
import {pageExtensions} from '../../shared/page-schema.ts';
import {canWrite,type PageItem,type PagePolicy,type PageRole} from '../../shared/pages.ts';
import {rateLimit,fail,requireAccess,type User} from './security.ts';
import type {SQL} from './database.ts';

export const pageSchema=[
 'CREATE TABLE IF NOT EXISTS wiki_pages (id TEXT PRIMARY KEY,space_id TEXT NOT NULL REFERENCES resources(id),parent TEXT REFERENCES wiki_pages(id),title TEXT NOT NULL,version INTEGER NOT NULL,policy TEXT NOT NULL,refs TEXT NOT NULL,archived INTEGER NOT NULL DEFAULT 0,created BIGINT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS pages_by_space ON wiki_pages(space_id,created)',
 'CREATE TABLE IF NOT EXISTS wiki_versions (page TEXT NOT NULL REFERENCES wiki_pages(id),version INTEGER NOT NULL,content TEXT NOT NULL,title TEXT NOT NULL,author TEXT NOT NULL,created BIGINT NOT NULL,PRIMARY KEY(page,version))',
 'CREATE TABLE IF NOT EXISTS wiki_comments (id TEXT PRIMARY KEY,page TEXT NOT NULL REFERENCES wiki_pages(id),version INTEGER NOT NULL,author TEXT NOT NULL,body TEXT NOT NULL,anchor TEXT,reply TEXT,resolved INTEGER NOT NULL DEFAULT 0,created BIGINT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS comments_by_page ON wiki_comments(page,created)',
 ...collaborationSchema,...liveSchema,
];
const schema=getSchema(pageExtensions());
const uuid=z.string().uuid();
const policySchema=z.object({inherit:z.boolean(),rules:z.array(z.object({email:z.string().trim().toLowerCase().email(),role:z.enum(['viewer','commenter','editor','none'])})).max(500)});
const defaults:PagePolicy={inherit:true,rules:[]};
type Context={sql:SQL;user:User|undefined;req:Request};
type Route=(method:'get'|'post',url:string,handler:(ctx:Context)=>Promise<{body?:unknown;status?:number;afterCommit?:()=>Promise<void>}>)=>void;
type Row={updated:number;id:string;parent:string|null;title:string;version:number;refs:string;policy:string;archived:number};

async function tree({sql,user,req}:Context,external=false){
 const space=uuid.parse(req.params.id);
 const {role}=await requireAccess(sql,user,space);
 if(!user||!role||!(await sql.all("SELECT 1 FROM resources WHERE id=? AND kind='space'",[space])).length)fail(404,'Space unavailable.');
 const rows=await sql.all<Row>('SELECT p.id,p.parent,p.title,p.version,p.refs,p.policy,p.archived,v.created AS updated FROM wiki_pages p JOIN wiki_versions v ON p.id=v.page AND p.version=v.version WHERE p.space_id=? ORDER BY p.created,p.id',[space]);
 const children=new Map<string|null,Row[]>();
 for(const row of rows){
  if(!children.has(row.parent))children.set(row.parent,[]);
  children.get(row.parent)!.push(row);
 }
 const pages=new Map<string,PageItem>();
 function visit(parent:string|null,inherited:PageRole,archived:boolean){
  for(const row of children.get(parent)??[]){
   const policy:PagePolicy=JSON.parse(row.policy);
   if(external&&(!policy.inherit||policy.rules.length||process.env.OMNIDOCS_AI_EXCLUDE_PAGES?.split(',').some(v=>v.trim()===row.id)))continue;
   const effective=inheritedRole(policy,inherited,user!.email);
   const hidden=archived||!!row.archived;
   if(effective==='none'||hidden&&role!=='owner')continue;
   const {id,title,version}=row;
   pages.set(id,{id,title,version,parent,updated:Number(row.updated),archived:hidden,role:effective,refs:JSON.parse(row.refs),...(role==='owner'?{policy}:{})});
   visit(id,effective,hidden);
  }
 }
 visit(null,role,false);
 const get=(id:unknown)=>{
  const page=pages.get(uuid.parse(id));
  if(!page)fail(404,'Page unavailable.');
  return page;
 };
 return {space,user,role,pages,get};
}

function documentData(input:unknown,space:string,origin:string,draft=false){
 const mentions=new Set<string>();
 const refs=new Set<string>();
 try{
  const doc=schema.nodeFromJSON(input);
  doc.check();
  if(doc.type!==schema.topNodeType)throw Error();
  doc.descendants(node=>{
   for(const [key,value] of Object.entries(node.attrs)){
    if(value==null)continue;
    if(key==='colwidth'){
     if(!Array.isArray(value)||value.length>100||value.some(n=>!Number.isInteger(n)||n<1||n>5000))throw Error();
    }else if(['colspan','rowspan','level','start','height','width'].includes(key)){
     if(!['string','number'].includes(typeof value)||!Number.isInteger(Number(value))||Number(value)<(key.endsWith('span')?1:0)||Number(value)>(key.endsWith('span')?100:10000))throw Error();
    }else if(typeof value!=='string'&&typeof value!=='boolean')throw Error();
   }
   if(node.type.name==='reference')z.enum(categories).parse(node.attrs.category);
   if(node.type.name==='jiraIssue'){
    const key=z.string().regex(jiraKey).parse(node.attrs.key);
    const site=z.string().min(1).max(512).parse(node.attrs.site);
    if(jiraSite(site)!==site)throw Error();
    refs.add(site+'/browse/'+key);
   }
   if(node.type.name==='diagram'){
    const id=z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/).parse(node.attrs.id);
    refs.add(modelUrl(space,'view',id));
   }
   if(node.type.name==='mention'){
    mentions.add(uuid.parse(node.attrs.id));
    z.string().min(1).max(200).parse(node.attrs.label);
   }
   if(node.type.name==='heading'&&(!Number.isInteger(node.attrs.level)||node.attrs.level<1||node.attrs.level>6))throw Error();
   if(node.type.name==='image'&&!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(node.attrs.src))throw Error();
   for(const mark of node.marks){
    if(mark.type.name!=='link')continue;
    let href=mark.attrs.href;
    if(typeof href!=='string'||href.length>2048||!/^(https?:\/\/|mailto:|#\/space\/)/i.test(href)||/[\s\\]/.test(href))throw Error();
    if(href.startsWith(origin+'/#/space/'))href=href.slice(origin.length+1);
    Object.assign(mark.attrs,{href,target:null,rel:'noopener noreferrer',class:null,title:null});
    if(href.startsWith('#/space/'+space+'/'))refs.add(href);
   }
  });
  const title=doc.firstChild?.textContent.trim();
  if(!draft&&(doc.firstChild?.type.name!=='heading'||doc.firstChild.attrs.level!==1||!title||title.length>200))
   return null;
  return {title:title??'',mentions,content:JSON.stringify(doc.toJSON()),refs:JSON.stringify([...refs])};
 }catch{fail(422,'Invalid document. Use web links and embedded PNG, JPEG, GIF or WebP images.');}
}
async function versionContent(sql:SQL,id:string,version:number){
 const [row]=await sql.all<{content:string}>('SELECT content FROM wiki_versions WHERE page=? AND version=?',[id,version]);
 if(!row)fail(404,'Version unavailable.');
 return JSON.parse(row.content);
}

export function registerPages(route:Route,origin:string,loadFiles:(sql:SQL,space:string)=>Promise<SourceFile[]>){
 const base='/api/spaces/:id/pages',one=base+'/:page';
 async function readDocuments(sql:SQL,pages:Map<string,PageItem>,read:(id:string,doc:ReturnType<typeof schema.nodeFromJSON>)=>void){
  const visible=[...pages.values()].filter(p=>!p.archived);
  for(let i=0;i<visible.length;i+=40){
   const ids=visible.slice(i,i+40).map(p=>p.id);
   const rows=await sql.all<{id:string;content:string}>(`SELECT p.id,v.content FROM wiki_pages p JOIN wiki_versions v ON p.id=v.page AND p.version=v.version WHERE p.id IN (${ids.map(()=>'?').join(',')})`,ids);
   for(const row of rows){
    const doc=schema.nodeFromJSON(JSON.parse(row.content));
    read(row.id,doc);
   }
  }
 }
 route('get',one+'/backlinks',async ctx=>{
  const {space,get,pages}=await tree(ctx),target=pageUrl(space,get(ctx.req.params.page).id);
  const related=new Map([...pages].filter(([,p])=>p.refs.includes(target)));
  const excerpts:Record<string,string>={};
  await readDocuments(ctx.sql,related,(id,doc)=>{
   doc.descendants((node,pos)=>{
    if(excerpts[id])return false;
    if(node.marks.some(mark=>mark.type.name==='link'&&mark.attrs.href===target)){
     excerpts[id]=doc.textBetween(Math.max(0,pos-60),Math.min(doc.content.size,pos+100),' ');
    }
   });
  });
  return {body:excerpts};
 });
 route('get','/api/spaces/:id/library',async ctx=>{
  const {pages,space}=await tree(ctx);
  const entries:ReferenceEntry[]=[];
  await readDocuments(ctx.sql,pages,(id,doc)=>{
   const tag=doc.maybeChild(1);
   if(tag?.type.name==='reference'){
    const category=tag.attrs.category;
    entries.push(category==='API reference'
     ?{id,category,version:pages.get(id)!.version,operations:apiOperations(doc.toJSON(),space)}
     :{id,category});
   }
  });
  return {body:entries};
 });
 route('get','/api/organizations/:id/teams',async ctx=>{
  const id=uuid.parse(ctx.req.params.id);
  await requireAccess(ctx.sql,ctx.user,id);
  const org=await directory(ctx.sql,id,ctx.user!);
  if(!org||org.org!==id)fail(404,'Organization unavailable.');
  return {body:{...org,manage:org.manage&&!disabled('team')}};
 });
 route('post','/api/organizations/:id/teams',async ctx=>({body:await saveTeam(ctx.sql,uuid.parse(ctx.req.params.id),ctx.user,ctx.req.body)}));
 route('get','/api/spaces/:id/timeline',async ctx=>{
  const scope=await tree(ctx);
  const at=z.coerce.number().int().positive().optional().parse(ctx.req.query.at);
  if(disabled('*'))return {body:await timeline(ctx.sql,scope.space,scope.pages,[],()=>false,at)};
  const {board,graph}=await engineering(ctx.sql,scope,await loadFiles(ctx.sql,scope.space));
  return {body:await timeline(ctx.sql,scope.space,scope.pages,board.entries,url=>graph.index.has(url),at)};
 });
 const work='/api/spaces/:id/engineering';
 for(const method of ['get','post'] as const){
  route(method,'/api/organizations/:id/teams/:record/history',async ctx=>{
   const org=uuid.parse(ctx.req.params.id),id=uuid.parse(ctx.req.params.record);
   await requireAccess(ctx.sql,ctx.user,org);
   const dir=await directory(ctx.sql,org,ctx.user!);
   const current=dir?.teams.find(t=>t.id===id);
   if(!dir||dir.org!==org||!current)fail(404,'Team unavailable.');
   return catalogHistory(ctx.sql,org,current,dir.manage,()=>false,
    record=>saveTeam(ctx.sql,org,ctx.user,record),ctx.req.query.revision,method==='post'?ctx.req.body:undefined);
  });
  route(method,work+'/:record/history',async ctx=>{
   const scope=await tree(ctx),id=uuid.parse(ctx.req.params.record);
   const files=await loadFiles(ctx.sql,scope.space);
   const {board,graph}=await engineering(ctx.sql,scope,files);
   const current=board.entries.find(e=>e.id===id);
   if(!current)fail(404,'Record unavailable.');
   return catalogHistory(ctx.sql,scope.space,current,scope.role==='owner',link=>graph.index.has(link),
    record=>engineering(ctx.sql,scope,files,record,undefined,undefined,true),ctx.req.query.revision,method==='post'?ctx.req.body:undefined);
  });
 }
 route('get',work+'/latest-release',async ctx=>{
  const scope=await tree(ctx);
  return {body:disabled('release')?{disabled:true}:{release:await visibleRelease(ctx.sql,scope)}};
 });
 route('get',work+'/wireframes/:record/versions',async ctx=>{
  const scope=await tree(ctx),id=uuid.parse(ctx.req.params.record);
  const {board,graph}=await engineering(ctx.sql,scope,await loadFiles(ctx.sql,scope.space));
  const current=board.entries.find(e=>e.id===id&&e.wire);
  if(!current)fail(404,'Wireframe unavailable.');
  if(ctx.req.query.since!==undefined){
   const since=z.coerce.number().int().nonnegative().parse(ctx.req.query.since);
   return {body:{versions:current.revision>since?[current]:[]}};
  }
  const before=z.coerce.number().int().positive().parse(ctx.req.query.before??current.revision+1);
  const rows=await ctx.sql.all<{payload:string;revision:number}>('SELECT revision,payload FROM engineering_wire_versions WHERE space=? AND id=? AND revision<? ORDER BY revision DESC LIMIT 10',[scope.space,id,before]);
  const versions=rows.map(r=>JSON.parse(r.payload) as typeof current).filter(v=>v.links.every(l=>graph.index.has(l)));
  return {body:{versions,before:rows.length===10?rows.at(-1)?.revision:undefined}};
 });
 route('get',work+'/releases/:record',async ctx=>{
  const scope=await tree(ctx);
  const {snapshot}=await engineering(ctx.sql,scope,await loadFiles(ctx.sql,scope.space),undefined,uuid.parse(ctx.req.params.record));
  if(!snapshot)fail(404,'Snapshot unavailable.');
  return {body:snapshot};
 });
 route('post',work+'/preview',async ctx=>{
  const {space,user,role}=await tree(ctx);
  if(!canWrite(role))fail(403,'Editing is restricted.');
  const input=z.object({name:z.string(),kind:z.enum(['repo','environment','requirement']),fields:z.record(z.string(),z.string().max(32000))}).parse(ctx.req.body);
  const target=(await availableSources(ctx.sql,space)).find(s=>!s.record&&s.name===input.name&&s.kind===input.kind);
  if(!target)fail(404,'Source unavailable.');
  await rateLimit(ctx.sql,'engineering:'+user.id,15,60000);
  const body:{fields:Record<string,string>}={fields:{}};
  return {body,afterCommit:async()=>{body.fields=await preview(target,input.fields);}};
 });
 for(const method of ['get','post'] as const)route(method,work,async ctx=>{
  const scope=await tree(ctx);
  const {board,savedId}=await engineering(ctx.sql,scope,await loadFiles(ctx.sql,scope.space),method==='post'?ctx.req.body:undefined);
  if(method==='get'&&ctx.req.query.view==='repositories'){
   return {body:board.entries.filter(e=>e.kind==='repo'&&e.fields.Provider==='GitLab').map(({id,name,fields})=>({
    id,name,url:fields['Repository URL'],ref:fields.Revision,path:fields['File path'],directory:fields.Target==='Directory',
    start:Number(fields['Start line'])||undefined,end:Number(fields['End line'])||undefined,symbol:fields.Symbol
   }))};
  }
  if(method==='get'&&ctx.req.query.view==='diagrams'){
   return {body:board.entries.filter(e=>e.kind==='table'||e.kind==='sequence'||e.kind==='machine'||e.kind==='wireframe').map(({id,kind,name,wire})=>({
    id,kind,name,...wire&&ctx.req.query.outline==='1'?{outline:{folders:wire.folders??[],
     pages:wire.boxes.filter(b=>!b.parent).map(({id,text,folder})=>({id,text,folder}))}}:{}
   }))};
  }
  if(method==='post'&&ctx.req.query.returnId==='1')return {body:{ok:true,id:savedId}};
  return {body:method==='get'?{...board,sources:board.editable?(await availableSources(ctx.sql,scope.space)).filter(s=>!s.record).map(({name,kind})=>({name,kind})):[]}:{ok:true}};
 });
 async function search(ctx:Context,query:unknown,expand=false,depth=1){
  const term=z.string().trim().min(2).max(120).parse(query).toLowerCase();
  const scope=await tree(ctx,expand),{pages,space}=scope;
  const files=await loadFiles(ctx.sql,space),model=compileModel(files);
  const operations=new Map<string,ReturnType<typeof apiOperations>>();
  const text=new Map<string,string>();
  for(const e of model.entities)text.set(modelUrl(space,'entity',e.id),[e.id,e.body,e.properties['omnidocs.type'],e.implementation?.packageName,e.implementation?.architecture,e.implementation?.language,...e.implementation?.fields??[],...e.implementation?.methods??[],...e.tags,...e.code.flatMap(c=>[c.repository,c.gitlabUrl,c.path,c.symbol])].join(' '));
  for(const v of model.views)text.set(modelUrl(space,'view',v.id),v.id+' '+v.body);
  for(const r of model.relations)text.set(modelUrl(space,'relation',r.id),[r.id,r.source,r.target].join(' '));
  await readDocuments(ctx.sql,pages,(id,doc)=>{
   if(doc.maybeChild(1)?.attrs.category==='API reference')operations.set(id,apiOperations(doc.toJSON(),space));
   text.set(pageUrl(space,id),doc.textBetween(0,doc.content.size,' ',node=>node.type.name==='mention'?'@'+node.attrs.label:node.attrs.category??node.attrs.key??' '));
  });
  // Keep the original search available when the optional index fails.
  let graph:ReturnType<typeof knowledge>;
  await ctx.sql.run('SAVEPOINT engineering_search');
  try{
   if(disabled('*'))graph=knowledge(space,model,[...pages.values()]);
   else ({graph}=await engineering(ctx.sql,scope,files,undefined,undefined,{model,operations}));
  }catch{
   await ctx.sql.run('ROLLBACK TO SAVEPOINT engineering_search');
   graph=knowledge(space,model,[...pages.values()]);
   console.warn('Engineering index unavailable. Using workspace search.');
  }finally{await ctx.sql.run('RELEASE SAVEPOINT engineering_search');}
  const hits=[];
  for(const item of graph.items){
   if(item.kind==='jira')continue;
   const body=[item.detail,item.owner,item.technology,text.get(item.url)].filter(Boolean).join(' ').replace(/\s+/g,' ');
   const at=body.toLowerCase().indexOf(term);
   const title=item.name.toLowerCase().includes(term);
   if(title||at>=0)hits.push({...item,detail:body.slice(Math.max(0,at-45),Math.max(0,at)+140),title});
  }
  const ranked=hits.sort((a,b)=>Number(b.title)-Number(a.title)).slice(0,60);
  if(expand&&ranked.length){
   for(const hit of ranked.slice(0,3))hit.detail=[hit.detail,...architectureReview(graph,hit.url)].join(' · ').slice(0,900);
   const selected=new Set(ranked.slice(0,3).map(h=>h.url));
   const related=new Map<string,(typeof ranked)[number]>();
   for(let hop=0;hop<depth;hop++){
   for(const edge of graph.edges){
    const from=selected.has(edge.from),to=selected.has(edge.to);
    if(from===to)continue;
    const item=graph.index.get(from?edge.to:edge.from)!;
    if(related.has(item.url)||item.kind==='jira')continue;
    related.set(item.url,{...item,title:false,detail:graph.index.get(edge.from)!.name+' → '+edge.label+' → '+graph.index.get(edge.to)!.name+' · '+item.detail.slice(0,300)});
   }
   for(const url of related.keys())selected.add(url);
   }
   return [...ranked.slice(0,3),...related.values(),...ranked.slice(3).filter(h=>!related.has(h.url))];
  }
  return ranked;
 }
 route('get','/api/spaces/:id/search',async ctx=>({body:await search(ctx,ctx.req.query.q)}));
 route('get','/api/spaces/:id/assistant',async ctx=>{
  await tree(ctx);
  const ai=disabled('assistant')?undefined:assistant(String(ctx.req.params.id));
  return {body:ai?{host:ai.host,model:ai.model}:{}};
 });
 route('post','/api/spaces/:id/assistant',async ctx=>{
  const ai=disabled('assistant')?undefined:assistant(String(ctx.req.params.id));
  if(!ai||!ctx.user)fail(404,'Assistant unavailable.');
  const question=z.string().trim().min(2).max(800).parse(ctx.req.body.question);
  await rateLimit(ctx.sql,'assistant:'+ctx.user.id,10,60000);
  const sources=(await search(ctx,ctx.req.body.query,true,ctx.req.body.depth===3?3:ctx.req.body.depth===2?2:1)).slice(0,6);
  if(!sources.length)fail(404,'No accessible matches.');
  await ctx.sql.run('INSERT INTO audit_events(id,user_id,action,resource_id,created_at) VALUES(?,?,?,?,?)',[randomUUID(),ctx.user.id,'assistant.request',ctx.req.params.id,Date.now()]);
  const body={answer:'',sources};
  return {body,afterCommit:async()=>{body.answer=await ai.answer(question,sources);}};
 });
 route('get','/api/notifications',async ctx=>({body:await inbox(ctx.sql,ctx.user)}));
 route('post','/api/notifications/read',async ctx=>{
  if(!ctx.user?.verified)fail(401,'Sign in to continue.');
  const ids=z.array(uuid).max(100).parse(ctx.req.body.ids);
  if(ids.length)await ctx.sql.run(`UPDATE git_notices SET seen=1 WHERE recipient=? AND id IN (${ids.map(()=>'?').join(',')})`,[ctx.user.id,...ids]);
  if(ids.length)await ctx.sql.run(`UPDATE wiki_notices SET seen=1 WHERE recipient=? AND id IN (${ids.map(()=>'?').join(',')})`,[ctx.user.id,...ids]);
  return {};
 });
 async function writing(ctx:Context){
  const {get,role,user,space}=await tree(ctx);
  const target=String(ctx.req.params.target);
  const fresh=target.startsWith('new-');
  const page=target==='new-root'?null:get(fresh?target.slice(4):target);
  const effective=page?.role??role;
  if(page?.archived||effective==='viewer'||fresh&&!canWrite(effective))fail(403,'Writing is restricted.');
  return {space,target,page,user,base:fresh?0:page!.version,editable:canWrite(effective)};
 }
 const writingPath=base+'/writing/:target';
 route('get',writingPath,async ctx=>{
  const {space,target,page,user,editable}=await writing(ctx);
  const [draft]=editable?await ctx.sql.all<{revision:string;base:number;content:string;updated:number}>(
   'SELECT revision,base,content,updated FROM wiki_drafts WHERE space=? AND writer=? AND target=?',[space,user.id,target]):[];
  const members=(await pageMembers(ctx.sql,space,page?.id??null)).filter(m=>m.id!==user.id);
  return {body:{members,draft:draft?{...draft,content:JSON.parse(draft.content)}:null}};
 });
 route('post',writingPath,async ctx=>{
  const {space,target,user,editable,base}=await writing(ctx);
  if(!editable)fail(403,'Editing is restricted.');
  const input=z.object({revision:uuid.nullable(),base:z.number().int().nonnegative(),content:z.unknown().optional(),discard:z.boolean().optional()}).parse(ctx.req.body);
  if(input.discard){
   await clearDraft(ctx.sql,space,user.id,target,input.revision);
   return {};
  }
  if(base!==input.base)fail(409,'A newer page was published. Save your changes separately before reloading.');
  const doc=documentData(input.content,space,origin,true)!;
  const revision=randomUUID(),updated=Date.now();
  const result=input.revision
   ?await ctx.sql.all('UPDATE wiki_drafts SET content=?,revision=?,updated=?,base=? WHERE space=? AND writer=? AND target=? AND revision=? RETURNING target',[doc.content,revision,updated,base,space,user.id,target,input.revision])
   :await ctx.sql.all('INSERT INTO wiki_drafts(space,writer,target,base,content,revision,updated) VALUES(?,?,?,?,?,?,?) ON CONFLICT(space,writer,target) DO NOTHING RETURNING target',[space,user.id,target,base,doc.content,revision,updated]);
  if(!result.length)fail(409,'Draft changed in another tab. Copy your edits before reloading.');
  return {body:{revision,updated}};
 });
 route('post',one+'/watch',async ctx=>{
  const {user,get}=await tree(ctx),page=get(ctx.req.params.page);
  if(page.archived)fail(403,'Restore this page first.');
  await watch(ctx.sql,page.id,user.id,z.boolean().parse(ctx.req.body.enabled));
  return {};
 });
 route('get',base,async ctx=>{
  const {pages,role}=await tree(ctx);
  return {body:{rootRole:role,pages:[...pages.values()]}};
 });
 route('get',one,async ctx=>{
  const page=(await tree(ctx)).get(ctx.req.params.page);
  const pinned=await pins(ctx.sql,String(ctx.req.params.id),'page',page.id);
  const versions=(await ctx.sql.all('SELECT version,title,author,created FROM wiki_versions WHERE page=? ORDER BY version DESC',[page.id])).map(v=>pinned.has(Number(v.version))?{...v,pinned:true}:v);
  const comments=await ctx.sql.all<{id:string;version:number;author:string;created:number;body:string;anchor:string|null;reply:string|null;resolved:number}>('SELECT id,version,author,created,body,anchor,reply,resolved FROM wiki_comments WHERE page=? ORDER BY created,CASE WHEN reply IS NULL THEN 0 ELSE 1 END,id',[page.id]);
  const watching=!!(await ctx.sql.all('SELECT 1 FROM wiki_watch WHERE page=? AND member=?',[page.id,ctx.user!.id])).length;
  return {body:{watching,content:await versionContent(ctx.sql,page.id,page.version),versions,comments:comments.map(c=>({...c,anchor:c.anchor?JSON.parse(c.anchor):null}))}};
 });
 route('post',one+'/pins',async ctx=>{
  const {space,role,get}=await tree(ctx),page=get(ctx.req.params.page);
  if(role!=='owner')fail(403,'Only owners can pin versions.');
  const input=pinInput.parse(ctx.req.body);
  if(!(await ctx.sql.all('SELECT 1 FROM wiki_versions WHERE page=? AND version=?',[page.id,input.revision])).length)fail(404,'Version unavailable.');
  await pin(ctx.sql,space,'page',page.id,input.revision,input.pinned);
  return {};
 });
 route('get',one+'/versions/:version',async ctx=>{
  const page=(await tree(ctx)).get(ctx.req.params.page);
  return {body:{content:await versionContent(ctx.sql,page.id,z.coerce.number().int().positive().parse(ctx.req.params.version))}};
 });
 route('post',base,async ctx=>{
  const {user,space,role,get}=await tree(ctx);
  const {parent,content}=z.object({parent:uuid.nullable(),content:z.unknown()}).parse(ctx.req.body);
  const destination=parent?get(parent):null;
  if(destination?.archived||!canWrite(destination?.role??role))fail(403,'You cannot add pages here.');
  const data=documentData(content,space,origin);
  if(!data)fail(422,'Start the page with a level 1 heading of 1–200 characters.');
  const id=randomUUID(),now=Date.now();
  await ctx.sql.run('INSERT INTO wiki_pages(id,space_id,parent,title,version,policy,refs,created) VALUES(?,?,?,?,1,?,?,?)',[id,space,parent,data.title,JSON.stringify(defaults),data.refs,now]);
  await ctx.sql.run('INSERT INTO wiki_versions(page,version,content,title,author,created) VALUES(?,1,?,?,?,?)',[id,data.content,data.title,user.name,now]);
  await recordEvent(ctx.sql,user.id,'page.create',id,now,{target:id,revision:1,title:data.title});
  await clearDraft(ctx.sql,space,user.id,draftKey(undefined,parent),ctx.req.body.draftRevision);
  await watch(ctx.sql,id,user.id,true);
  await notify(ctx.sql,space,id,user,'update',data.mentions);
  return {status:201,body:{id,version:1},afterCommit:published(space,id,1)};
 });
 async function sharedPage(ctx:Context){
  const {space,get}=await tree(ctx),page=get(ctx.req.params.page);
  if(page.archived||!canWrite(page.role))fail(403,'Editing is restricted.');
  if(Number(ctx.req.query.base)!==page.version)fail(409,'A new version was published. Copy any unsynced text before reloading.');
  return {space,page};
 }
 route('get',one+'/live',async ctx=>{
  const {page}=await sharedPage(ctx);
  if(ctx.req.query.from!==undefined)return {body:await updates(ctx.sql,page.id,z.coerce.number().int().nonnegative().parse(ctx.req.query.from))};
  const row=await snapshot(ctx.sql,page.id);
  return {body:{seq:row?.seq??0,content:row?JSON.parse(row.content):await versionContent(ctx.sql,page.id,page.version)}};
 });
 route('post',one+'/live',async ctx=>{
  const {space,page}=await sharedPage(ctx);
  return {body:await acceptSteps(ctx.sql,page.id,ctx.req.body,schema,()=>versionContent(ctx.sql,page.id,page.version),doc=>documentData(doc,space,origin,true)!.content)};
 });
 route('post',one+'/save',async ctx=>{
  const {user,space,get}=await tree(ctx),page=get(ctx.req.params.page);
  if(page.archived||!canWrite(page.role))fail(403,'Editing is restricted.');
  if(ctx.req.body?.version!==page.version)fail(409,'This page changed. Copy your edits before reloading the latest version.');
  const live=await snapshot(ctx.sql,page.id);
  const together=ctx.req.body.liveSeq!==undefined;
  if(live&&!together)fail(409,'A shared draft exists. Close your private draft and use Edit together to review it.');
  if(together&&(!live||live.seq!==ctx.req.body.liveSeq))fail(409,'Shared draft changed. Wait for synchronization before publishing.');
  const data=documentData(live?JSON.parse(live.content):ctx.req.body.content,space,origin);
  if(!data)fail(422,'Start the page with a level 1 heading of 1–200 characters.');
  const version=page.version+1;
  await ctx.sql.run('INSERT INTO wiki_versions(page,version,content,title,author,created) VALUES(?,?,?,?,?,?)',[page.id,version,data.content,data.title,user.name,Date.now()]);
  await recordEvent(ctx.sql,user.id,'page.publish',page.id,Date.now(),{target:page.id,revision:version,title:data.title});
  await ctx.sql.run('UPDATE wiki_pages SET title=?,refs=?,version=? WHERE id=?',[data.title,data.refs,version,page.id]);
  if(live){
   await ctx.sql.run('DELETE FROM wiki_steps WHERE page=?',[page.id]);
   await ctx.sql.run('DELETE FROM wiki_live WHERE page=?',[page.id]);
  }else await clearDraft(ctx.sql,space,user.id,page.id,ctx.req.body.draftRevision);
  if(data.mentions.size){
   const old=schema.nodeFromJSON(await versionContent(ctx.sql,page.id,page.version));
   old.descendants(node=>{if(node.type.name==='mention')data.mentions.delete(node.attrs.id);});
  }
  await notify(ctx.sql,space,page.id,user,'update',data.mentions);
  await trim(ctx.sql,space,'page',page.id);
  return {body:{id:page.id,version},afterCommit:published(space,page.id,version)};
 });
 route('post',one+'/manage',async ctx=>{
  const {role,get,user}=await tree(ctx),page=get(ctx.req.params.page);
  if(role!=='owner')fail(403,'Only workspace owners can manage the page tree and access.');
  const input=z.discriminatedUnion('action',[
   z.object({action:z.literal('policy'),policy:policySchema}),
   z.object({action:z.literal('move'),parent:uuid.nullable()}),
   z.object({action:z.literal('archive'),archived:z.boolean()}),
  ]).parse(ctx.req.body);
  if(input.action==='policy'){
   if(new Set(input.policy.rules.map(r=>r.email)).size!==input.policy.rules.length)fail(422,'Choose one role per email.');
   await ctx.sql.run('UPDATE wiki_pages SET policy=? WHERE id=?',[JSON.stringify(input.policy),page.id]);
  }else if(input.action==='move'){
   let id=input.parent;
   while(id){
    if(id===page.id)fail(422,'A page cannot move inside its own subtree.');
    const parent=get(id);
    if(parent.archived)fail(422,'Restore the destination first.');
    id=parent.parent;
   }
   await ctx.sql.run('UPDATE wiki_pages SET parent=? WHERE id=?',[input.parent,page.id]);
  }else await ctx.sql.run('UPDATE wiki_pages SET archived=? WHERE id=?',[Number(input.archived),page.id]);
  const action=input.action==='archive'&&!input.archived?'restore':input.action;
  await ctx.sql.run('INSERT INTO audit_events(id,user_id,action,resource_id,created_at) VALUES(?,?,?,?,?)',
   [randomUUID(),user.id,'page.'+action,page.id,Date.now()]);
  return {};
 });
 route('post',one+'/comments',async ctx=>{
  const {user,get}=await tree(ctx),page=get(ctx.req.params.page);
  if(page.archived||page.role==='viewer')fail(403,'Commenting is restricted.');
  const input=z.object({mentions:z.array(uuid).max(30).default([]),version:z.number().int(),body:z.string().trim().min(1).max(5000),reply:uuid.nullish(),anchor:z.object({from:z.number().int().nonnegative(),to:z.number().int().positive(),quote:z.string().min(1).max(2000)}).nullish()}).parse(ctx.req.body);
  if(input.version!==page.version)fail(409,'Reload the latest version before commenting.');
  const {anchor,reply}=input;
  if(reply&&(anchor||!(await ctx.sql.all('SELECT 1 FROM wiki_comments WHERE id=? AND page=? AND reply IS NULL',[reply,page.id])).length))fail(422,'Invalid thread.');
  if(anchor){
   const doc=schema.nodeFromJSON(await versionContent(ctx.sql,page.id,page.version));
   if(anchor.to>doc.content.size||anchor.from>=anchor.to||doc.textBetween(anchor.from,anchor.to,'\n')!==anchor.quote)fail(422,'Select text in the current page.');
  }
  const id=randomUUID();
  await ctx.sql.run('INSERT INTO wiki_comments(id,page,version,author,body,anchor,reply,created) VALUES(?,?,?,?,?,?,?,?)',[id,page.id,page.version,user.name,input.body,anchor?JSON.stringify(anchor):null,reply??null,Date.now()]);
  await recordEvent(ctx.sql,user.id,'page.comment',page.id);
  await notify(ctx.sql,String(ctx.req.params.id),page.id,user,reply?'reply':'comment',new Set(input.mentions),reply??id);
  return {body:{id}};
 });
 route('post',one+'/resolve',async ctx=>{
  const page=(await tree(ctx)).get(ctx.req.params.page);
  if(page.archived||!canWrite(page.role))fail(403,'Only editors can resolve comments.');
  const {id,resolved}=z.object({id:uuid,resolved:z.boolean()}).parse(ctx.req.body);
  await ctx.sql.run('UPDATE wiki_comments SET resolved=? WHERE id=? AND page=? AND reply IS NULL',[Number(resolved),id,page.id]);
  return {};
 });
}
