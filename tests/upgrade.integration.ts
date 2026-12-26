import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cp,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {fixture,origin,request,password,type Login} from './service-fixture.ts';
import {createServiceApp} from '../server/service/app.ts';
import {guardedUpgrade,inspectStorage} from '../server/service/compatibility.ts';
import {connectDatabase,migrate} from '../server/service/database.ts';
import {modelUrl} from '../shared/pages.ts';

const baseline=process.env.OMNI_TEST_BASE!;
const postgres=process.env.OMNI_TEST_ENGINE==='postgres';
const dbUrl=(name:string)=>postgres?`postgresql://compat:${process.env.PGPASSWORD}@127.0.0.1:${process.env.PGPORT}/${name}`:undefined;
test('fda3691 → candidate → previous reader and isolated restore ('+process.env.OMNI_TEST_ENGINE+')',async t=>{
 const old:typeof import('../server/service/app.ts')=await import(pathToFileURL(path.join(baseline,'server/service/app.ts')).href);
 const initial=await fixture(t,undefined,old.createServiceApp,dbUrl('legacy'));
 const owner=await initial.user('author@example.com'),peer=await initial.user('peer@example.com');
 const org=await initial.create(owner,'organization'),project=await initial.create(owner,'project',org);
 const space=await initial.create(owner,'space',project);
 const grant=await initial.call('POST','/api/resources/'+space+'/invitations',{email:'peer@example.com',role:'editor'},owner);
 assert.equal((await initial.call('POST','/api/invitations/'+grant.data.id+'/accept',{},peer)).status,200);
 let service:Awaited<ReturnType<typeof createServiceApp>>=initial;
 const check=(root:string)=>service.db.transaction(sql=>inspectStorage(sql,service.db.kind,root),'read');
 async function api(endpoint:string,body?:unknown,user:Login=owner,status=200){
  const res=await request(service.app,body===undefined?'GET':'POST','/api/spaces/'+space+endpoint,body,user);
  assert.equal(res.status,status,endpoint+' '+JSON.stringify(res.data).slice(0,160));
  return res.data;
 }
 const command={op:'entity.update',id:'system.main',kind:'system',viewId:'SystemContext',name:'سامانه',description:'Original',technology:''};
 const first=await api('/workspace');
 const saved=await api('/edits',{revision:first.revision,commands:[command]});
 await api('/history/settings',{required:true,emails:['peer@example.com']});
 const proposal=await api('/history/proposals',{revision:saved.revision,title:'Review',commands:[{...command,description:'Updated'}]},owner,201);
 const ref=modelUrl(space,'entity','system.main');
 const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Orders'}]},
  {type:'reference',attrs:{category:'API reference'}},{type:'paragraph',content:[{type:'text',text:'سامانه',marks:[{type:'link',attrs:{href:ref}}]}]},
  {type:'diagram',attrs:{id:'SystemContext'}}]};
 const {id}=await api('/pages',{parent:null,content},owner,201);
 const page='/pages/'+id;
 await api(page+'/comments',{version:1,body:'Review this'});
 await api(page+'/manage',{action:'policy',policy:{inherit:false,rules:[]}});
 await api('/pages/writing/new-root',{base:0,revision:null,content});
 await api(page+'/live?base=1',{client:crypto.randomUUID(),from:0,steps:[{stepType:'replace',from:1,to:1,slice:{content:[{type:'text',text:'Draft '}]}}]});
 const published=await api(page);
 const before=await check(initial.root);
 assert.deepEqual(before.errors,[]);assert.deepEqual(before.warnings,[]);assert.equal(before.migration,0);
 await initial.close();
 const manifest=path.join(baseline,'before.json');
 const audit=(args:string[])=>JSON.parse(execFileSync(process.execPath,['--import','tsx','server/check-compatibility.ts',...args],{
  env:{...process.env,OMNIDOCS_SERVICE_DATA:initial.root,DATABASE_URL:dbUrl('legacy')},encoding:'utf8'
 }));
 const reference=audit([]);
 assert.deepEqual(reference,before);
 await writeFile(manifest,JSON.stringify(reference));
 const restore=await mkdtemp(path.join(tmpdir(),'omni-restore-'));
 t.after(()=>rm(restore,{recursive:true,force:true}));
 // Both stores are stopped while capturing the same point in time.
 await cp(initial.root,restore,{recursive:true});
 if(postgres&&process.env.OMNI_TEST_DOCKER_BACKUP==='1')execFileSync('tar',['-C',initial.root,'-czf',path.join(baseline,'workspaces.tar.gz'),'workspaces']);
 if(postgres)execFileSync('pg_dump',['-Fc','-f',path.join(baseline,'db.dump'),'legacy']);
 const options={root:initial.root,origin,databaseURL:dbUrl('legacy')};
 const upgrade=await connectDatabase(path.join(initial.root,'metadata.sqlite'),options.databaseURL);
 try{assert.deepEqual((await guardedUpgrade(upgrade,initial.root)).hashes,before.hashes);}
 finally{await upgrade.close();}
 service=await createServiceApp(options);
 t.after(async()=>{if(service!==initial)await service.close();});
 await migrate(service.db);
 assert.equal(audit(['--compare',manifest]).migration,7);
 async function verify(root:string){
  const report=await check(root);
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.hashes,before.hashes);
  assert.deepEqual((await api('/workspace')).files,saved.files);
  assert.deepEqual((await api(page)).content,published.content);
  assert.equal((await api(page)).comments.length,1);
  assert.deepEqual((await api('/pages')).pages[0].refs,[ref,modelUrl(space,'view','SystemContext')]);
  await api(page,undefined,peer,404);
  assert((await api('/pages/writing/new-root')).draft);
  assert.equal((await api(page+'/live?base=1')).seq,1);
  assert.equal((await api('/history/proposals/'+proposal.id,undefined,peer)).canReview,true);
  assert.equal((await api('/history')).versions.length,2);
 }
 await verify(initial.root);
 await service.close();
 service=await old.createServiceApp(options);
 await verify(initial.root);
 await service.close();
 service=await createServiceApp(options);
 await api('/history/proposals/'+proposal.id,{action:'approve',revision:proposal.revision},peer);
 await api(page+'/save',{version:1,content},owner,409);
 await api(page+'/save',{version:1,liveSeq:1});
 assert.equal((await api(page)).versions.length,2);
 assert.equal((await api('/workspace')).revision,proposal.revision);
 const target='#/space/'+space+'/pages/'+id;
 await api('/engineering',{kind:'release',name:'Pilot',revision:0,links:[target,ref],fields:{Version:'1'}});
 const [bundle]=(await api('/engineering')).entries;
 assert.equal(bundle.versions[0],'2');
 assert.ok((await api('/engineering/releases/'+bundle.id))[target]);
 await api('/engineering/releases/'+bundle.id,undefined,peer,404);
 const publicPage=await api('/pages',{parent:null,content},owner,201);
 const visible='#/space/'+space+'/pages/'+publicPage.id;
 await api('/engineering',{kind:'review',name:'Pilot approval',revision:0,links:[visible],fields:{Status:'In review',Reviewer:'peer@example.com'}});
 const kinds={
  team:{Members:'author@example.com'},repo:{'Repository URL':'https://example.com/repo',Revision:'v1'},
  table:{Database:'Billing',Columns:'id bigint'},sequence:{Messages:'1 -> 2: Get orders'},
  event:{Channel:'orders',Schema:'type: object'},requirement:{'Acceptance criteria':'Orders are visible'},
  path:{Assignees:'author@example.com'},environment:{Environment:'prod',Deployment:'1'}
 };
 for(const [kind,fields] of Object.entries(kinds))
  await api('/engineering',{kind,name:'Pilot '+kind,revision:0,fields,links:[visible,ref]});
 const pilot=await api('/engineering');
 const pathId=pilot.entries.find((e:{kind:string})=>e.kind==='path').id;
 await api('/engineering',{action:'done:'+pathId,target:visible,enabled:true});
 await api('/engineering',{action:'favorite',target:visible,enabled:true});
 const beat=await request(service.app,'POST','/api/activity/pulse',{resource:space},owner);
 assert.equal(beat.status,200);
 const activity=await request(service.app,'GET','/api/organizations/'+org+'/activity?tab=changes',undefined,owner);
 assert.equal(activity.status,200);
 assert.ok(activity.data.events.some((e:{action:string})=>e.action==='catalog.release.create'));
 assert.ok(activity.data.members.some((m:{online:boolean})=>m.online));
 const sequence=pilot.entries.find((e:{kind:string})=>e.kind==='sequence');
 const historyPath='/engineering/'+sequence.id+'/history';
 await api(historyPath,{action:'pin',revision:1,pinned:true});
 await api('/engineering',{...sequence,name:'Second sequence'});
 assert.equal((await api(historyPath)).versions[1].pinned,true);
 await api(historyPath,{action:'restore',revision:1,head:2});
 assert.equal((await api(historyPath+'?revision=3')).name,sequence.name);
 await api(page+'/pins',{revision:1,pinned:true});
 await api('/history/versions/'+(await api('/history')).versions[0].id,{action:'pin',pinned:true});
 const second=await guardedUpgrade(service.db,initial.root);
 assert.equal(second.counts.engineering_records,10);assert.equal(second.counts.engineering_snapshots,1);
 assert.deepEqual(second.errors,[]);assert.deepEqual(second.warnings,[]);
 await service.close();
 const populated=await mkdtemp(path.join(tmpdir(),'omni-populated-'));
 t.after(()=>rm(populated,{recursive:true,force:true}));
 await cp(initial.root,populated,{recursive:true});
 if(postgres){
  const dump=path.join(baseline,'populated.dump');
  execFileSync('pg_dump',['-Fc','-f',dump,'legacy']);
  execFileSync('createdb',['populated']);
  execFileSync('pg_restore',['--exit-on-error','--single-transaction','--no-owner','-d','populated',dump]);
 }
 service=await createServiceApp({root:populated,origin,databaseURL:dbUrl('populated')});
 const restored=await guardedUpgrade(service.db,populated);
 assert.deepEqual(restored.hashes,second.hashes);
 const loaded=await api('/engineering');
 assert.equal(loaded.entries.length,10);
 assert.equal((await api(historyPath)).versions.length,3);
 assert.equal((await api(page)).versions.at(-1).pinned,true);
 assert.equal(loaded.progress[pathId][0].done,1);
 assert.ok(loaded.personal.some((p:{action:string})=>p.action==='favorite'));
 assert.ok((await api('/engineering/releases/'+bundle.id))[target]);
 await api('/engineering/releases/'+bundle.id,undefined,peer,404);
 const review=loaded.entries.find((e:{kind:string})=>e.kind==='review');
 await api('/engineering',{...review,fields:{...review.fields,Status:'Approved'}},peer);
 const env={OMNIDOCS_AI_URL:'https://mock.invalid/chat',OMNIDOCS_AI_MODEL:'local'};
 for(const [key,value] of Object.entries(env)){
  const old=process.env[key];process.env[key]=value;
  t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
 }
 t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'Evidence [1]'}}]}));
 const answer=await api('/assistant',{query:'Pilot table',question:'Which database?',depth:3},peer);
 assert.equal(answer.answer,'Evidence [1]');
 assert.ok(answer.sources.some((e:{kind:string})=>e.kind==='table'));
 assert.ok(answer.sources.every((e:{url:string})=>e.url!==target));
 const overview=await request(service.app,'GET','/api/dashboard',undefined,owner);
 assert.equal(overview.status,200);
 assert.equal(overview.data.days.length,7);
 assert(overview.data.feeds.drafts.items.some((item:{href:string})=>item.href==='#/space/'+space+'/pages/new/root'));
 const profile=await request(service.app,'GET','/api/profile',undefined,owner);
 assert.equal(profile.data.canChangePassword,true);
 const changed=await request(service.app,'POST','/api/auth/change-password',{currentPassword:password,newPassword:'Updated-Pilot-Password-890'},owner);
 assert.equal(changed.status,200);
 const renewed={cookie:changed.cookie,csrf:changed.data.csrf};
 assert.equal((await request(service.app,'GET','/api/profile',undefined,owner)).status,401);
 assert.equal((await api('/engineering',undefined,renewed)).entries.length,10);
 if(postgres){
  const preReset=await check(populated);
  execFileSync('psql',['-X','-v','ON_ERROR_STOP=1','-d','populated','-f','scripts/restore-security.sql']);
  assert.equal((await request(service.app,'GET','/api/spaces/'+space+'/workspace',undefined,renewed)).status,401);
  assert.deepEqual((await check(populated)).hashes,preReset.hashes);
 }
 await service.close();
 if(postgres)execFileSync('pg_restore',['--exit-on-error','--single-transaction','--no-owner','-d','restored',path.join(baseline,'db.dump')]);
 service=await old.createServiceApp({root:restore,origin,databaseURL:dbUrl('restored')});
 await verify(restore);
});
