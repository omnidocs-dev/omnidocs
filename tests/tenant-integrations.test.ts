import {finishGitHub,startGitHub} from '../server/service/github-oauth.ts';
import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {fixture,createServiceApp,origin,request} from './service-fixture.ts';
import {availableSources} from '../server/service/engineering-sources.ts';
import {vault} from '../server/service/secret-storage.ts';
import {codeLinkUrl,mappingRepository} from '../shared/code-links.ts';
import type {Project} from '../shared/model.ts';

test('GitHub bindings, Space hooks and project sources stay within assigned Spaces',async t=>{
 const token='test-token-value',sha='a'.repeat(40);
 const repo={id:123,full_name:'team/sample',default_branch:'main'};
 const f=await fixture(t,undefined,o=>createServiceApp({...o,gitRead:async(url,value)=>{
  assert.equal(value,token);
  assert.ok(url.startsWith('https://api.github.com/'));
  if(url==='https://api.github.com/repos/team/sample')return {data:repo};
  if(url.includes('/user/repos?'))return {data:[repo]};
  if(url.includes('/repositories/123'))return {data:repo};
  if(url.includes('/commits/main'))return {data:{sha}};
  if(url.includes('/git/trees/'))return {data:{truncated:false,tree:[{sha,path:'src/a.ts',mode:'100644',type:'blob'},{sha,path:'backend/main.py',mode:'100644',type:'blob'}]}};
  if(url.includes('/git/blobs/'))return {data:{encoding:'base64',content:Buffer.from('export function hello(){}').toString('base64')}};
  throw Error('Unexpected request');
 }}));
 const user=await f.user('dev@example.org');
 const org=await f.create(user,'organization'),project=await f.create(user,'project',org);
 const space=await f.create(user,'space',project),sibling=await f.create(user,'space',project);
 const git='/api/projects/'+project+'/git',index='/api/spaces/'+space+'/code-index';
 const post=(path:string,data:object)=>f.call('POST',path,data,user);
 const get=(path:string)=>f.call('GET',path,undefined,user);
 const wrongForm=await post('/api/organizations/'+org+'/git',{op:'create',provider:'github',name:'Sample',server:'https://github.com/team/sample'});
 assert.equal(wrongForm.status,422);
 assert.match(wrongForm.data.error,/Project → Integrations.*Assign repositories.*team\/sample/);
 const {id:connection}=(await post(git,{op:'create',name:'Tools',server:'https://github.com',token})).data;
 assert.ok(connection);
 for(const search of ['team/sample','https://github.com/team/sample','https://github.com/team/sample.git/']){
  const direct=await post(git,{op:'browse',connection,search,page:1});
  assert.equal(direct.data.items[0].id,123);
  assert.equal(direct.data.more,false);
 }
 for(const search of ['https://other.invalid/team/sample','https://github.com/team/..','https://github.com/team/sample?secret=1']){
  assert.equal((await post(git,{op:'browse',connection,search,page:1})).status,502);
 }
 const browse=await post(index,{op:'browse',connection,search:'team',page:1});
 assert.equal(browse.data.items[0].url,'https://github.com/team/sample');
 assert.equal((await post(index,{op:'attach',connection,projects:[{id:123,ref:'main',area:'backend'}]})).status,200);
 assert.equal((await post(git,{op:'delete',id:connection})).status,409);
 assert.deepEqual((await get('/api/spaces/'+sibling+'/code-index')).data.repos,[]);
 const {id}=(await get(index)).data.repos[0];
 assert.equal((await post(index,{id,op:'sync'})).status,200);
 assert.equal((await get(index)).data.repos[0].sha,sha);
 assert.deepEqual((await get(index)).data.repos[0].current.pathsOnly,['backend/main.py']);
 const viewer=await f.user('reader@example.org');
 const preview=index+'/preview',file={id,sha,path:'src/a.ts'};
 assert.equal((await f.call('POST',preview,file,viewer)).status,404);
 const invite=await post('/api/resources/'+space+'/invitations',{email:'reader@example.org',role:'viewer'});
 await f.call('POST','/api/invitations/'+invite.data.id+'/accept',{},viewer);
 const content=await f.call('POST',preview,file,viewer);
 assert.equal(content.status,200);
 assert.equal(content.headers['cache-control'],'no-store');
 assert.deepEqual(content.data,{text:'export function hello(){}'});
 const batch={id,sha,paths:['src/a.ts','backend/main.py']};
 assert.equal((await f.call('POST',preview,batch,viewer)).data.files.length,2);
 assert.equal((await post(preview,{...batch,paths:['src/a.ts','outside.sql']})).status,404);
 assert.equal((await post(preview,{...batch,paths:['src/a.ts','src/a.ts']})).status,422);
 assert.equal((await f.call('POST',preview,{...file,path:'backend/main.py'},viewer)).status,200);
 assert.equal((await f.call('POST',index,{op:'sync',id},viewer)).status,403);
 assert.equal((await post('/api/spaces/'+sibling+'/code-index/preview',file)).status,404);
 assert.equal((await post(preview,{...file,sha:'b'.repeat(40)})).status,404);
 assert.equal((await post(preview,{...file,path:'other.ts'})).status,404);
 assert.equal((await post(preview,{...file,url:'https://other.invalid'})).status,422);
 const link={repository:'gitlab-inline',gitlabUrl:'https://github.com/team/sample',ref:'main',path:'src/a.ts',kind:'file' as const};
 assert.equal(codeLinkUrl(mappingRepository({} as Project,link)!,link),'https://github.com/team/sample/blob/main/src/a.ts');
 const secret=(await post(index,{op:'hook',id})).data.value;
 const body={repository:{id:123},ref:'refs/heads/main'};
 const hook=(value:string)=>request(f.app,'POST','/api/github/hooks/'+id,body,undefined,origin,'127.0.0.1',undefined,null,false,
  {'x-github-event':'push','x-hub-signature-256':'sha256='+createHmac('sha256',value).update(JSON.stringify(body)).digest('hex')});
 assert.equal((await hook('wrong')).status,404);
 assert.equal((await hook(secret)).status,202);
 assert(!JSON.stringify((await get(git)).data).includes(token));
 assert.equal((await post(index,{op:'remove',id})).status,200);
 assert.equal((await post(git,{op:'delete',id:connection})).status,200);

 const path='/api/projects/'+project+'/sources',url='https://monitor.example.org/status';
 const payload={token,url,name:'CI',kind:'environment',spaces:[space]};
 const old=process.env.OMNIDOCS_INTEGRATION_HOSTS;
 t.after(()=>{if(old===undefined)delete process.env.OMNIDOCS_INTEGRATION_HOSTS;else process.env.OMNIDOCS_INTEGRATION_HOSTS=old;});
 process.env.OMNIDOCS_INTEGRATION_HOSTS=JSON.stringify([{scope:project,url}]);
 assert.equal((await post(path,{...payload,url:'https://other.invalid'})).status,403);
 assert.equal((await post(path,{...payload,spaces:[org]})).status,404);
 assert.equal((await post(path,payload)).status,200);
 const listing=(await get(path)).data;
 assert(!JSON.stringify(listing).includes(token));
 assert.equal((await f.db.transaction(sql=>availableSources(sql,space)))[0].token,token);
 assert.deepEqual(await f.db.transaction(sql=>availableSources(sql,sibling)),[]);
 await post(path,{remove:listing.items[0].id});
 const record=randomUUID(),key=randomUUID();
 await f.db.transaction(sql=>sql.run('INSERT INTO engineering_records(space,id,revision,payload) VALUES(?,?,?,?)',
  [space,record,1,JSON.stringify({kind:'environment',sync:{checked:Date.now()}})]));
 assert.equal((await post(path,{...payload,record,hook:key})).status,200);
 const trigger=(suffix:string)=>request(f.app,'POST','/api/engineering/hooks/'+suffix,body,undefined,origin,'127.0.0.1',undefined,null,false,{'x-gitlab-token':key});
 assert.equal((await trigger(record)).status,404);
 assert.equal((await trigger(sibling+'/'+record)).status,404);
 assert.equal((await trigger(space+'/'+record)).status,202);
 await post(path,{remove:(await get(path)).data.items[0].id});
 assert.deepEqual(await f.db.transaction(sql=>availableSources(sql,space)),[]);
});

