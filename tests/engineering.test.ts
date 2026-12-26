import test from 'node:test';
import assert from 'node:assert/strict';
import {readTables} from '../shared/ddl.ts';
import {schemaChanges} from '../shared/event-compatibility.ts';
import {architectureReview} from '../shared/architecture-review.ts';
import {remindReviews} from '../server/service/engineering-workflows.ts';
import {hookMatches,refreshSource} from '../server/service/engineering-sources.ts';
import {createHmac} from 'node:crypto';
import {fixture} from './service-fixture.ts';
import {apiOperations} from '../shared/reference.ts';
import {linkedContent} from '../src/canvas-pages.ts';
import {dictionary,repositoryLinks,traceCoverage,sequenceError,entryUrl,releaseNotes,recordInput,type Entry} from '../shared/engineering.ts';
import {importFields} from '../shared/engineering-import.ts';
import {modelUrl,pageUrl} from '../shared/pages.ts';

test('legacy API table links stay in the selected row without rewriting existing cells',()=>{
 const cell=(text:string)=>({type:'tableRow',content:[{type:'tableCell',content:[{type:'paragraph',content:[{type:'text',text}]}]}]});
 const doc={type:'doc',content:[{type:'table',content:[cell('GET /x'),cell('POST /x')]},{type:'heading',attrs:{level:3},content:[{type:'text',text:'Orders · GET /orders'}]}]};
 const ops=apiOperations(doc,'s');
 assert.equal(ops.length,3);
 const next=linkedContent('s',{kind:'entity',id:'code',label:'Code'},doc,ops[1]);
 assert.deepEqual(apiOperations(next,'s').map(o=>o.refs),[[],[modelUrl('s','entity','code')],[]]);
 assert.deepEqual(apiOperations(doc,'s'),ops);
});
test('import previews select only documented fields',()=>{
 assert.match(importFields('repo',{files:[{filename:'app',patch:'-function gone()'}]},{Symbol:'gone'}).Changes,/removed symbol/);
 assert.equal(importFields('event',{asyncapi:'3',channels:{created:{}}},{}).Channel,'created');
 assert.equal(importFields('environment',{kind:'Application',status:{health:{status:'Healthy'}}},{}).Health,'Healthy');
 assert.equal(recordInput.safeParse({name:'x',kind:'repo',fields:{'Repository URL':'javascript:alert(1)'},revision:0,links:[]}).success,false);
});
test('engineering board enforces versions, page revocation, per-user progress and viewer access',async t=>{
 const f=await fixture(t),owner=await f.user('owner@example.com'),peer=await f.user('peer@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const grant=await f.call('POST','/api/resources/'+space+'/invitations',{email:'peer@example.com',role:'viewer'},owner);
 await f.call('POST','/api/invitations/'+grant.data.id+'/accept',{},peer);
 const base='/api/spaces/'+space;
 async function call(path:string,body?:unknown,session=owner,status=200){
  const res=await f.call(body===undefined?'GET':'POST',base+path,body,session);
  assert.equal(res.status,status,JSON.stringify(res.data).slice(0,200));
  return res.data;
 }
 const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Orders'}]}]};
 const {id}=await call('/pages',{parent:null,content},owner,201);
 const page=pageUrl(space,id),entity=modelUrl(space,'entity','system.main');
 const path='/engineering',team={kind:'team',name:'PrivateEngineering',fields:{},links:[page],revision:0};
 const latest=path+'/latest-release';
 assert.deepEqual(await call(latest),{release:null});
 await call(path,team,peer,403);
 await call(path,team);
 const [first]=(await call(path)).entries;
 await call(path,{...first,links:[entryUrl(space,first.id)]},owner,400);
 await call(path,{...first,revision:0},owner,409);
 const dependent={...team,kind:'path',name:'StartHere',links:[entryUrl(space,first.id)]};
 await call(path,dependent);
 await call(path,{action:'done',target:page,enabled:true},peer);
 assert.equal((await call(path)).personal.some((p:{action:string})=>p.action==='done'),false);
 const reviewer=await f.user('reviewer@example.com');
 const invitation=await f.call('POST','/api/resources/'+space+'/invitations',{email:'reviewer@example.com',role:'editor'},owner);
 await f.call('POST','/api/invitations/'+invitation.data.id+'/accept',{},reviewer);
 const review={...team,kind:'review',fields:{Status:'In review',Reviewer:'reviewer@example.com'}};
 await call(path,{...review,fields:{...review.fields,Reviewer:'peer@example.com'}},owner,422);
 await call(path,review);
 const find=async(kind:string):Promise<Entry>=>(await call(path)).entries.find((e:Entry)=>e.kind===kind);
 const pending=await find('review');
 const requests=async()=>(await f.call('GET','/api/dashboard',undefined,reviewer)).data.feeds.reviews;
 assert.equal((await requests()).items[0].href,'#/space/'+space+'/knowledge/work/'+pending.id);
 assert.equal((await f.call('GET','/api/notifications',undefined,reviewer)).data[0].kind,'review');
 await call(path,{...pending,fields:{...pending.fields,Status:'Approved'}},reviewer);
 for(const [kind,fields] of Object.entries({repo:{'Repository URL':'https://github.com/example/repo'},table:{Columns:'id UUID PK'},sequence:{Messages:'1 -> 2: call'},release:{Version:'1.0'},event:{Channel:'created'},requirement:{'Test result':'passed'},environment:{Environment:'prod'}})){
  await call(path,{...team,kind,fields,links:[page,entity]});
 }
 const approved=await find('review');
 assert.equal((await requests()).total,0);
 await call(path,{...approved,fields:{...approved.fields,Status:'In review','Next review':'2025-01-01'}});
 for(let i=0;i<2;i++)await f.db.transaction(sql=>remindReviews(sql,new Date('2026-01-01')));
 assert.equal((await f.call('GET','/api/notifications',undefined,reviewer)).data.filter((n:{kind:string})=>n.kind==='due').length,1);
 assert.deepEqual(approved.activity?.map(a=>a.status),['In review','Approved']);
 const onboarding=await find('path');
 await call(path,{action:'done:'+onboarding.id,target:page,enabled:true},peer,404);
 await call(path,{action:'done:'+onboarding.id,target:onboarding.links[0],enabled:true},peer);
 const deployment=await find('environment');
 await call(path,{...deployment,fields:{Environment:'prod',Deployment:'v2',Health:'Ready'}});
 assert.equal((await find('environment')).activity?.at(-1)?.version,'v2');
 const release=await find('release');
 assert.equal(release.names?.[0],'Orders');
 assert.equal((release as Entry&{snapshot?:unknown}).snapshot,undefined);
 const snapshotPath=path+'/releases/'+release.id;
 const frozen=await call(snapshotPath,undefined,peer);
 assert.deepEqual((await call(latest,undefined,peer)).release,{id:release.id,name:release.name,version:'1.0',updated:release.updated});
 assert.match(frozen[page],/Orders/);
 assert.match(releaseNotes(release,new Map([[page,{url:page,name:'Orders',detail:'',kind:'page'}]])),/Orders · 1/);
 await call(path,release,owner,409);
 assert.equal((await call(path,undefined,peer)).entries.length,10);
 assert.equal((await call('/search?q=StartHere',undefined,peer)).length,1);
 await call('/pages/'+id+'/save',{version:1,content:{...content,content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Renamed orders'}]}]}});
 assert.equal((await find('review')).outdated,true);
 assert.equal((await find('release')).names?.[0],'Orders');
 await call(path,{...team,kind:'release',name:'Second',fields:{Version:'0.9'},links:[entryUrl(space,first.id)]});
 assert.equal((await call(latest,undefined,peer)).release.version,'0.9');
 const git={Provider:'GitLab','Repository URL':'https://git.internal:8443/gitlab/transport/api/orders',Target:'File',Revision:'release/2026','File path':'handler.go','Start line':'12','End line':'28',Symbol:'Handler',Changes:'Private notes'};
 await call(path,{...team,name:'Orders API',kind:'repo',fields:git});
 const catalog=await call(path+'?view=repositories',undefined,peer);
 assert.equal(catalog.length,1);
 assert.deepEqual(catalog[0],{id:catalog[0].id,name:'Orders API',url:git['Repository URL'],ref:'release/2026',path:'handler.go',start:12,end:28,symbol:'Handler',directory:false});
 await call('/pages/'+id+'/manage',{action:'policy',policy:{inherit:false,rules:[]}});
 await call(snapshotPath,undefined,peer,404);
 assert.deepEqual(await call(latest,undefined,peer),{release:null});
 assert.equal((await call(latest)).release.version,'0.9');
 assert.deepEqual(await call(path+'?view=repositories',undefined,peer),[]);
 assert.deepEqual(await call(snapshotPath),frozen);
 assert.deepEqual((await call(path,undefined,peer)).entries,[]);
 assert.deepEqual((await call(path,undefined,peer)).personal,[]);
 assert.deepEqual(await call('/search?q=StartHere',undefined,peer),[]);
 await call(path,{...team,kind:'release',name:'Shared',fields:{Version:'2.0'},links:[entity]});
 await call(path,{...team,kind:'release',name:'Restricted',fields:{Version:'3.0'},links:[page]});
 assert.equal((await call(latest)).release.version,'3.0');
 assert.equal((await call(latest,undefined,peer)).release.version,'2.0');
});

test('source previews use the configured target and strip unselected upstream content',async t=>{
 const {preview}=await import('../server/service/engineering-sources.ts');
 const url='https://git.example.test/commit/latest';
 t.mock.method(globalThis,'fetch',async(address:string,options:RequestInit)=>{
  assert.equal(address,url);
  assert.equal(options.redirect,'error');
  return Response.json({sha:'abc',files:[{filename:'app.ts',status:'modified',patch:'private content'}]});
 });
 const result=await preview({url,space:'test',name:'test',kind:'repo',token:'secret'},{});
 assert.equal(result.Revision,'abc');
 assert.match(result.Changes,/app.ts/);
 assert.doesNotMatch(JSON.stringify(result),/secret|private/);
});

test('repository deep links, foreign keys, sequence branches and trace gaps',()=>{
 const links=repositoryLinks({'Repository URL':'https://gitlab.example/team/x.git',Revision:'v1','File path':'app/api file.ts'});
 assert.equal(links[1].url,'https://gitlab.example/team/x/-/blob/v1/app/api%20file.ts');
 const account:Entry={id:'a',kind:'table',name:'accounts',fields:{Columns:'id UUID PK'},links:[],author:'test',revision:1,versions:[],updated:1};
 const orders={...account,fields:{Columns:'account_id UUID','Foreign keys':'account_id → accounts.id\nunknown → accounts.id'}};
 assert.deepEqual(dictionary(orders,[account]).relations.map(r=>r.target),['a',undefined]);
 assert.equal(sequenceError('alt success\n1 -> 2: call\nelse failed\n2 --> 1: error\nend',2),undefined);
 assert.ok(sequenceError('alt broken\n1 -> 2: call',2));
 assert.ok(sequenceError('2 -> 3: bad',2));
 const result=traceCoverage({...account,links:['p','api']},new Map([['p',{kind:'view',name:'Flow',technology:'bpmn',url:'p',detail:''}],['api',{kind:'operation',name:'GET /orders',url:'api',detail:''}]]));
 assert.equal(result.Process,'Flow');
 assert.equal(result.API,'GET /orders');
 assert.equal(result.Implementation,'');
});

test('DDL extraction, event compatibility checks and architecture cycles',()=>{
 const tables=readTables('CREATE TABLE customers (id uuid primary key); CREATE TABLE sales (id uuid, total numeric(10,2), customer uuid, FOREIGN KEY(customer) REFERENCES customers(id));');
 assert.equal(tables.length,2);
 assert.match(tables[1].Columns,/numeric\(10,2\)/);
 assert.equal(tables[1]['Foreign keys'],'customer → customers.id');
 const changes=schemaChanges('properties: {old: {type: string}, id: {type: string}}','properties: {id: {type: number}}\nrequired: [id]');
 assert.equal(changes.length,3);
 const items=['a','b'].map(url=>({name:url,url,kind:'component',detail:''}));
 assert.match(architectureReview({items,index:new Map(items.map(i=>[i.url,i])),edges:[{from:'a',to:'b',kind:'dependency',label:''},{from:'b',to:'a',kind:'dependency',label:''}]},'a').join(' '),/cycle through b/);
});

test('owner-managed directory, assigned progress and scoped integration sync',async t=>{
 const f=await fixture(t),owner=await f.user('admin@example.com'),peer=await f.user('learner@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const invitation=await f.call('POST','/api/resources/'+space+'/invitations',{email:'learner@example.com',role:'viewer'},owner);
 await f.call('POST','/api/invitations/'+invitation.data.id+'/accept',{},peer);
 const directory='/api/organizations/'+org+'/teams',base='/api/spaces/'+space+'/engineering';
 const body={kind:'team',name:'Platform',fields:{Members:'admin@example.com'},links:[],revision:0};
 assert.notEqual((await f.call('POST',directory,body,peer)).status,200);
 const team=(await f.call('POST',directory,body,owner)).data;
 assert.ok(team.id);
 assert.notEqual((await f.call('GET',directory,undefined,peer)).status,200);
 assert.equal((await f.call('GET',directory,undefined,owner)).data.teams[0].id,team.id);
 assert.equal((await f.call('GET','/api/organizations/'+space+'/teams',undefined,owner)).status,404);
 const table=await f.call('POST',base+'?returnId=1',{kind:'table',name:'Orders',revision:0,fields:{Columns:'id UUID PK'},links:[]},owner);
 assert.ok(table.data.id);
 const diagrams=await f.call('GET',base+'?view=diagrams',undefined,peer);
 assert.deepEqual(diagrams.data,[{id:table.data.id,kind:'table',name:'Orders'}]);
 const get=async(session=owner)=>(await f.call('GET',base,undefined,session)).data;
 const target=modelUrl(space,'entity','system.main');
 for(const [kind,fields] of Object.entries({team:{'Directory ID':team.id},path:{Assignees:'learner@example.com'},environment:{Environment:'prod'}})){
  assert.equal((await f.call('POST',base,{...body,kind,fields,links:[target]},owner)).status,200);
 }
 assert.equal((await get(peer)).directory,undefined);
 assert.equal((await get(peer)).entries.find((e:Entry)=>e.kind==='team').fields.Members,undefined);
 await f.call('POST',directory,{...team,name:'Core'},owner);
 assert.equal((await get()).entries.find((e:Entry)=>e.kind==='team').name,'Core');
 const path=(await get()).entries.find((e:Entry)=>e.kind==='path');
 await f.call('POST',base,{target,action:'done:'+path.id,enabled:true},peer);
 assert.equal((await get()).progress[path.id][0].done,1);
 assert.deepEqual((await get(peer)).progress,{});
 const env=(await get()).entries.find((e:Entry)=>e.kind==='environment');
 const source={space,record:env.id,kind:'environment' as const,name:'prod',url:'https://demo.invalid/api',hook:'a'.repeat(32),intervalMinutes:5};
 const raw=Buffer.from('test');
 assert.equal(hookMatches(source,raw,'invalid'),false);
 assert.equal(hookMatches(source,raw,'sha256='+createHmac('sha256',source.hook).update(raw).digest('hex')),true);
 let requests=0;
 t.mock.method(globalThis,'fetch',async()=>{requests++;return Response.json({sha:'abc',status:'success'});});
 await refreshSource(f.db,source);
 await refreshSource(f.db,source);
 assert.equal(requests,1);
 assert.equal((await get()).entries.find((e:Entry)=>e.kind==='environment').fields.Deployment,'abc');
});

test('sequence validation guides participant selection and preserves message text',()=>{
 const input={kind:'sequence',name:'Orders',revision:0,links:['one','two'],fields:{Messages:' ۱ → ٢: سفارش ۱۲ → ثبت\r\n\r\n 2 --> 1: Done'}};
 assert.equal(recordInput.parse(input).fields.Messages,'1 -> 2: سفارش ۱۲ → ثبت\n2 --> 1: Done');
 assert.match(sequenceError('',0)!,/two participants/);
 assert.match(sequenceError('1 -> 2: Request',1)!,/two participants/);
 assert.match(sequenceError('',2)!,/Add a message/);
 assert.match(sequenceError('1 -> 2:   ',2)!,/text on line 1/);
 assert.match(sequenceError('1 -> 2: Hello\n\n3 -> 1: Bye',2)!,/Line 3 refers to participant 3/);
 assert.match(sequenceError('not a message',2)!,/Example/);
 assert.equal(sequenceError('1 -> 1: Self\n2 ->> 1: Event',2),undefined);
});
