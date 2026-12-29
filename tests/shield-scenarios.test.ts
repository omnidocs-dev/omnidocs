import test from 'node:test';
import assert from 'node:assert/strict';

import {randomUUID} from 'node:crypto';
import {fixture,request,origin} from './service-fixture.ts';

test('contract scenarios for external callbacks, mail, directory and sources',async t=>{
 const credentials={username:'test-admin',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials);
 const ok=(r:{status:number,data:unknown},status=200)=>assert.equal(r.status,status,JSON.stringify(r.data));
 ok(await f.call('POST','/admin/api/captcha',{}));
 for(const path of ['callback?code=example&state=example','return.js'])ok(await f.call('GET','/api/git/github/'+path));
 const owner=await f.user('admin@example.com'),org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 ok(await f.call('POST','/api/auth/resend',{},owner));
 const directory='/api/organizations/'+org+'/teams';
 const team=await f.call('POST',directory,{kind:'team',name:'Platform',fields:{Members:'admin@example.com'},links:[],revision:0},owner);
 ok(team);
 const history=directory+'/'+team.data.id+'/history';
 ok(await f.call('GET',history,undefined,owner));
 ok(await f.call('POST',history,{action:'pin',revision:team.data.revision,pinned:true},owner));
 const record=randomUUID(),hook=randomUUID(),source={space,name:'Example',kind:'repo',url:'https://example.test/data'};
 const prev=process.env.OMNIDOCS_ENGINEERING_SOURCES;
 t.after(()=>{if(prev===undefined)delete process.env.OMNIDOCS_ENGINEERING_SOURCES;else process.env.OMNIDOCS_ENGINEERING_SOURCES=prev});
 process.env.OMNIDOCS_ENGINEERING_SOURCES=JSON.stringify([source,{...source,name:'Sync',record,hook}]);
 t.mock.method(globalThis,'fetch',async()=>Response.json({files:[{filename:'index.ts'}]}));
 ok(await request(f.app,'POST','/api/engineering/hooks/'+record,{},undefined,origin,'127.0.0.1',undefined,null,false,{'x-gitlab-token':hook}),202);
 ok(await f.call('POST','/api/spaces/'+space+'/engineering/preview',{name:source.name,kind:source.kind,fields:{}},owner));
 const login=await f.call('POST','/admin/api/login',credentials);
 ok(login);
 const admin={cookie:login.cookie,csrf:login.data.csrf};
 const config={host:'smtp.example.test',port:587,security:'starttls',sender:'OmniDocs',from:'docs@example.com',username:'sender',password:'Unique SMTP password',enabled:false};
 t.mock.method((await import(String('nodemailer/lib/mailer'))).default.prototype,'sendMail',async()=>({messageId:'synthetic'}));
 ok(await f.call('POST','/admin/api/mail',config,admin));
 ok(await f.call('POST','/admin/api/mail/test',{to:'admin@example.com'},admin));
});

test('request and response contracts reject extra fields and repeated parameters',async t=>{
 const f=await fixture(t);
 const session=await f.user('member@example.com');
 assert.equal((await f.call('POST','/api/resources',{kind:'organization',name:'Example',description:'Test',extra:true},session)).status,422);
 assert.equal((await f.call('GET','/api/dashboard?offset=1&offset=2',undefined,session)).status,422);
 const {specifications,violation}=await import('../server/service/shield-validation.ts');
 const schema=specifications['GET /api/notifications'].output;
 assert.equal(violation(schema,[]),'');
 assert.ok(violation(schema,[{privateKey:'unexpected'}]));
});

test('public endpoints reject ambiguous query values and invalid request bodies',async t=>{
 const f=await fixture(t,{username:'test-admin',password:'Separate-Admin-Password-123'});
 for(const path of ['/admin/api/me','/api/analytics','/api/auth/me','/api/auth/registration','/api/auth/zitadel/callback','/api/auth/zitadel/start','/api/git/github/callback','/api/git/github/return.js','/api/health']){
  const res=await f.call('GET',path+'?state=one&state=two');
  assert.equal(res.status,422,path);
  assert.equal(typeof res.data.error,'string');
 }
 for(const path of ['/admin/api/captcha','/api/auth/captcha','/api/auth/forgot','/api/auth/logout']){
  const res=await f.call('POST',path,{unexpected:true});
  assert.equal(res.status,422,path);
  assert.equal(typeof res.data.error,'string');
 }
});
