import {randomUUID} from 'node:crypto';
import type {Request} from 'express';
import {getSchema} from '@tiptap/core';
import {z} from 'zod';
import {pageExtensions} from '../../shared/page-schema.ts';
import {canWrite,type PageItem,type PagePolicy,type PageRole} from '../../shared/pages.ts';
import {fail,requireAccess,type User} from './security.ts';
import type {SQL} from './database.ts';

export const pageSchema=[
 'CREATE TABLE IF NOT EXISTS wiki_pages (id TEXT PRIMARY KEY,space_id TEXT NOT NULL REFERENCES resources(id),parent TEXT REFERENCES wiki_pages(id),title TEXT NOT NULL,version INTEGER NOT NULL,policy TEXT NOT NULL,refs TEXT NOT NULL,archived INTEGER NOT NULL DEFAULT 0,created BIGINT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS pages_by_space ON wiki_pages(space_id,created)',
 'CREATE TABLE IF NOT EXISTS wiki_versions (page TEXT NOT NULL REFERENCES wiki_pages(id),version INTEGER NOT NULL,content TEXT NOT NULL,title TEXT NOT NULL,author TEXT NOT NULL,created BIGINT NOT NULL,PRIMARY KEY(page,version))',
 'CREATE TABLE IF NOT EXISTS wiki_comments (id TEXT PRIMARY KEY,page TEXT NOT NULL REFERENCES wiki_pages(id),version INTEGER NOT NULL,author TEXT NOT NULL,body TEXT NOT NULL,anchor TEXT,reply TEXT,resolved INTEGER NOT NULL DEFAULT 0,created BIGINT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS comments_by_page ON wiki_comments(page,created)',
];
const schema=getSchema(pageExtensions());
const uuid=z.string().uuid();
const policySchema=z.object({inherit:z.boolean(),rules:z.array(z.object({email:z.string().trim().toLowerCase().email(),role:z.enum(['viewer','commenter','editor','none'])})).max(500)});
const defaults:PagePolicy={inherit:true,rules:[]};
type Context={sql:SQL;user:User|undefined;req:Request};
type Route=(method:'get'|'post',url:string,handler:(ctx:Context)=>Promise<{body?:unknown;status?:number}>)=>void;
type Row={id:string;parent:string|null;title:string;version:number;refs:string;policy:string;archived:number};