test('legacy git index stays bound to its original Space and cannot be browsed with a shared token',async t=>{
 const f=await fixture(t),user=await f.user('legacy@example.org');
 const org=await f.create(user,'organization'),project=await f.create(user,'project',org),space=await f.create(user,'space',project);
 const id=crypto.randomUUID(),server='https://git.example.test';
 await f.db.transaction(async sql=>{
  const secret=vault(sql).seal('git_indexes:'+id,JSON.stringify({server,project:7,value:'legacy-token'}));
  await sql.run("INSERT INTO git_indexes(id,space,server,project_id,project,revision,secret,rules,history) VALUES(?,?,?,?,?,?,?,'{}','[]')",
   [id,space,server,7,JSON.stringify({path:'test/old'}),'main',secret]);
 });
 await f.close();
 const app=await createServiceApp({root:f.root,origin});
 try{
  const {connections,bindings}=(await request(app.app,'GET','/api/projects/'+project+'/git',undefined,user)).data;
  assert.equal(connections[0].legacy,true);
  assert.equal(bindings[0].space,space);
  assert.equal((await request(app.app,'POST','/api/spaces/'+space+'/code-index',{op:'browse',connection:connections[0].id,search:'',page:1},user)).status,403);
 }finally{await app.close();}
});

test('organization installs a private Git host, project shares selected revisions with current and future Spaces only',async t=>{
 const server='https://git.corp.example',token='test-enterprise-token';
 const repo=(id:number)=>({id,full_name:'company/service'+id,default_branch:'main'});
 const f=await fixture(t,undefined,o=>createServiceApp({...o,gitRead:async(url,value,signal,ca,bearer)=>{
  assert.equal(value,token);
  assert.equal(bearer,true);
  assert.ok(url.startsWith(server+'/api/v3/'));
  if(url.includes('/user/repos?'))return {data:[repo(1),repo(2),repo(3)]};
  if(url.includes('/commits/'))return {data:{sha:'a'.repeat(40)}};
  return {data:repo(Number(url.split('/').pop()))};
 }}));
 const user=await f.user('scope@example.org');
 const org=await f.create(user,'organization'),project=await f.create(user,'project',org);
 const other=await f.create(user,'project',org);
 const old=process.env.OMNIDOCS_GIT_SERVERS;
 t.after(()=>{if(old===undefined)delete process.env.OMNIDOCS_GIT_SERVERS;else process.env.OMNIDOCS_GIT_SERVERS=old;});
 process.env.OMNIDOCS_GIT_SERVERS=JSON.stringify([{scope:org,url:server,provider:'github'}]);
 const post=(path:string,data:object)=>f.call('POST',path,data,user);
 const get=async(path:string)=>(await f.call('GET',path,undefined,user)).data;
 const git='/api/projects/'+project+'/git',hosts='/api/organizations/'+org+'/git';
 const space=await f.create(user,'space',project);
 const index=(s:string)=>'/api/spaces/'+s+'/code-index';
 const create={op:'create',name:'Company',server};
 assert.ok(!(await get(git)).servers.includes(server));
 assert.equal((await post(git,{...create,token})).status,502);
 assert.equal((await post(hosts,{...create,server:'https://other.invalid'})).status,403);
 assert.equal((await post(hosts,create)).status,200);
 assert.ok((await get(git)).servers.includes(server));
 const {id:connection}=(await post(git,{...create,token})).data;
 assert.ok(connection);
 const browse={op:'browse',connection,page:1,search:''};
 assert.equal((await post(git,browse)).data.items.length,3);
 assert.equal((await post('/api/projects/'+other+'/git',browse)).status,404);
 const attach={op:'attach',connection,projects:[1,2].map(id=>({id,ref:'main',area:'backend'}))};
 assert.equal((await post(git,attach)).status,200);
 assert.equal((await post(git,attach)).status,409);
 const later=await f.create(user,'space',project);
 for(const id of [space,later]){
  const result=await get(index(id));
  assert.deepEqual(result.repos.map((r:any)=>r.project.url).sort(),[1,2].map(i=>server+'/'+repo(i).full_name));
  assert.ok(!JSON.stringify(result).includes(token));
  assert.equal((await post(index(id),{op:'remove',id:result.repos[0].id})).status,409);
 }
 const sibling=await f.create(user,'space',other);
 assert.deepEqual((await get(index(sibling))).repos,[]);
 const remove={op:'delete',id:(await get(hosts)).servers[0].id};
 assert.equal((await post(hosts,remove)).status,409);
 const settings=await get(git);
 assert.equal(settings.shared.length,2);
 assert.deepEqual(settings.bindings,[]);
 for(const r of settings.shared)assert.equal((await post(git,{op:'unassign',id:r.id})).status,200);
 for(const id of [space,later])assert.deepEqual((await get(index(id))).repos,[]);
 assert.equal((await post(git,{op:'delete',id:connection})).status,200);
 assert.equal((await post(hosts,remove)).status,200);
});

