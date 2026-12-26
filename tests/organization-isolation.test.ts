import test from 'node:test';
import assert from 'node:assert/strict';
import {tenantDatabase,fixture,createServiceApp,type Login} from './service-fixture.ts';

test('organization boundaries cover integrations, resources, version history and revocation in the same session',async t=>{
 let requests=0;
 const f=await fixture(t,undefined,o=>createServiceApp({...o,gitRead:async url=>{
  requests++;
  if(url.includes('/user/repos?'))return {data:[]};
  throw Error('Unexpected Git request');
 }}),tenantDatabase('isolation'));
 async function setup(account:Login){
  const org=await f.create(account,'organization'),project=await f.create(account,'project',org);
  const space=await f.create(account,'space',project);
  return {org,project,space,organization:'/api/organizations/'+org,git:'/api/projects/'+project+'/git',base:'/api/spaces/'+space};
 }
 const alice=await f.user('alice@example.org'),bob=await f.user('bob@example.org');
 const a=await setup(alice),b=await setup(bob);
 const get=(url:string,who=alice)=>f.call('GET',url,undefined,who);
 const post=(url:string,payload:object,who=alice)=>f.call('POST',url,payload,who);
 const name='Billing repository',token='test-credential-only';
 const link=await post(b.git,{op:'create',server:'https://github.com',token,name},bob);
 assert.equal(link.status,200);
 const connection=link.data.id;
 assert.ok(connection);
 const title='Private billing page';
 const page=await post(b.base+'/pages',{parent:null,content:{type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:title}]}]}},bob);
 assert.equal(page.status,201);
 const details='/pages/'+page.data.id;
 const ownerOnly=[b.git,'/api/projects/'+b.project+'/sources','/api/resources/'+b.space+'/access',
  ...['git','sso','jira','activity'].map(key=>b.organization+'/'+key)];
 const reads=['/workspace','/history','/timeline','/pages',details,details+'/versions/1','/engineering','/code-index','/library','/search?q=Billing'].map(path=>b.base+path);
 const dashboard=['/api/tree','/api/dashboard','/api/notifications',a.base+'/timeline',a.git];
 async function excluded(){
  for(const path of [...ownerOnly,...reads,b.organization+'/teams','/api/wiki/'+b.org]){
   assert.equal((await get(path)).status,404,path);
  }
  for(const path of dashboard){
   const result=await get(path);
   assert.equal(result.status,200,path);
   for(const secret of [b.org,b.project,b.space,title,name,connection,token])assert.ok(!JSON.stringify(result.data).includes(secret),path);
  }
 }
 for(const path of [...reads,...ownerOnly])assert.equal((await get(path,bob)).status,200,path);
 await excluded();
 const calls=requests;
 for(const payload of [{op:'browse',connection,page:1,search:''},{op:'attach',connection,projects:[{id:7,ref:'main',area:'backend'}]},
  {op:'delete',id:connection},{op:'rotate',id:connection,token:'replacement-test-token'}]){
  assert.equal((await post(a.git,payload)).status,404,payload.op);
  assert.equal((await post(b.git,payload)).status,404,payload.op);
 }
 assert.equal(requests,calls);
 assert.equal((await post(b.organization+'/sso',{disconnect:true})).status,404);
 assert.equal((await post(b.organization+'/jira',{disconnect:true})).status,404);
 assert.equal((await post('/api/activity/pulse',{resource:b.space})).status,404);
 assert.equal((await get(a.base+details)).status,404);
 const invitation=await post('/api/resources/'+b.org+'/invitations',{email:'alice@example.org',role:'viewer'},bob);
 assert.equal((await post('/api/invitations/'+invitation.data.id+'/accept',{})).status,200);
 const tree=(await get('/api/tree')).data.resources;
 assert.equal(tree.find((r:{id:string})=>r.id===a.org).role,'owner');
 assert.equal(tree.find((r:{id:string})=>r.id===b.space).role,'viewer');
 for(const path of reads)assert.equal((await get(path)).status,200,path);
 for(const path of ownerOnly)assert.equal((await get(path)).status,403,path);
 assert.equal((await post(b.git,{op:'delete',id:connection})).status,403);
 assert.equal((await post(b.organization+'/sso',{disconnect:true})).status,403);
 assert.equal((await post(a.git,{op:'browse',connection,page:1,search:''})).status,404);
 const members=(await get('/api/resources/'+b.org+'/access',bob)).data.members;
 const grant=members.find((m:{email:string})=>m.email==='alice@example.org');
 assert.equal((await f.call('DELETE','/api/memberships/'+grant.id,undefined,bob)).status,200);
 await excluded();
 const own=await get(b.git,bob);
 assert.ok(JSON.stringify(own.data).includes(name));
 assert.ok(!JSON.stringify(own.data).includes(token));
 assert.equal(requests,calls);
});

test('one owner can use both organizations without mixing approved servers, credentials or assigned source Spaces',async t=>{
 let requests=0;
 const f=await fixture(t,undefined,o=>createServiceApp({...o,gitRead:async()=>{
  requests++;
  return {data:[]};
 }}),tenantDatabase('shared_owner'));
 const owner=await f.user('shared-owner@example.org');
 await f.db.transaction(sql=>sql.run("INSERT INTO user_plans(user_id,plan_id) SELECT id,'enterprise' FROM users WHERE email=?",['shared-owner@example.org']));
 const make=async()=>{
  const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org);
  return {org,project,space:await f.create(owner,'space',project),hosts:'/api/organizations/'+org+'/git',git:'/api/projects/'+project+'/git',sources:'/api/projects/'+project+'/sources'};
 };
 const a=await make(),b=await make();
 const server='https://git.internal.example',url='https://monitor.internal.example/status';
 for(const key of ['OMNIDOCS_GIT_SERVERS','OMNIDOCS_INTEGRATION_HOSTS']){
  const old=process.env[key];
  t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
 }
 process.env.OMNIDOCS_GIT_SERVERS=JSON.stringify([{scope:a.org,url:server,provider:'github'}]);
 process.env.OMNIDOCS_INTEGRATION_HOSTS=JSON.stringify([{scope:a.project,url}]);
 const post=(path:string,data:object)=>f.call('POST',path,data,owner);
 const get=async(path:string)=>(await f.call('GET',path,undefined,owner)).data;
 const input={op:'create',name:'Private host',server,provider:'github'};
 assert.equal((await post(a.hosts,input)).status,200);
 assert.ok((await get(a.git)).servers.includes(server));
 assert.ok(!JSON.stringify(await get(b.hosts)).includes(server));
 assert.ok(!(await get(b.git)).servers.includes(server));
 const create={op:'create',name:'Team A',server,token:'test-only-token'};
 assert.equal((await post(b.git,create)).status,502);
 assert.equal(requests,0);
 const connection=(await post(a.git,create)).data.id;
 assert.ok(connection);
 const count=requests;
 assert.equal((await post(b.git,{op:'browse',connection,page:1,search:''})).status,404);
 assert.equal((await post(b.git,{op:'delete',id:connection})).status,404);
 assert.equal((await post(b.hosts,{op:'delete',id:(await get(a.hosts)).servers[0].id})).status,404);
 assert.equal(requests,count);
 assert.ok(!JSON.stringify(await get(b.git)).includes(connection));
 const source={name:'Monitor',kind:'environment',url,spaces:[b.space]};
 assert.equal((await post(a.sources,source)).status,404);
 assert.equal((await post(b.sources,source)).status,403);
 assert.equal((await post(a.sources,{...source,spaces:[a.space]})).status,200);
 assert.deepEqual((await get(b.sources)).items,[]);
});
