import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,createServiceApp,request,origin} from './service-fixture.ts';
import {analyze} from '../server/service/git-indexer.ts';
import {rulesSchema,eligible} from '../shared/code-index.ts';
import type {GitRead} from '../server/service/git-client.ts';
const rules=rulesSchema.parse({});
test('Go, TS, JS and Vue declarations are indexed without code bodies',()=>{
 const go=analyze('internal/a.go','package a\ntype Repo interface { Save() error }\ntype Handler struct{r Repo}\nfunc(h *Handler) Run(){println("no-content")}',rules);
 assert.deepEqual(go.map(x=>x.name),['Repo','Save','Handler','Run']);
 assert.equal(go[3].owner,'Handler');assert.ok(go[2].refs.includes('Repo'));
 assert.ok(!JSON.stringify(go).includes('no-content'));
 assert.deepEqual(analyze('client.ts','export class Client {private send() {} load(id:number):void{} }',{...rules,private:false}).map(x=>x.name),['Client','load']);
 assert.equal(analyze('order.js','export const submit = () => {}',rules)[0].kind,'function');
 assert.deepEqual(analyze('Cart.vue','<template><p/></template>\n<script setup lang="ts">\nfunction save(id:number){}\n</script>',rules).map(x=>[x.name,x.line]),[['Cart',1],['save',3]]);
 for(const f of ['node_modules/x.js','test/a.ts','a_test.go','a.pb.go','generated/x.ts'])assert.equal(eligible(f,rules),false);
});
import {gitIntegration} from '../server/service/git-integration.ts';
test('multi-repo sync is scoped, incremental, encrypted and preserves the previous index on failure',async t=>{
 const server='https://git.internal:8443/gitlab';
 process.env.OMNIDOCS_GITLAB_SERVERS=JSON.stringify([{url:server}]);
 t.after(()=>{delete process.env.OMNIDOCS_GITLAB_SERVERS;});
 let version=1,reads=0,broken=false;
 const token='super-secret-token';
 const repo=(id:number)=>({id,path_with_namespace:'team/project'+id,web_url:server+'/team/project'+id,default_branch:'main'});
 const read:GitRead=async(url,value)=>{
  assert.ok(url.startsWith(server+'/api/v4/'));assert.equal(value,token);
  const u=new URL(url),id=Number(u.pathname.split('/projects/')[1]?.split('/')[0]);
  if(broken)throw Error(token);
  const sha=String(version).repeat(40);
  if(u.pathname.endsWith('/projects'))return {data:[repo(1),repo(2)]};
  if(url.includes('/commits/'))return {data:{id:sha}};
  if(url.includes('/tree?')){assert.equal(u.searchParams.get('ref'),sha);return {data:[{id:sha,path:'src/a.ts',type:'blob'},
   ...['backend/main.py','docs/about.md','tests/check.ts','images/icon.svg','vendor/hidden.py'].map(path=>({id:sha,path,type:'blob'})),
   {id:sha,path:'link.ts',type:'blob',mode:'120000'},{id:sha,path:'lib/module',type:'commit'}]};}
  if(url.includes('/blobs/')){reads++;return {data:{encoding:'base64',content:Buffer.from('export function run(){return '+version+'}').toString('base64')}};}
  return {data:repo(id)};
 };
 const f=await fixture(t,undefined,o=>createServiceApp({...o,gitRead:read}));
 const owner=await f.user('owner@example.com'),other=await f.user('peer@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const url='/api/spaces/'+space+'/code-index';
 async function post(input:object,status=200){
  const res=await f.call('POST',url,input,owner);assert.equal(res.status,status,JSON.stringify(res.data));return res.data;
 }
 const get=async()=>{const r=await f.call('GET',url,undefined,owner);assert.equal(r.status,200);assert.ok(!JSON.stringify(r.data).includes(token));return r.data.repos;};
 const endpoint='/api/projects/'+project+'/git';
 const create={op:'create',name:'GitLab',server,token};
 assert.equal((await f.call('POST','/api/organizations/'+org+'/git',{op:'create',name:'Internal',server},owner)).status,200);
 assert.equal((await f.call('POST',endpoint,{...create,server:'https://other.invalid'},owner)).status,502);
 const connection=(await f.call('POST',endpoint,create,owner)).data.id;
 assert.ok(connection);
 const browse={op:'browse',connection,page:1,search:'team'};
 const sibling=await f.create(owner,'project',org),otherSpace=await f.create(owner,'space',sibling);
 assert.equal((await f.call('POST','/api/spaces/'+otherSpace+'/code-index',browse,owner)).status,404);
 assert.equal((await f.call('GET',endpoint,undefined,other)).status,404);
 assert.equal((await post(browse)).items.length,2);
 const attach={op:'attach',connection,projects:[1,2].map(id=>({id,ref:'main',area:id===1?'backend':'frontend'}))};
 await post(attach);await post(attach,409);
 const repos=await get();assert.equal(repos.length,2);
 const {id}=repos[0];
 assert.equal((await f.call('GET',url,undefined,other)).status,404);
 const invite=await f.call('POST','/api/resources/'+space+'/invitations',{email:'peer@example.com',role:'editor'},owner);
 await f.call('POST','/api/invitations/'+invite.data.id+'/accept',{},other);
 assert.equal((await f.call('POST',url,{op:'sync',id},other)).status,403);
 assert.ok((await f.db.transaction(sql=>sql.all<{secret:string}>('select secret from git_indexes'))).every(r=>r.secret.startsWith('od:')&&!r.secret.includes(token)));
 const configure={op:'configure',id,previous:JSON.stringify(repos[0].rules),rules:{...repos[0].rules,interval:10,scopes:[{entity:'system.main',path:'src'}]}};
 await post(configure);await post(configure,409);
 await post({op:'sync',id});await post({op:'sync',id});
 assert.equal(reads,1);
 assert.deepEqual((await get()).find((r:any)=>r.id===id).current.pathsOnly,['backend/main.py','docs/about.md','tests/check.ts','images/icon.svg','link.ts','lib/module']);
 version++;await post({op:'sync',id});
 const notices=async()=>(await f.call('GET','/api/notifications',undefined,owner)).data;
 const notice=(await notices()).find((n:{kind:string})=>n.kind==='code');
 assert.equal(notice.thread,id);
 await f.call('POST','/api/notifications/read',{ids:[notice.id]},owner);
 assert.equal((await notices())[0].seen,1);
 const changed=(await get())[0];assert.equal(changed.changes,1);assert.equal(changed.status,'ready');
 broken=true;await post({op:'sync',id});
 const stale=(await get())[0];assert.equal(stale.status,'failed');assert.deepEqual(stale.current,changed.current);
 await post({op:'ack',id,sha:'wrong'},409);
 broken=false;await post({op:'sync',id});
 await post({op:'ack',id,sha:changed.sha});assert.equal((await get())[0].changes,0);
 assert.equal((await notices()).length,0);
 assert.equal((await f.call('POST',endpoint,{op:'rotate',id:connection,token:'incorrect-token'},owner)).status,502);
 const hook=await post({op:'hook',id});
 const push=(secret:string,ref='main')=>request(f.app,'POST','/api/gitlab/hooks/'+id,{object_kind:'push',project:{id:changed.project.id},ref:'refs/heads/'+ref},undefined,origin,'127.0.0.1',undefined,null,false,{'x-gitlab-token':secret});
 assert.equal((await push('wrong')).status,404);
 assert.equal((await push(hook.value,'other')).status,404);
 assert.equal((await push(hook.value)).status,202);
 version=3;
 const worker=gitIntegration(f.db,origin,read);
 try{await worker.tick();}finally{await worker.close();}
 assert.equal((await get())[0].sha,'3'.repeat(40));
 await post({op:'disable-hook',id});assert.equal((await push(hook.value)).status,404);
 await post({op:'remove',id});assert.equal((await get()).length,1);
});

import {coverage,metrics,percentage,traces,scoped} from '../shared/code-coverage.ts';
import {compileModel} from '../shared/model.ts';
import {genericWorkspace} from './fixtures/projects.ts';
import {modelUrl} from '../shared/pages.ts';
import type {RepoReport} from '../shared/code-index.ts';
test('coverage counts exact file, project, revision and method identity, excludes ignored and missing symbols',()=>{
 const model=compileModel(genericWorkspace('demo','Demo',['Reader','Order','Store'],'VM'));
 const file='internal/order/order.go';
 const entity=model.entities.find(e=>e.kind==='code')!;
 const url='https://git.internal/group/orders';
 entity.code=[{repository:'gitlab-inline',gitlabUrl:url,ref:'main',kind:'file',path:file,symbol:'Handler'}];
 entity.implementation={methods:['Run(cmd Command) error'],packageName:'order'};
 entity.properties['omnidocs.type']='struct';entity.body='';entity.description='order · struct Handler';
 const src='package order\ntype Handler struct{}\nfunc(h Handler) Run(cmd Command) error {return nil}\ntype Command struct{ID int}\nfunc register(){ r.GET("/orders/:id", get) }';
 const snapshot=(text:string)=>({sha:'a',at:10,files:{[file]:{sha:'b',symbols:analyze(file,text,rules)}}});
 const repo:RepoReport={project:{url,path:'group/orders',id:1,branch:'main'},ref:'main',id:'backend',history:[],last:1,changes:0,hook:false,status:'ready',rules:{...rules,scopes:[{entity:'demo-component',path:'internal/order'}]},current:snapshot(src)};
 assert.equal(coverage(model,{...repo,current:undefined},'s').broken.length,0);
 assert.equal(coverage(model,{...repo,rules:{...repo.rules,root:'elsewhere'},current:snapshot('package order')},'s').broken.length,0);
 assert.equal(coverage(model,{...repo,current:snapshot('package order')},'s').broken.length,1);
 const result=coverage(model,repo,'s');
 const m=metrics(result.rows);
 assert.deepEqual(m['Mapped symbols'],[2,4]);assert.deepEqual(m['C3 directories'],[1,1]);
 assert.deepEqual(m['With documentation'],[0,4]);assert.deepEqual(m.Dependencies,[0,1]);
 assert.deepEqual(m['API operations'],[0,1]);
 assert.equal(scoped(result,'demo-component').length,5);
 assert.equal(percentage([0,0]),'—');
 for(const r of [{...repo,ref:'other'},{...repo,project:{...repo.project,url:url+'-other'}}]){
  assert.deepEqual(metrics(coverage(model,r,'s').rows)['Mapped symbols'],[0,4]);
 }
 const api={name:'GET /orders/{id}',kind:'operation',detail:'',url:'operation'};
 const trace=traces([api], [{from:'operation',to:modelUrl('s','entity',entity.id),kind:'reference',label:'Implementation'}]);
 const linked=metrics(coverage(model,repo,'s',trace).rows);
 assert.deepEqual(linked['API operations'],[1,1]);
 assert.deepEqual(linked['Linked artifacts'],[2,2]);assert.deepEqual(linked['With documentation'],[2,4]);
 repo.baseline=repo.current;
 repo.current=snapshot('package order\ntype Handler struct{ ID int }\ntype NewType int');
 const diff=coverage(model,repo,'s');
 assert.equal(diff.rows.filter(r=>r.state==='removed').length,4);
 assert.equal(diff.rows.find(r=>r.symbol.name==='Handler')?.state,'changed');
 assert.deepEqual(metrics(diff.rows)['Mapped symbols'],[1,2]);
 repo.rules.ignored=[{key:diff.rows.find(r=>r.state==='added')!.symbol.key,reason:'generated'}];
 assert.deepEqual(metrics(coverage(model,repo,'s').rows)['Mapped symbols'],[1,1]);
});