test('GitHub browser authorization binds the project, account, state, PKCE verifier and redirect',async t=>{
 const env=['OMNIDOCS_GITHUB_CLIENT_ID','OMNIDOCS_GITHUB_CLIENT_SECRET'];
 for(const key of env){
  const before=process.env[key];
  t.after(()=>{if(before===undefined)delete process.env[key];else process.env[key]=before;});
 }
 process.env.OMNIDOCS_GITHUB_CLIENT_ID='demo-id';
 process.env.OMNIDOCS_GITHUB_CLIENT_SECRET='demo-secret';
 const f=await fixture(t);
 const context='git-oauth:project:user';
 const start=await f.db.transaction(async sql=>startGitHub(sql,origin,context,true));
 assert.ok(!JSON.stringify(start).includes('demo-secret'));
 const url=new URL(start.url);
 assert.equal(url.searchParams.get('scope'),'repo');
 assert.equal(url.searchParams.get('redirect_uri'),origin+'/api/git/github/callback');
 const input={...start,code:'one-use-code'};
 const exchange=await f.db.transaction(async sql=>{
  assert.throws(()=>finishGitHub(sql,origin,'git-oauth:other:user',input));
  assert.throws(()=>finishGitHub(sql,origin,context,{...input,state:'x'.repeat(43)}));
  return finishGitHub(sql,origin,context,input,async(target,opts)=>{
   assert.equal(target,'https://github.com/login/oauth/access_token');
   const body=opts!.body as URLSearchParams;
   assert.equal(body.get('client_secret'),'demo-secret');
   assert.equal(createHash('sha256').update(body.get('code_verifier')!).digest('base64url'),url.searchParams.get('code_challenge'));
   return Response.json({access_token:'test-value'});
  });
 });
 assert.equal(await exchange(),'test-value');
});

