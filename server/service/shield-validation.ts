import {z} from 'zod';
import type {Request} from 'express';
import wire from './shield-wire.json' with {type:'json'};
import {recordInput} from '../../shared/engineering.ts';

export type Schema={type?:string;const?:unknown;anyOf?:Schema[];$ref?:string;items?:Schema;properties?:Record<string,Schema>;required?:string[];additionalProperties?:boolean|Schema};
type Spec={input?:Schema;output:Schema;query?:Schema;fields?:string[]};
export const specifications:Record<string,Spec>=wire.routes;
export const definitions:Record<string,Schema>=wire.defs;
function resolve(s:Schema){return s.$ref?definitions[s.$ref.slice('#/components/schemas/'.length)]:s}
function check(s:Schema,x:unknown,depth:number,position:string,budget:{n:number}):string{
 if(depth>32||--budget.n<0)return 'complexity';
 const rule=resolve(s);
 if(!rule)return 'unresolved';
 if(rule.anyOf){
  for(const candidate of rule.anyOf)if(!check(candidate,x,depth+1,position,budget))return '';
  return position+' variant'
 }
 if(rule.const!==undefined&&rule.const!==x)return position+' enum';
 if(rule.type==='object'){
  if(!x||typeof x!=='object'||Array.isArray(x))return position+' object';
  const values=x as Record<string,unknown>,props=rule.properties??{};
  for(const k of rule.required??[])if(!Object.hasOwn(values,k)||values[k]===undefined)return position+'.'+k+' required';
  for(const k of Object.keys(values)){
   if(values[k]===undefined)continue;
   const field=Object.hasOwn(props,k);
   const child=field?props[k]:rule.additionalProperties;
   if(child===false)return position+' extra field';
   if(child&&child!==true){
    const why=check(child,values[k],depth+1,position+'.'+(field?k:'*'),budget);
    if(why)return why;
   }
  }
 }else if(rule.type==='array'){
  if(!Array.isArray(x))return position+' array';
  if(rule.items)for(const item of x){
   const why=check(rule.items,item,depth+1,position+'[]',budget);if(why)return why;
  }
 }else if(rule.type&&(rule.type==='null'?x!==null:typeof x!==rule.type))return position+' '+rule.type;
 return '';
}
export function violation(schema:Schema|undefined,value:unknown){
 return schema?check(schema,value,0,'root',{n:500000}):'missing schema';
}
const uuid=z.string().uuid(),str=z.string(),flag=z.boolean(),positive=z.number().int().positive(),empty=z.object({}).strict();
const loginName=str.trim().min(1).max(254),email=str.trim().email().max(254),password=str.min(12).max(128),token=str.min(32).max(100);
const activation=z.object({token,password}).strict();
const catalog=z.object({id:uuid,kind:z.enum(['organization','project','space']),name:str,description:str,parentId:uuid.optional(),role:z.literal('owner')}).strict();
const disconnect=z.object({disconnect:z.literal(true)}).strict();
const draftRevision=uuid.nullish();

