import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixture} from './service-fixture.ts';
import {OmniShield,responseIssue} from '../server/service/omni-shield.ts';

test('reviewed OpenAPI inventory matches every registered hosted operation',async t=>{
 const f=await fixture(t);
 const saved=JSON.parse(await readFile('docs/omnishield.openapi.json','utf8'));
 assert.deepEqual(JSON.parse(JSON.stringify(f.shield.contracts())),saved);
 assert.equal(Object.values(saved.paths as Record<string,object>).reduce((n,p)=>n+Object.keys(p).length,0),f.shield.report().routes.length);
});
test('policy changes require administrator and CSRF, shape approval is explicit and reversible',async t=>{
 const credentials={username:'test-admin',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials);
 const path='/admin/api/shield';
 const login=await f.call('POST','/admin/api/login',credentials);
 const admin={cookie:login.cookie,csrf:login.data.csrf};
 const key='GET /api/mode';
 assert.equal((await f.call('GET',path)).status,401);
 const change={action:'approve',sampleCount:1,mode:'strict',key,revision:0};
 assert.equal((await f.call('POST',path,change,{...admin,csrf:'no'})).status,403);
 assert.equal((await f.call('POST',path,change,admin)).status,409);
 assert.equal((await f.call('GET','/api/mode')).status,200);
 assert.equal((await f.call('POST',path,change,admin)).status,200);
 assert.equal((await f.call('POST',path,change,admin)).status,409);
 assert.equal((await f.call('GET','/api/mode?foo=abc')).status,422);
 const report=await f.call('GET',path,undefined,admin);
 assert.equal(report.status,200);
 assert.equal(report.data.runtime.gateway,null);
 assert.equal(report.data.runtime.limiter,true);
 assert.equal(report.data.runtime.policies,true);
 assert.equal(report.data.runtime.screening,true);
 assert.equal(report.data.runtime.saveFailed,false);
 assert.ok(report.data.runtime.savedAt);
 assert.equal(report.data.runtime.traffic.length,15);
 assert.equal(report.data.runtime.traffic.at(-1).blocks,1);
 assert.equal(report.data.routes.find((r:{key:string})=>r.key===key).blocked,1);
 assert.equal((await f.call('POST',path,{...change,revision:1,action:'rollback'},admin)).status,200);
 assert.equal((await f.call('GET','/api/mode?foo=abc')).status,200);
 f.shield.flush();
 const restored=new OmniShield(f.root);
 try{
  restored.inventory(f.app);
  assert.equal(restored.report().routes.find(r=>r.key===key)?.policy.revision,2);
  const state=JSON.stringify(restored.report());
  for(const s of [credentials.password,credentials.username,admin.csrf,'foo=abc'])assert.equal(state.includes(s),false);
 }finally{restored.close()}
});
test('screen sensitive structured fields and deny additional fields in login and share responses',()=>{
 const key='POST /api/auth/login',user={id:'1',email:'test@example.com',name:'test',verified:true};
 assert.equal(responseIssue(key,{user,csrf:'ok'}),undefined);
 assert.ok(responseIssue(key,{user:{...user,internal:true},csrf:'ok'}));
 assert.ok(responseIssue('GET /api/share/:token/workspace',{name:'test',shared:true,writable:true,files:[]}));
 assert.ok(responseIssue('GET /api/tree',{accounts:[{password_hash:'private'}]}));
 assert.equal(responseIssue('GET /api/tree',{description:'An example of a password field'}),undefined);
});
test('batch updates validate every revision before applying and firewall controls require a live gateway',async t=>{
 const credentials={username:'test-admin',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials);
 const path='/admin/api/shield';
 const login=await f.call('POST','/admin/api/login',credentials);
 const admin={cookie:login.cookie,csrf:login.data.csrf};
 const routes=['GET /api/mode','GET /api/auth/registration'].map(key=>({key,revision:0}));
 const batch={action:'batch',mode:'monitor',routes};
 const send=async(body:unknown)=>(await f.call('POST',path,body,admin)).status;
 const pause={action:'firewall',minutes:1};
 assert.equal((await f.call('POST',path,pause,{...admin,csrf:'no'})).status,403);
 assert.equal(await send(pause),409);
 assert.ok([400,422].includes(await send({...pause,minutes:60})));
 assert.equal(await send({...batch,routes:[routes[0],{key:'GET /admin/api/shield',revision:0}]}),400);
 assert.equal(await send({...batch,mode:'strict'}),409);
 assert.equal(await send({...batch,routes:[routes[0],{...routes[1],revision:1}]}),409);
 assert.equal(await send(batch),200);
 assert.equal(await send(batch),409);
 for(const {key} of routes){
  const row=f.shield.report().routes.find(r=>r.key===key)!;
  assert.equal(row.policy.mode,'monitor');
  assert.equal(row.policy.revision,1);
  assert.equal(row.rollback,true);
 }
});
test('gateway restrictions require a current expiry and confirmed release',async t=>{
 const f=await fixture(t);
 const shield=new OmniShield(f.root,'enforce',true);
 try{
  const until=Date.now()+60000,ip='192.0.2.1';
  const action={action:'release',ip,until};
  shield.ingest('ban '+JSON.stringify({IP:ip,Until:until,Reason:'test',Country:'Unknown',Since:Date.now()}));
  assert.equal(shield.report().blocks.length,1);
  let count=0;
  shield.release=async(addr,when)=>{
   assert.equal(addr,ip);assert.equal(when,until);count++;
   shield.ingest('released '+JSON.stringify(addr));return 1
  };
  await assert.rejects(shield.administer({...action,until:until-1}));
  assert.equal(count,0);
  await shield.administer(action);
  assert.equal(count,1);
  assert.equal(shield.report().blocks.length,0);
  await assert.rejects(shield.administer(action));
  assert.equal(count,1);
 }finally{shield.close()}
});