test('a project can select GitHub and GitLab repositories before creating its first Space',async t=>{
 const f=await fixture(t,undefined,o=>createServiceApp({...o,gitRead:async(url,token)=>{
  const hub=url.startsWith('https://api.github.com/');
  assert.equal(token,hub?'github-value':'gitlab-value');
  if(url.includes('/commits/'))return {data:hub?{sha:'a'.repeat(40)}:{id:'b'.repeat(40)}};
  const item=hub?{id:7,full_name:'team/site'}:{id:7,path_with_namespace:'team/api',web_url:'https://gitlab.com/team/api'};
  return {data:url.includes('?')?[item]:item};
 }}));
 const user=await f.user('team@example.org');
 const org=await f.create(user,'organization'),project=await f.create(user,'project',org);
 const path='/api/projects/'+project+'/git';
 for(const name of ['github','gitlab']){
  const res=await f.call('POST',path,{op:'create',name,token:name+'-value',server:'https://'+name+'.com'},user);
  assert.equal(res.status,200);
  const connection=res.data.id;
  const result=await f.call('POST',path,{op:'attach',connection,projects:[{id:7,ref:'main',area:'backend'}]},user);
  assert.equal(result.status,200);
  assert.equal((await f.call('POST',path,{op:'delete',id:connection},user)).status,409);
 }
 const space=await f.create(user,'space',project);
 const data=(await f.call('GET','/api/spaces/'+space+'/code-index',undefined,user)).data;
 assert.deepEqual(data.repos.map((r:any)=>r.project.path).sort(),['team/api','team/site']);
});

test('organization requests without environment configuration need explicit site approval before Git traffic',async t=>{
 const admin={username:'site-operator',password:'Separate-Admin-Password-123'};
 const server='https://git.corp.example:8443/tools';
 let calls=0;
 const f=await fixture(t,admin,o=>createServiceApp({...o,gitRead:async url=>{
  calls++;assert.ok(url.startsWith(server+'/api/v4/projects?'));return {data:[]};
 }}));
 const user=await f.user('approval@example.org'),org=await f.create(user,'organization'),project=await f.create(user,'project',org);
 const hosts='/api/organizations/'+org+'/git',git='/api/projects/'+project+'/git',review='/admin/api/git-servers';
 const login=await f.call('POST','/admin/api/login',admin);
 const operator={cookie:login.cookie,csrf:login.data.csrf};
 const create={op:'create',server:server+'/',provider:'gitlab',name:'Team'};
 for(const value of ['http://example.org','https://user:token@example.org','https://gitlab.com','https://example.org?token=a'])
  assert.equal((await f.call('POST',hosts,{...create,server:value},user)).status,422);
 assert.equal((await f.call('POST',hosts,create,user)).status,200);
 const item=(await f.call('GET',hosts,undefined,user)).data.servers[0];
 assert.equal(item.status,'pending');
 const request={id:item.id,scope:org,server,provider:'gitlab',approve:true};
 assert.equal((await f.call('POST',review,request,user)).status,401);
 const connect={op:'create',name:'Git',server,token:'fixture-value'};
 assert.equal((await f.call('POST',git,connect,user)).status,502);
 assert.equal(calls,0);
 assert.equal((await f.call('GET',review,undefined,operator)).data[0].server,server);
 assert.equal((await f.call('POST',review,{...request,server:'https://other.invalid'},operator)).status,409);
 assert.equal((await f.call('POST',review,request,operator)).status,200);
 assert.ok((await f.call('GET',git,undefined,user)).data.servers.includes(server));
 const connection=(await f.call('POST',git,connect,user)).data.id;
 assert.ok(connection);assert.equal(calls,1);
 assert.equal((await f.call('POST',review,{...request,approve:false},operator)).status,200);
 assert.equal((await f.call('POST',git,{op:'browse',connection,page:1,search:''},user)).status,409);
 assert.equal(calls,1);
});