export const bodyChecks:Record<string,z.ZodType>={
 'POST /api/auth/register':z.object({email,name:str.trim().min(1).max(160),password:password.optional()}).strict(),
 'POST /api/auth/verify':activation,'POST /api/auth/reset':activation,
 'POST /api/auth/change-password':z.object({currentPassword:str.min(1).max(128),newPassword:password}).strict(),
 'POST /api/auth/forgot':z.object({email}).strict(),
 'POST /api/auth/logout':empty,'POST /api/auth/resend':empty,'POST /api/invitations/:id/accept':empty,
 'POST /admin/api/logout':empty,'POST /admin/api/captcha':empty,
 'POST /admin/api/login':z.object({username:loginName,password:str.min(1).max(128),code:str.regex(/^\d{6}$/).optional()}).strict(),
 'POST /api/notifications/read':z.object({ids:z.array(uuid).max(100)}).strict(),
 'POST /api/spaces/:id/pages/:page/watch':z.object({enabled:flag}).strict(),
 'POST /api/spaces/:id/pages':z.object({parent:uuid.nullable(),content:z.unknown(),draftRevision}).strict(),
 'POST /api/spaces/:id/pages/:page/save':z.object({version:positive,content:z.unknown().optional(),draftRevision,liveSeq:z.number().int().nonnegative().optional()}).strict(),
 'POST /api/spaces/:id/assistant':z.object({question:str.trim().min(2).max(800),query:str,depth:z.union([z.literal(1),z.literal(2),z.literal(3)]).optional()}).strict(),
 'POST /api/organizations/:id/teams':recordInput,
 'POST /api/spaces/:id/engineering':z.union([recordInput,z.object({action:str,target:str,enabled:flag}).strict(),z.object({importTables:z.unknown()}).strict(),z.object({reviewTable:z.unknown()}).strict()]),
};
export const extraVariants:Record<string,z.ZodType>={
 'POST /api/projects/:id/sources':z.object({remove:uuid}).strict(),
 'POST /api/organizations/:id/sso':disconnect,'POST /api/organizations/:id/jira':disconnect,
 'POST /api/organizations/:id/git':z.object({op:z.literal('delete'),id:uuid}).strict(),
 'POST /api/projects/:id/git':z.discriminatedUnion('op',[
  z.object({op:z.literal('authorize'),privateRepos:flag.optional()}).strict(),
  z.object({op:z.literal('oauth'),ticket:str.max(4096),state:str.length(43),code:str.min(1).max(512),name:str}).strict(),
  z.object({op:z.literal('create'),server:str.max(512),name:str.trim().min(1).max(100),token:str.min(8).max(512)}).strict(),
  z.object({op:z.literal('rotate'),id:uuid,token:str.min(8).max(512)}).strict(),
  z.object({op:z.enum(['delete','unassign']),id:uuid}).strict()
 ])
};
export const resultChecks:Record<string,z.ZodType>={
 'GET /admin/api/me':z.union([
  z.object({enabled:flag,username:z.null(),mfaRequired:flag.optional()}).strict(),
  z.object({enabled:flag,username:str,csrf:str,mfaRequired:flag.optional(),enrollmentRequired:flag.optional()}).strict()
 ]),
 'POST /api/resources':catalog,'POST /api/spaces/import':catalog,
 'GET /api/organizations/:id/jira':z.object({site:str,name:str.optional(),projects:z.array(str)}).strict(),
 'GET /admin/api/shield':z.object({version:z.literal(1),mode:str,gateway:flag,events:z.array(z.object({key:str,time:z.number(),reason:str,decision:str}).passthrough()),routes:z.array(z.object({key:str}).passthrough()),runtime:z.object({checkedAt:z.number()}).passthrough(),blocks:z.array(z.object({IP:str}).passthrough()),blockStorage:flag,catalog:z.unknown().optional(),identity:z.unknown().optional(),coverage:z.unknown().optional()}).strict()
};
const extras:Record<string,string[]>={
 'GET /api/spaces/:id/workspace/export':['request'],
 'GET /api/spaces/:id/pages/:page/live':['base','from'],'POST /api/spaces/:id/pages/:page/live':['base'],
 'GET /api/git/github/callback':['code','state','error','error_description','error_uri','installation_id','setup_action'],
 'GET /api/auth/zitadel/start':['domain','organization'],
 'GET /api/auth/zitadel/callback':['code','state','iss','error','error_description','session_state','error_uri'],
};
export function queryKeys(key:string){
 const spec=specifications[key];
 return extras[key]??spec?.fields??Object.keys(spec?.query?resolve(spec.query).properties??{}:{});
}
export function queryField(key:string,name:string){
 if(['id','userId','member','organization'].includes(name)||name==='from'&&key.includes('/history/'))return uuid;
 if(name==='q'&&key.includes('/admin/'))return str.max(160);
 if(name==='tab')return z.enum(['logins','changes']);
 if(name==='source')return z.enum(['all','users','admin']);
 if(name==='kind')return z.enum(['all','organization','project','space']);
 if(name==='status')return key.endsWith('/users')?z.enum(['all','verified','pending','suspended']):z.enum(['all','active','archived']);
 if(name==='view')return z.enum(['repositories','diagrams']);
 if(name==='offset'&&key.endsWith('/dashboard'))return str.regex(/^-?\d{1,3}$/);
 if(['offset','page','days','at','before','since','base','from','revision'].includes(name))return str.regex(/^\d{1,16}$/);
 if(['outline','returnId'].includes(name))return z.enum(['0','1']);
 return str.max(4096);
}
export function pathField(name:string){
 if(['entry','id','membership','page','record','space'].includes(name))return uuid;
 if(name==='scope')return z.union([z.literal('official'),uuid]);
 if(name==='version')return str.regex(/^\d{1,15}$/);
 if(name==='target')return str.regex(/^(?:new-root|(?:new-)?[a-fA-F0-9-]{36})$/);
 return str.min(1).max(512).regex(/^[^/\\\x00-\x1f]+$/);
}
export function requestIssue(key:string,req:Request,input?:z.ZodType){
 const spec=specifications[key];
 for(const [name,v] of Object.entries(req.params))if(!pathField(name).safeParse(v).success)return 'path '+name;
 const allowed=queryKeys(key);
 for(const [name,v] of Object.entries(req.query)){
  if(typeof v!=='string'||v.length>4096)return 'query value';
  if(!allowed.includes(name))return 'unknown query';
  if(!queryField(key,name).safeParse(v).success)return 'query '+name;
 }
 if(req.method!=='POST')return '';
 if(input)return input.safeParse(req.body??{}).success?'':'body schema';
 if(extraVariants[key]?.safeParse(req.body).success)return '';
 return violation(spec?.input,req.body);
}

const created=new Set(['POST /api/spaces/import','POST /api/spaces/:id/history/proposals','POST /api/spaces/:id/pages','POST /api/resources','POST /api/resources/:id/invitations','POST /api/spaces/:id/shares']);
export function delivery(key:string){
 if(key.includes('/hooks/'))return {status:202,type:'text/plain'};
 if(key.startsWith('GET /api/auth/zitadel/'))return {status:303,type:'redirect'};
 if(key==='GET /api/git/github/callback')return {status:200,type:'text/html'};
 if(key==='GET /api/git/github/return.js')return {status:200,type:'application/javascript'};
 return {status:created.has(key)?201:key==='POST /api/auth/register'?202:200,type:'application/json'};
}
