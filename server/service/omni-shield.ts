import {delivery,specifications,definitions,violation,queryKeys,queryField,pathField,requestIssue,extraVariants,bodyChecks,resultChecks} from './shield-validation.ts';
import calibrated from './shield-calibration.json' with {type:'json'};
const evidence:Record<string,{success?:boolean;error?:boolean;status?:number[]}>=calibrated;
import type {Express,Request,Response} from 'express';
import {z} from 'zod';
import {existsSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {workspaceBundleSchema,workspaceImportMaxBytes} from '../../shared/workspace-transfer.ts';
import {editCommandSchema} from '../../shared/edit-contract.ts';
import {fail} from './security.ts';
import {routeBudget} from './request-limits.ts';

const modes=z.enum(['learning','monitor','enforce','strict']);
type Mode=z.infer<typeof modes>;
type Sample={input:string;output:string;hits:number};
type Policy={mode:Mode;baseline:Sample[];revision:number};
type Route={key:string;limit:number;profile:string;hits:number;blocked:number;alerts:number;maxInput:number;maxOutput:number;samples:Sample[];policy:Policy;previous?:Policy};
type Catalog={Coraza:string;CRS:string;Loaded:number;BlockMinutes:number;Groups:Record<string,number[]>;Levels:Record<string,number>};
type Ban={IP:string;Country:string;Reason:string;Since:number;Until:number};
type Incident={Source?:string;Chain?:string[];ID:string;IP:string;Peer:string;Country:string;Method:string;Path:string;Agent:string;ContentType:string;Body:string;Mode:string;Time:number;Bytes:number;Status:number;Duration:number;QueryFields:number;Reason:string;Decision:string;Rules:{ID:number;Phase:number;Severity:string;Group:string;Title:string;Target:string}[]|null};
type Event={time:number;key:string;reason:string;decision:string;detail?:Incident};
const login=z.object({user:z.object({id:z.string(),name:z.string(),email:z.string(),verified:z.literal(true)}).strict(),csrf:z.string()}).strict();
const files=z.array(z.object({path:z.string(),content:z.string()}).strict());
const outputs:Record<string,z.ZodType>={
 ...resultChecks,
 'POST /api/auth/login':login,
 'GET /api/spaces/:id/workspace':z.object({files,name:z.string(),description:z.string(),revision:z.string(),reviewRequired:z.boolean(),canCreateCodeView:z.boolean(),writable:z.boolean(),permission:z.enum(['viewer','editor','owner']),editToken:z.string().optional()}).strict().refine(v=>v.writable||!v.editToken),
 'POST /api/spaces/:id/edits':z.object({files,revision:z.string(),changed:z.array(z.string()),backup:z.string()}).strict(),
 'POST /api/auth/captcha':z.object({id:z.string(),image:z.string()}).strict(),
 'POST /admin/api/captcha':z.object({id:z.string(),image:z.string()}).strict(),
 'POST /api/auth/discover':z.object({sso:z.boolean()}).strict(),
 'GET /api/health':z.object({status:z.literal('ok')}).strict(),
 'GET /api/mode':z.object({mode:z.literal('service')}).strict(),
 'GET /api/auth/me':z.object({user:login.shape.user.nullable(),csrf:z.string().optional(),developmentMail:z.boolean().optional()}).strict(),
 'GET /api/share/:token/workspace':z.object({shared:z.literal(true),writable:z.literal(false),files,name:z.string(),projection:z.unknown().optional(),description:z.string().optional(),revision:z.string().optional()}).strict(),
 'GET /api/spaces/:id/workspace/export':z.object({name:z.string(),description:z.string(),files}).strict(),
};
const inputs:Record<string,z.ZodType>={
 ...bodyChecks,
 'POST /api/spaces/:id/edits':z.object({revision:z.string().regex(/^[a-f0-9]{64}$/),commands:z.array(editCommandSchema).min(1).max(100)}).strict(),
 'POST /api/spaces/import':z.object({parentId:z.string().uuid(),bundle:workspaceBundleSchema}).strict(),
 'POST /api/activity/pulse':z.object({resource:z.string().uuid()}).strict(),
 'POST /api/auth/login':z.object({email:z.string(),password:z.string().max(128)}).strict(),
 'POST /api/auth/discover':z.object({domain:z.string().max(253)}).strict(),
 'POST /api/auth/captcha':z.object({purpose:z.enum(['login','register'])}).strict(),
};
const sensitive=/^(password|passwordhash|password_hash|smtpPassword|clientSecret|privateKey|access_token|refresh_token|totpSecret|databaseUrl|stackTrace|secretKey)$/i;
const protectedValue=/^-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|^postgres(?:ql)?:\/\/[^\s/]+:[^\s/]+@/i;
// Never log document text, URLs, credentials or user-controlled property names.
const known=new Set('email name password user id domain purpose description csrf role type kind status message token code action ids revision files commands version title result body metadata content nodes workspace project organization username verified plans spaces page data resources users permissions settings writable shared query q size path limit offset pageSize'.split(' '));
function keyName(key:string){
 return known.has(key)?key:'#'+createHash('sha256').update(key).digest('hex').slice(0,12);
}
function shape(value:unknown,depth=0):string{
 if(value===null)return 'null';
 if(Buffer.isBuffer(value))return 'raw';
 if(Array.isArray(value)){
  if(depth>=3)return 'array';
  return '['+[...new Set(value.slice(0,8).map(item=>shape(item,depth+1)))].sort().join('|')+']';
 }
 if(typeof value!=='object')return typeof value;
 if(depth>=3)return 'object';
 const keys=Object.keys(value).filter(k=>(value as Record<string,unknown>)[k]!==undefined);
 if(keys.length>40)return 'map';
 return '{'+keys.sort().map(k=>keyName(k)+':'+shape((value as Record<string,unknown>)[k],depth+1)).join(',')+'}';
}
function fingerprint(value:unknown){
 const result=shape(value);
 return result.length>512?'digest:'+createHash('sha256').update(result).digest('hex'):result;
}
export function responseIssue(key:string,value:unknown){
 if(outputs[key]&&!outputs[key].safeParse(value).success)return 'response contract';
 // Inspect structured fields only. Free-form document data may contain examples.
 const seen=new WeakSet<object>();
 function inspect(v:unknown,depth:number):boolean{
  if(typeof v==='string')return protectedValue.test(v.slice(0,512));
  if(!v||typeof v!=='object'||seen.has(v)||depth>16)return false;
  seen.add(v);
  for(const [field,item] of Object.entries(v)){
   if(item===undefined||item===null)continue;
   if(sensitive.test(field)&&typeof item==='string'&&item.length)return true;
   if(inspect(item,depth+1))return true;
  }
  return false;
 }
 return inspect(value,0)?'sensitive response field':undefined;
}
const windowInput=z.object({action:z.literal('firewall'),minutes:z.union([z.literal(0),z.literal(1),z.literal(5),z.literal(15)])}).strict();
const batchInput=z.object({action:z.literal('batch'),mode:modes,routes:z.array(z.object({key:z.string(),revision:z.number().int().nonnegative()}).strict()).min(1).max(500)}).strict();
const settings=z.object({sampleCount:z.number().int().min(0).max(24).optional(),key:z.string(),mode:modes,revision:z.number().int().nonnegative(),action:z.enum(['apply','approve','rollback'])}).strict();
const releaseInput=z.object({action:z.literal('release'),ip:z.union([z.ipv4(),z.ipv6()]),until:z.number().int().positive()}).strict();
inputs['POST /admin/api/shield']=z.union([releaseInput,settings,batchInput,windowInput]);
const errorEnvelope=z.object({error:z.string(),captchaRequired:z.boolean().optional()}).strict();
export class OmniShield {
 private identity?:{mode:string;header:string;networks:string[]|null;profiles:{Network:string;Headers:string[]}[]|null};
 release?:(ip:string,until:number)=>Promise<number>;
 private blocks=new Map<string,Ban>();
 private catalog?:Catalog;
 private blockStorage=true;
 ingest(line:string){
  const pos=line.indexOf(' ');
  if(pos<1||line.length>64000)return;
  const type=line.slice(0,pos);
  try{
   const value=JSON.parse(line.slice(pos+1));
   switch(type){
    case 'identity':this.identity=value;break;
    case 'catalog':this.catalog=value;break;
    case 'storage':this.blockStorage=value===true;break;
    case 'released':this.blocks.delete(value);break;
    case 'ban':
     for(const [key,v] of this.blocks)if(v.Until<=Date.now())this.blocks.delete(key);
     this.blocks.set(value.IP,value);break;
    case 'incident':this.record(value.Method+' '+value.Path,value.Reason,value.Decision,value);break;
   }
  }catch{console.error('Invalid gateway telemetry')}
 }
 controlWindow?:(minutes:number)=>Promise<number>;
 private routes=new Map<string,Route>();
 private events:Event[]=[];
 private file:string;
 private dirty=false;
 private savedAt=0;
 private saveFailed=false;
 private started=Date.now();
 private traffic=new Map<number,{hits:number;blocks:number;alerts:number}>();
 private sampleMinute(){
  const minute=Math.floor(Date.now()/60000);
  for(const key of this.traffic.keys())if(key<minute-14)this.traffic.delete(key);
  if(!this.traffic.has(minute))this.traffic.set(minute,{hits:0,blocks:0,alerts:0});
  return this.traffic.get(minute)!;
 }
 private timer:ReturnType<typeof setInterval>;
 readonly mode:Mode;
 constructor(root:string,mode='enforce',readonly gateway=false){
  this.mode=modes.parse(mode);
  this.file=join(root,'.omnishield-v1.json');
  this.timer=setInterval(()=>{try{this.flush()}catch{console.error('OmniShield state write failed')}},30000);
  this.timer.unref();
 }
 inventory(app:Express){
  const saved=existsSync(this.file)?JSON.parse(readFileSync(this.file,'utf8')):{};
  this.events=saved.events?.slice(0,100)??[];
  const layers=app.router.stack as unknown as {route?:{path:string|string[];methods:Record<string,boolean>}}[];
  for(const {route} of layers)if(route)for(const path of [route.path].flat()){
   if(!/^\/(admin\/)?api\//.test(path))continue;
   for(const method of Object.keys(route.methods)){
    const verb=method.toUpperCase(),key=verb+' '+path;
    const profile=path.includes('/hooks/')?'webhook':path.includes('/callback')||path.endsWith('.js')?'callback':path.startsWith('/admin/')?'admin':path.includes('/auth/')?'identity':path.endsWith('/import')?'import':path.endsWith('/export')?'export':path.endsWith('/live')?'live':path.includes('/share/')?'share':'workspace';
    const old=saved.routes?.[key];
    const policy=old?.policy??{mode:this.mode,baseline:[],revision:0};
    modes.parse(policy.mode);
    this.routes.set(key,{hits:0,alerts:0,blocked:0,maxInput:0,maxOutput:0,samples:[],...old,policy,key,profile,limit:routeBudget(verb,path)});
   }
  }
 }
 flush(){
  if(!this.dirty)return;
  this.saveFailed=true;
  writeFileSync(this.file+'.tmp',JSON.stringify({routes:Object.fromEntries(this.routes),events:this.events}),{mode:0o600});
  renameSync(this.file+'.tmp',this.file);this.dirty=false;this.savedAt=Date.now();this.saveFailed=false;
 }
 close(){
  clearInterval(this.timer);
  try{this.flush()}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')console.error('OmniShield state write failed')}
 }
 contracts(){
  const paths:Record<string,Record<string,unknown>>={};
  for(const {key,profile,limit} of this.routes.values()){
   const [method,route]=key.split(' ');
   const path=route.replace(/:(\w+)/g,'{$1}');
   const json=(schema:z.ZodType)=>z.toJSONSchema(schema,{io:'input',unrepresentable:'any',cycles:'ref'});
   const spec=specifications[key],{status,type}=delivery(key);
   const parameters=[
    ...Array.from(route.matchAll(/:(\w+)/g),m=>({in:'path',name:m[1],required:true,schema:json(pathField(m[1]))})),
    ...queryKeys(key).map(name=>({in:'query',name,schema:json(queryField(key,name))}))
   ];
   const body=inputs[key]?json(inputs[key]):extraVariants[key]?{anyOf:[spec.input,json(extraVariants[key])]}:spec?.input;
   const result=outputs[key]?json(outputs[key]):spec?.output;
   if(method==='POST'&&!body&&profile!=='webhook'||type==='application/json'&&!result)throw Error('Missing contract '+key);
   (paths[path]??={})[method.toLowerCase()]={
    parameters,'x-profile':profile,'x-base-per-minute':limit,
    'x-input-contract':profile==='webhook'?'signed payload':body?'schema':'parameters','x-output-contract':type,
    ...(method==='POST'?{requestBody:{'x-max-bytes':profile==='import'?workspaceImportMaxBytes+1024:2097152,content:{'application/json':{schema:body??{type:'object',description:'Provider payload verified by the webhook handler'}}}}}:{}),
    responses:{[status]:{description:'Successful response',...(type==='redirect'?{headers:{Location:{required:true,schema:{type:'string'}}}}:{content:{[type]:{schema:result??{type:'string'}}}})},
     default:{description:'Request failed',content:{'application/json':{schema:json(errorEnvelope)},...(profile==='webhook'?{'text/plain':{schema:{type:'string'}}}:{})}}}
   };
  }
  return {openapi:'3.1.0',info:{title:'OmniDocs hosted API inventory',version:'2'},paths,components:{schemas:definitions}};
 }
 runtime(req:Request,res:Response){
  const checkedAt=Date.now();
  const match=this.gateway&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress??'')
   ? /^(learning|monitor|enforce|strict) (\d+) (\d+) (\d+)$/.exec(req.get('X-Omnishield-Runtime')??''):null;
  const minute=Math.floor(checkedAt/60000);
  return {checkedAt,client:{ip:req.ip,source:match?req.get('X-Omnishield-Source'):this.gateway?'Unverified':'TCP',chain:match?req.get('X-Omnishield-Chain')?.split(','):[req.socket.remoteAddress]},caddy:match&&/^v[0-9]+[.][0-9]+[.][0-9]+$/.test(req.get('X-OmniDocs-Caddy')??'')?req.get('X-OmniDocs-Caddy'):null,started:this.started,savedAt:this.savedAt,saveFailed:this.saveFailed,
   gateway:match?{mode:match[1],inspected:Number(match[2]),refused:Number(match[3]),until:Number(match[4]),controllable:!!this.controlWindow&&['enforce','strict'].includes(this.mode)}:null,
   limiter:res.locals.shieldLimiter===true,policies:!!res.locals.checkShield&&this.routes.size>0,
   screening:responseIssue('self-test',{password:'test'})==='sensitive response field'&&!responseIssue('self-test',{name:'test'}),
   traffic:Array.from({length:15},(_,i)=>{
    const at=(minute-14+i)*60000;
    return {at,...(this.traffic.get(at/60000)??{hits:0,blocks:0,alerts:0}),available:at+60000>this.started};
   })};
 }
 report(){
  return {version:1,identity:this.identity,catalog:this.catalog,blockStorage:this.blockStorage,blocks:[...this.blocks.values()].filter(b=>b.Until>Date.now()).sort((a,b)=>b.Since-a.Since),mode:this.mode,gateway:this.gateway,events:this.events,routes:[...this.routes.values()].map(({previous,...r})=>({...r,editable:this.configurable(r),rollback:!!previous,requestSchema:!!inputs[r.key]||!!specifications[r.key]?.input,responseSchema:!!outputs[r.key]||!!specifications[r.key]?.output,
    fields:queryKeys(r.key),evidence:evidence[r.key],transport:r.profile==='callback'||r.profile==='webhook'||r.key.endsWith('/zitadel/start')}))};
 }
 record(key:string,reason:string,decision:string,detail?:Incident){
  this.events.unshift({time:detail?.Time??Date.now(),key,reason,decision,detail});this.events.length=Math.min(100,this.events.length);this.dirty=true;
 }
 async administer(body:unknown){
  const action=(body as {action?:unknown}|null)?.action;
  if(action==='release'){
   const {ip,until}=releaseInput.parse(body);
   if(!this.gateway||!this.release)fail(409,'IP controls unavailable.');
   if(this.blocks.get(ip)?.Until!==until||until<=Date.now())fail(409,'Block expired or changed. Refresh first.');
   const ok=await this.release(ip,until).catch(()=>fail(503,'No confirmation. Refresh before retrying.'));
   if(!ok)fail(409,'Block expired or changed.');
   this.record(ip,'Administrator released IP','released');
   return;
  }
  if(action==='firewall'){
   const {minutes}=windowInput.parse(body);
   if(!this.gateway||!this.controlWindow||!['enforce','strict'].includes(this.mode))fail(409,'Gateway control unavailable.');
   const until=await this.controlWindow(minutes).catch(()=>fail(503,'No gateway confirmation. Refresh to verify the current state.'));
   this.record('Gateway',minutes?'Pause blocking for '+minutes+' min':'Resume blocking',until?'monitor':'enforce');
   return;
  }
  if(action!=='batch')return this.change(body);
  const input=batchInput.parse(body);
  if(new Set(input.routes.map(v=>v.key)).size!==input.routes.length)fail(400,'Duplicate routes.');
  const changes=input.routes.map(({key,revision})=>{
   const r=this.routes.get(key);
   if(!r||!this.configurable(r))fail(400,'Selection includes a protected route.');
   if(r.policy.revision!==revision)fail(409,'Policies changed. Refresh and reselect.');
   if(input.mode==='strict'&&!r.policy.baseline.length)fail(409,'Approve samples for '+key+' before applying strict mode.');
   return {r,policy:r.policy,previous:r.previous};
  }).filter(({policy})=>policy.mode!==input.mode);
  if(!changes.length)fail(409,'Selected policies already use this mode.');
  const events=this.events.slice();
  for(const {r,policy} of changes){
   r.previous=policy;
   r.policy={...policy,mode:input.mode,revision:policy.revision+1};
  }
  this.record('API policies','Updated '+changes.length+' routes',input.mode);
  try{this.flush()}catch{
   for(const {r,policy,previous} of changes){r.policy=policy;r.previous=previous}
   this.events=events;fail(503,'Cannot save policies.');
  }
 }
 change(body:unknown){
  const input=settings.parse(body),r=this.routes.get(input.key);
  if(!r||!this.configurable(r))fail(400,'Choose an editable API policy.');
  if(r.policy.revision!==input.revision)fail(409,'Refresh before changing this policy.');
  const current=r.policy,prior=r.previous;
  let next:Policy={...current,mode:input.mode};
  if(input.action==='rollback'){
   if(!prior)fail(409,'No previous revision.');
   next=prior;
  }else if(input.action==='approve'){
   if(!r.samples.length)fail(409,'No successful samples yet.');
   if(input.sampleCount!==r.samples.length)fail(409,'Samples changed. Refresh and review before approving.');
   next.baseline=structuredClone(r.samples);
  }
  if(input.mode==='strict'&&!next.baseline.length&&input.action!=='rollback')fail(409,'Review and approve successful samples first.');
  r.previous=current;r.policy={...next,revision:current.revision+1};
  this.record(r.key,'policy '+input.action,r.policy.mode);
  try{this.flush()}catch{r.policy=current;r.previous=prior;this.events.shift();fail(503,'Cannot save policy.')}
 }
 private configurable(r:Route){
  return !['callback','webhook'].includes(r.profile)&&!/^\w+ \/admin\/api\/(?:shield|login|me|captcha|mfa\/)/.test(r.key)&&!r.key.endsWith('/health');
 }
 watch(req:Request,res:Response){
  const paths=[req.route.path].flat() as string[];
  const route=paths.find(p=>p.split('/').length===req.path.replace(/\/$/,'').split('/').length)??paths[0];
  const key=(req.method==='HEAD'?'GET':req.method)+' '+route;
  const r=this.routes.get(key);if(!r)return;
  res.locals.shieldKey=key;
  const policy=r.policy,block=['enforce','strict'].includes(policy.mode);
  const track=key!=='GET /api/health'&&key!=='GET /admin/api/shield';
  if(track)this.sampleMinute().hits++;
  r.hits++;this.dirty=true;
  const bytes=Number(req.get('content-length')||0);
  if(Number.isFinite(bytes))r.maxInput=Math.max(r.maxInput,bytes);
  let signature:string|undefined;
  const input=()=>signature??=fingerprint({body:req.body,query:req.query});
  const start=Date.now();
  const issue=(reason:string,deny:boolean)=>{
   if(track){const bucket=this.sampleMinute();bucket.alerts++;if(deny)bucket.blocks++}
   r.alerts++;if(deny)r.blocked++;
   const decision=deny?'blocked':'observed';
   const detail:Incident={Source:this.gateway?req.get('X-Omnishield-Source'):'TCP',Chain:this.gateway?req.get('X-Omnishield-Chain')?.split(','):[],ID:this.gateway?req.get('X-Request-ID')??'':'',IP:req.ip??'',Peer:this.gateway?req.get('X-Omnishield-Peer')??'':'',
    Country:this.gateway?req.get('X-Omnishield-Country')??'Unknown':'Unknown',Method:req.method,Path:route,
    Agent:(req.get('User-Agent')??'').slice(0,180).replace(/[A-Za-z0-9_=-]{24,}/g,'[id]'),ContentType:(req.get('Content-Type')??'').split(';')[0].slice(0,80),
    Body:['identity','admin','webhook'].includes(r.profile)?'Not captured':input(),Mode:policy.mode,Time:start,Bytes:bytes,Status:0,Duration:0,QueryFields:Object.keys(req.query).length,Reason:reason,Decision:decision,Rules:null};
   res.once('finish',()=>{detail.Status=res.statusCode;detail.Duration=Date.now()-start;this.dirty=true});
   this.record(key,reason,decision,detail);
  };
  res.locals.checkShield=()=>{
   const drift=policy.mode!=='learning'&&policy.baseline.length&&!policy.baseline.some(s=>s.input===input());
   const problem=requestIssue(key,req,inputs[key]);
   res.locals.contractInput=problem;
   // The wiki assistant checks deployment availability before its own strict parser.
   const invalid=problem==='query value'||problem==='body schema'||(problem.startsWith('root')&&key!=='POST /api/wiki-assistant');
   if(!drift&&!problem)return true;
   const deny=invalid?block:policy.mode==='strict';
   issue(problem?'request contract · '+problem:'request drift',deny);
   return !deny;
  };
  const expected=delivery(key);
  if(expected.type!=='application/json'){
   res.once('finish',()=>{
    const mime=String(res.getHeader('Content-Type')??'').split(';')[0];
    const valid=expected.type==='redirect'?!!res.getHeader('Location'):mime===expected.type;
    const ok=res.statusCode<400?res.statusCode===expected.status&&valid:
     mime==='application/json'||(r.profile==='webhook'&&mime==='text/plain');
    if(!ok){res.locals.contractOutput='transport';issue('response transport',false)}
    else res.locals.contractOutput??='';
   });
  }
  const send=res.json.bind(res);
  res.json=(value:unknown)=>{
   const success=res.statusCode>=200&&res.statusCode<300;
   if(req.method==='HEAD')return send(value);
   if(success)res.locals.contractOutput=res.statusCode!==expected.status?'status':outputs[key]?(outputs[key].safeParse(value).success?'':'explicit schema'):violation(specifications[key]?.output,value);
   else res.locals.contractOutput=errorEnvelope.safeParse(value).success?'':'error envelope';
   if(!success&&res.locals.contractOutput){
    issue('error envelope',block);
    if(block)return send({error:'Response withheld by OmniShield.'});
   }
   if(success){
    const problem=responseIssue(key,value);
    const request=input(),output=fingerprint(value);
    const drift=policy.mode!=='learning'&&policy.baseline.length&&!policy.baseline.some(s=>s.input===request&&s.output===output);
    // Never turn a committed write into an apparent failure on shape drift.
    const mismatch=res.locals.contractOutput;
    const deny=problem?block:req.method==='GET'&&(mismatch?block:!!drift&&policy.mode==='strict');
    if(problem||drift||mismatch)issue(problem??(mismatch?'response contract · '+mismatch:'response drift'),deny);
    if(deny){
     res.removeHeader('Set-Cookie');res.status(502);
     return send({error:'Response withheld by OmniShield.'});
    }
    if(!problem&&!mismatch&&!res.locals.contractInput&&this.configurable(r)){
     const sample=r.samples.find(s=>s.input===request&&s.output===output);
     if(sample)sample.hits++;
     else if(r.samples.length<24)r.samples.push({input:request,output,hits:1});
    }
   }
   return send(value);
  };
  res.once('finish',()=>{
   const size=Number(res.getHeader('content-length')??0);
   if(Number.isFinite(size))r.maxOutput=Math.max(r.maxOutput,size);
  });
 }
}
