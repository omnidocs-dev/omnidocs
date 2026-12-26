import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './service-fixture.ts';

// Keep this independent of the production policy. New routes are private unless reviewed here.
const publicRoutes = new Set([
 'GET /api/health','GET /api/mode','GET /api/analytics',
 'GET /api/auth/me','GET /api/auth/registration','POST /api/auth/discover',
 'POST /api/auth/register','POST /api/auth/login','POST /api/auth/logout',
 'POST /api/auth/captcha','POST /api/auth/forgot','POST /api/auth/reset','POST /api/auth/verify',
 'GET /api/auth/zitadel/start','GET /api/auth/zitadel/callback',
 'GET /api/git/github/callback','GET /api/git/github/return.js',
 'GET /admin/api/me','POST /admin/api/captcha','POST /admin/api/login','POST /admin/api/logout',
]);
const capabilityRoutes = new Set([
 'GET /api/share/:token/workspace','POST /api/github/hooks/:key','POST /api/gitlab/hooks/:key',
 'POST /api/engineering/hooks/:space/:record','POST /api/engineering/hooks/:record',
]);

test('hosted API denies anonymous access across registered member and administrator routes',async t=>{
 const f=await fixture(t);
 const owner=await f.user('member@example.com');
 const org=await f.create(owner,'organization');
 const seen=new Set<string>();
 let checked=0;
 const layers=f.app.router.stack as unknown as {route?:{path:string|string[];methods:Record<string,boolean>;stack:{name:string}[]}}[];
 for(const {route} of layers){
  if(!route)continue;
  for(const path of [route.path].flat() as string[]){
   if(!path.startsWith('/api/')&&!path.startsWith('/admin/api/'))continue;
   const methods:string[]=Object.keys(route.methods).map(m=>m.toUpperCase());
   for(const method of methods){
    const key:string=method+' '+path;
    seen.add(key);
    assert.equal(route.stack[0].name,'enforceRouteLimit',key);
    if(publicRoutes.has(key))continue;
    const url=path.replace(/:\w+/g,org);
    const body=method==='GET'?undefined:{};
    const result=await f.call(method,url,body);
    assert.ok((capabilityRoutes.has(key)?[400,401,403,404]:[401,403]).includes(result.status),key+' '+result.status);
    assert.equal(result.headers['cache-control'],'no-store',key);
    if(path.startsWith('/admin/api/')){
     const member=await f.call(method,url,body,owner);
     assert.equal(member.status,401,key);
    }
    if(!capabilityRoutes.has(key)&&!path.startsWith('/admin/api/')){
     const invalid=method==='GET'?{cookie:'omnidocs_session=expired',csrf:owner.csrf}:{...owner,csrf:''};
     const denied=await f.call(method,url,body,invalid);
     assert.equal(denied.status,method==='GET'?401:403,key);
    }
    checked++;
   }
  }
 }
 for(const key of [...publicRoutes,...capabilityRoutes])assert.ok(seen.has(key),key);
 assert.deepEqual((await f.call('GET','/api/auth/me')).data,{user:null});
 t.diagnostic(checked+' protected routes checked out of '+seen.size);
});

test('resource authorization checks the requested kind, parent and current account',async t=>{
 const f=await fixture(t);
 const owner=await f.user('owner@example.com'),other=await f.user('other@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org);
 const space=await f.create(owner,'space',project);
 const second=await f.create(owner,'space',project);
 const page=await f.call('POST','/api/spaces/'+space+'/pages',{parent:null,content:{
  type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Internal notes'}]}],
 }},owner);
 assert.equal(page.status,201);
 const child='/pages/'+page.data.id;
 for(const [parent,account] of [[second,owner],[space,other],[org,owner],[project,owner]] as const){
  const path='/api/spaces/'+parent+child;
  for(const [method,url,body] of [['GET',path,undefined],['GET',path+'/versions/1',undefined],
   ['POST',path+'/watch',{enabled:true}]] as const){
   const response=await f.call(method,url,body,account);
   assert.equal(response.status,404);
   assert.ok(!JSON.stringify(response.data).includes('Internal notes'));
  }
 }
 assert.equal((await f.call('GET','/api/spaces/'+space+child,undefined,owner)).status,200);
});

test('export quota follows the account and template, expires and leaves other readers independent',async t=>{
 const f=await fixture(t);
 const a=await f.user('one@example.com'),b=await f.user('two@example.com');
 async function createSpace(account:typeof a){
  const org=await f.create(account,'organization'),project=await f.create(account,'project',org);
  return '/api/spaces/'+await f.create(account,'space',project)+'/workspace';
 }
 const first=await createSpace(a),second=await createSpace(b);
 for(let i=0;i<10;i++){
  const result=await f.call('HEAD',first+'/export?request='+i,undefined,a);
  assert.equal(result.status,200);
 }
 const limited=await f.call('GET',second+'/export',undefined,a);
 assert.equal(limited.status,429);
 assert.ok(Number(limited.headers['retry-after'])>0&&Number(limited.headers['retry-after'])<=60);
 assert.equal((await f.call('GET',first,undefined,a)).status,200);
 assert.equal((await f.call('GET',second+'/export',undefined,b)).status,200);
 await f.db.transaction(sql=>sql.run("UPDATE rate_limits SET expires=0 WHERE bucket LIKE 'route:user:%'"));
 assert.equal((await f.call('GET',first+'/export',undefined,a)).status,200);
});
