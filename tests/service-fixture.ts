import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Duplex,PassThrough} from 'node:stream';
import {ServerResponse,type IncomingMessage} from 'node:http';
import type {Socket} from 'node:net';
import type {Express} from 'express';
import {createServiceApp as createApp,type Mail,type ServiceOptions} from '../server/service/app.ts';
const origin='http://127.0.0.1:4174',password='Correct-Horse-Blue-123';
// The upgrade runner provisions independent databases on a disposable loopback cluster.
export function tenantDatabase(name:'isolation'|'shared_owner'|'identity'){
 if(process.env.OMNI_TEST_TENANTS!=='postgres')return undefined;
 const {PGPORT,PGPASSWORD}=process.env;
 assert.ok(PGPORT&&/^\d+$/.test(PGPORT)&&PGPASSWORD&&/^[a-f0-9]{48}$/.test(PGPASSWORD));
 return 'postgresql://compat:'+PGPASSWORD+'@127.0.0.1:'+PGPORT+'/'+name;
}

type Login={cookie:string;csrf:string};
const appDatabases=new WeakMap<Express,Awaited<ReturnType<typeof createApp>>['db']>();
const createServiceApp=async(options:ServiceOptions)=>{
 const service=await createApp(options);appDatabases.set(service.app,service.db);return service;
};
type TestCaptcha={id:string;answer:string};
async function seedCaptcha(app:Express,purpose:string,client='127.0.0.1',expires=Date.now()+180_000){
 const {secret,digest}=await import('../server/service/security.ts');
 const id=secret(),answer='123456';
 await appDatabases.get(app)!.transaction(sql=>sql.run('INSERT INTO captcha_challenges(id,purpose,client,answer,expires) VALUES(?,?,?,?,?)',
  [id,purpose,client,digest(id+answer),expires]));
 return {id,answer};
}
async function request(app:Express,method:string,url:string,body?:unknown,session?:Login,requestOrigin=origin,remoteAddress='127.0.0.1',forwardedFor?:string,captcha?:TestCaptcha|null,compress=false,headers:Record<string,string>={}){
 const purpose=({ '/api/auth/login':'login','/api/auth/register':'register','/admin/api/login':'admin'} as Record<string,string>)[url];
 if(captcha===undefined&&method==='POST'&&purpose)captcha=await seedCaptcha(app,purpose,forwardedFor??remoteAddress);
 let output='';const socket=new Duplex({read(){},write(chunk,_encoding,callback){output+=chunk.toString();callback();}});const req=new PassThrough() as unknown as IncomingMessage;Object.defineProperty(socket,'remoteAddress',{value:remoteAddress});req.socket=socket as Socket;
 req.httpVersion='1.1';req.httpVersionMajor=1;req.httpVersionMinor=1;req.method=method;req.url=url;req.headers={...headers,host:'127.0.0.1:4174',origin:requestOrigin,...(forwardedFor?{'x-forwarded-for':forwardedFor}:{}),...(captcha?{'x-omnidocs-captcha-id':captcha.id,'x-omnidocs-captcha-answer':captcha.answer}:{}),...(session?{cookie:session.cookie,'x-omnidocs-token':session.csrf}:{})};
 const serialized=body===undefined?null:Buffer.from(JSON.stringify(body));
 const wireBody=compress&&serialized?gzipSync(serialized):serialized;
 if(wireBody){req.headers['content-type']='application/json';req.headers['content-length']=String(wireBody.length);}
 if(compress)req.headers['content-encoding']='gzip';
 const res=new ServerResponse(req);res.assignSocket(socket as Socket);
 await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error(`${url}: request timed out`)),10000);res.on('finish',()=>{clearTimeout(timer);resolve();});res.on('error',reject);app(req,res);if(wireBody)req.push(wireBody);req.push(null);});socket.destroy();
 return{status:res.statusCode,data:String(res.getHeader('content-type')).includes('application/json')?method==='HEAD'?undefined:JSON.parse(output.split('\r\n\r\n').slice(1).join('\r\n\r\n')):undefined,cookie:String(res.getHeader('set-cookie')??'').split(';')[0],setCookie:String(res.getHeader('set-cookie')??''),headers:res.getHeaders()};
}
async function fixture(t:{after:(fn:()=>Promise<void>)=>void},admin?:ServiceOptions['admin'],factory= createApp,databaseURL?:string,fixtureOrigin=origin){const root=await mkdtemp(path.join(tmpdir(),'omnidocs-service-')),mail:Mail[]=[];const service=await factory({root,origin:fixtureOrigin,admin,databaseURL,mail:async message=>{mail.push(message);}});appDatabases.set(service.app,service.db);let closed=false;const close=async()=>{if(!closed){closed=true;await service.close();}};t.after(async()=>{await close();await rm(root,{recursive:true,force:true});});
 const call=(method:string,url:string,body?:unknown,session?:Login)=>request(service.app,method,url,body,session,fixtureOrigin);
 async function user(email:string){assert.equal((await call('POST','/api/auth/register',{email,name:email.split('@')[0],password})).status,202);await service.drainMail();const message=mail.find(m=>m.to===email&&m.text.includes('/verify/'))!;assert(message);assert.equal((await call('POST','/api/auth/verify',{token:message.text.match(/verify\/(\S+)/)![1],password})).status,200);const login=await call('POST','/api/auth/login',{email,password});assert.equal(login.status,200);assert(login.setCookie.includes('HttpOnly'));assert(login.setCookie.includes('SameSite=Lax'));return{cookie:login.cookie,csrf:login.data.csrf};}
 async function create(session:Login,kind:string,parentId?:string){const result=await call('POST','/api/resources',{kind,parentId,name:`${kind} example`,description:'Private independent documentation'},session);assert.equal(result.status,201,JSON.stringify(result.data));return result.data.id as string;}
 return{...service,root,mail,call,user,create,close};}
export {origin,password,createServiceApp,seedCaptcha,request,fixture,type Login,type TestCaptcha,type Mail};