async function tree({sql,user,req}:Context){
 const space=uuid.parse(req.params.id);
 const {role}=await requireAccess(sql,user,space);
 if(!user||!role||!(await sql.all("SELECT 1 FROM resources WHERE id=? AND kind='space'",[space])).length)fail(404,'Space unavailable.');
 const rows=await sql.all<Row>('SELECT id,parent,title,version,refs,policy,archived FROM wiki_pages WHERE space_id=? ORDER BY created,id',[space]);
 const children=new Map<string|null,Row[]>();
 for(const row of rows){
  if(!children.has(row.parent))children.set(row.parent,[]);
  children.get(row.parent)!.push(row);
 }
 const pages=new Map<string,PageItem>();
 function visit(parent:string|null,inherited:PageRole,archived:boolean){
  for(const row of children.get(parent)??[]){
   const policy:PagePolicy=JSON.parse(row.policy);
   const grant=policy.rules.find(item=>item.email===user!.email)?.role;
   const effective=role==='owner'?'owner':grant??(policy.inherit?inherited:'none');
   const hidden=archived||!!row.archived;
   if(effective==='none'||hidden&&role!=='owner')continue;
   const {id,title,version}=row;
   pages.set(id,{id,title,version,parent,archived:hidden,role:effective,refs:JSON.parse(row.refs),...(role==='owner'?{policy}:{})});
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

function documentData(input:unknown,space:string,origin:string){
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
  if(doc.firstChild?.type.name!=='heading'||doc.firstChild.attrs.level!==1||!title||title.length>200)
   return null;
  return {title,content:JSON.stringify(doc.toJSON()),refs:JSON.stringify([...refs])};
 }catch{fail(422,'Invalid document. Use web links and embedded PNG, JPEG, GIF or WebP images.');}
}
async function versionContent(sql:SQL,id:string,version:number){
 const [row]=await sql.all<{content:string}>('SELECT content FROM wiki_versions WHERE page=? AND version=?',[id,version]);
 if(!row)fail(404,'Version unavailable.');
 return JSON.parse(row.content);
}

export function registerPages(route:Route,origin:string){
 const base='/api/spaces/:id/pages',one=base+'/:page';
 route('get',base,async ctx=>{
  const {pages,role}=await tree(ctx);
  return {body:{rootRole:role,pages:[...pages.values()]}};
 });
 route('get',one,async ctx=>{
  const page=(await tree(ctx)).get(ctx.req.params.page);
  const versions=await ctx.sql.all('SELECT version,title,author,created FROM wiki_versions WHERE page=? ORDER BY version DESC',[page.id]);
  const comments=await ctx.sql.all<{anchor:string|null}>('SELECT id,version,author,created,body,anchor,reply,resolved FROM wiki_comments WHERE page=? ORDER BY created,id',[page.id]);
  return {body:{content:await versionContent(ctx.sql,page.id,page.version),versions,comments:comments.map(c=>({...c,anchor:c.anchor?JSON.parse(c.anchor):null}))}};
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
  return {status:201,body:{id,version:1}};
 });
 route('post',one+'/save',async ctx=>{
  const {user,space,get}=await tree(ctx),page=get(ctx.req.params.page);
  if(page.archived||!canWrite(page.role))fail(403,'Editing is restricted.');
  if(ctx.req.body?.version!==page.version)fail(409,'This page changed. Copy your edits before reloading the latest version.');
  const data=documentData(ctx.req.body.content,space,origin);
  if(!data)fail(422,'Start the page with a level 1 heading of 1–200 characters.');
  const version=page.version+1;
  await ctx.sql.run('INSERT INTO wiki_versions(page,version,content,title,author,created) VALUES(?,?,?,?,?,?)',[page.id,version,data.content,data.title,user.name,Date.now()]);
  await ctx.sql.run('UPDATE wiki_pages SET title=?,refs=?,version=? WHERE id=?',[data.title,data.refs,version,page.id]);
  return {body:{id:page.id,version}};
 });
 route('post',one+'/manage',async ctx=>{
  const {role,get}=await tree(ctx),page=get(ctx.req.params.page);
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
  return {};
 });
 route('post',one+'/comments',async ctx=>{
  const {user,get}=await tree(ctx),page=get(ctx.req.params.page);
  if(page.archived||page.role==='viewer')fail(403,'Commenting is restricted.');
  const input=z.object({version:z.number().int(),body:z.string().trim().min(1).max(5000),reply:uuid.nullish(),anchor:z.object({from:z.number().int().nonnegative(),to:z.number().int().positive(),quote:z.string().min(1).max(2000)}).nullish()}).parse(ctx.req.body);
  if(input.version!==page.version)fail(409,'Reload the latest version before commenting.');
  const {anchor,reply}=input;
  if(reply&&(anchor||!(await ctx.sql.all('SELECT 1 FROM wiki_comments WHERE id=? AND page=? AND reply IS NULL',[reply,page.id])).length))fail(422,'Invalid thread.');
  if(anchor){
   const doc=schema.nodeFromJSON(await versionContent(ctx.sql,page.id,page.version));
   if(anchor.to>doc.content.size||anchor.from>=anchor.to||doc.textBetween(anchor.from,anchor.to,'\n')!==anchor.quote)fail(422,'Select text in the current page.');
  }
  const id=randomUUID();
  await ctx.sql.run('INSERT INTO wiki_comments(id,page,version,author,body,anchor,reply,created) VALUES(?,?,?,?,?,?,?,?)',[id,page.id,page.version,user.name,input.body,anchor?JSON.stringify(anchor):null,reply??null,Date.now()]);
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
