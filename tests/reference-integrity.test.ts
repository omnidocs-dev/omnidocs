import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './service-fixture.ts';
import {modelUrl,pageUrl} from '../shared/pages.ts';
import {entryUrl,releaseNotes,type Entry} from '../shared/engineering.ts';
import {schemaChanges} from '../shared/event-compatibility.ts';

test('moving an operation keeps legacy ownership, review, progress and frozen content',async t=>{
 const f=await fixture(t),owner=await f.user('owner@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const base='/api/spaces/'+space;
 async function call(path:string,body?:unknown,status=200){
  const res=await f.call(body?'POST':'GET',base+path,body,owner);
  assert.equal(res.status,status,JSON.stringify(res.data).slice(0,200));
  return res.data;
 }
 const heading=(level:number,text:string)=>({type:'heading',attrs:{level},content:[{type:'text',text}]});
 const tag={type:'reference',attrs:{category:'API reference'}};
 const op=heading(2,'GET /orders'),title=heading(1,'Orders'),intro={type:'paragraph',content:[{type:'text',text:'Overview'}]};
 const content={type:'doc',content:[title,tag,op]};
 const {id}=await call('/pages',{parent:null,content},201);
 const prefix=pageUrl(space,id)+'/operation/'+encodeURIComponent('GET /orders');
 const legacy=prefix+'/2';
 const work='/engineering',board=async()=>(await call(work)).entries as Entry[];
 for(const [kind,fields] of Object.entries({team:{},path:{},review:{Status:'Draft'},release:{Version:'1'}})){
  await call(work,{kind,revision:0,fields,name:'Demo '+kind,links:[legacy]});
 }
 const release=(await board()).find(e=>e.kind==='release')!;
 const path=(await board()).find(e=>e.kind==='path')!;
 const endpoint=work+'/releases/'+release.id;
 const frozen=await call(endpoint);
 const action='done:'+path.id;
 await call(work,{action,enabled:true,target:legacy});
 await call('/pages/'+id+'/save',{version:1,content:{...content,content:[title,tag,intro,op]}});
 const entries=await board();
 assert.equal(entries.length,4);
 assert.deepEqual(await call(endpoint),frozen);
 const target=entries.find(e=>e.kind==='path')!.links[0];
 assert.equal((await call(work)).personal.find((p:{action:string})=>p.action===action).target,target);
 await call(work,{action,enabled:false,target});
 await call(work,{kind:'release',revision:0,fields:{Version:'2'},name:'Next',links:[target]});
 const next=(await board()).find(e=>e.name==='Next')!;
 assert.match(releaseNotes(next,new Map(),release),/Unchanged/);
 await call('/pages/'+id+'/save',{version:2,content:{...content,content:[title,tag,intro]}});
 assert.deepEqual(await call(endpoint),frozen);
 assert.equal((await board()).length,5);
 assert.equal((await board()).find(e=>e.kind==='review')!.outdated,true);
 const a=modelUrl(space,'entity','system.main'),b=pageUrl(space,id),c=entryUrl(space,release.id);
 const seq={kind:'sequence',name:'Call',revision:0,links:[a,b,c],fields:{Messages:'1 -> 2: call'}};
 await call(work,seq);
 const saved=(await board()).find(e=>e.kind==='sequence')!;
 await call(work,{...saved,links:[b,c]},409);
 await call(work,{kind:'path',name:'Unknown',revision:0,fields:{Assignees:'missing@example.com'},links:[a]},422);
});
test('schema narrowing includes value, string and collection constraints',()=>{
 for(const [before,after] of [['minLength: 1','minLength: 50'],['maximum: 10','maximum: 5'],['type: array','type: array\nminItems: 2'],['type: string','type: string\npattern: abc']]){
  assert.ok(schemaChanges(before,after).length);
 }
 assert.deepEqual(schemaChanges('minLength: 50','minLength: 1'),[]);
});

test('original document search survives engineering index failure',async t=>{
 const f=await fixture(t),owner=await f.user('owner@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const base='/api/spaces/'+space;
 const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'OrdersGuide'}]}]};
 const page=await f.call('POST',base+'/pages',{parent:null,content},owner);
 assert.equal(page.status,201);
 await f.db.transaction(sql=>sql.run('ALTER TABLE engineering_records RENAME TO unavailable_records'));
 const hits=await f.call('GET',base+'/search?q=OrdersGuide',undefined,owner);
 assert.equal(hits.status,200);
 assert.equal(hits.data[0].name,'OrdersGuide');
 assert.equal((await f.call('GET',base+'/library',undefined,owner)).status,200);
});

test('legacy positional releases and bookmarks resolve moved table rows without rewriting the payload',async t=>{
 const f=await fixture(t),owner=await f.user('member@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const base='/api/spaces/'+space;
 const cell=(text:string)=>({type:'tableRow',content:[{type:'tableCell',content:[{type:'paragraph',content:[{type:'text',text}]}]}]});
 const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Orders'}]},{type:'reference',attrs:{category:'API reference'}},{type:'table',content:[cell('POST /orders'),cell('GET /orders')]}]};
 const page=await f.call('POST',base+'/pages',{parent:null,content},owner);
 assert.equal(page.status,201);
 const prefix=pageUrl(space,page.data.id)+'/operation/'+encodeURIComponent('GET /orders');
 const legacy=prefix+'/2/0',id=crypto.randomUUID();
 const raw=JSON.stringify({id,kind:'release',name:'Legacy',fields:{Version:'1'},links:[legacy],versions:['1'],revision:1,author:'member@example.com',updated:1,snapshot:{[legacy]:'frozen legacy data'}});
 await f.db.transaction(async sql=>{
  await sql.run('INSERT INTO engineering_records(space,id,revision,payload) VALUES(?,?,1,?)',[space,id,raw]);
  await sql.run("INSERT INTO engineering_personal(space,member,target,action) SELECT ?,id,?,'favorite' FROM users WHERE email=?",[space,legacy,'member@example.com']);
 });
 const board=(await f.call('GET',base+'/engineering',undefined,owner)).data;
 assert.equal(board.entries[0].links[0],prefix);
 assert.equal(board.personal.find((p:{action:string})=>p.action==='favorite').target,prefix);
 assert.deepEqual((await f.call('GET',base+'/engineering/releases/'+id,undefined,owner)).data,{[prefix]:'frozen legacy data'});
 assert.equal((await f.db.transaction(sql=>sql.all<{payload:string}>('SELECT payload FROM engineering_records WHERE id=?',[id])))[0].payload,raw);
});

test('read-only switches keep existing catalog data and disable changes independently',async t=>{
 const f=await fixture(t),owner=await f.user('team@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const base='/api/spaces/'+space;
 const prev=process.env.OMNIDOCS_ENGINEERING_DISABLED;
 t.after(()=>{if(prev===undefined)delete process.env.OMNIDOCS_ENGINEERING_DISABLED;else process.env.OMNIDOCS_ENGINEERING_DISABLED=prev;});
 const entry={kind:'team',name:'Platform',fields:{},revision:0,links:[modelUrl(space,'entity','system.main')]};
 assert.equal((await f.call('POST',base+'/engineering',entry,owner)).status,200);
 process.env.OMNIDOCS_ENGINEERING_DISABLED='team';
 assert.equal((await f.call('POST',base+'/engineering',entry,owner)).status,503);
 assert.equal((await f.call('GET',base+'/engineering',undefined,owner)).data.entries.length,1);
 assert.equal((await f.call('POST',base+'/engineering',{...entry,kind:'path'},owner)).status,200);
 process.env.OMNIDOCS_ENGINEERING_DISABLED='*';
 assert.equal((await f.call('GET',base+'/engineering',undefined,owner)).status,503);
 assert.equal((await f.call('GET',base+'/search?q=system',undefined,owner)).status,200);
});

test('unrelated architecture edits leave release notes unchanged and indirect page ACLs survive relinking',async t=>{
 const f=await fixture(t),owner=await f.user('owner@example.com'),peer=await f.user('viewer@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const invitation=await f.call('POST','/api/resources/'+space+'/invitations',{email:'viewer@example.com',role:'viewer'},owner);
 await f.call('POST','/api/invitations/'+invitation.data.id+'/accept',{},peer);
 const base='/api/spaces/'+space;
 async function call(path:string,body?:unknown,account=owner,status=200){
  const res=await f.call(body?'POST':'GET',base+path,body,account);
  assert.equal(res.status,status,JSON.stringify(res.data).slice(0,120));
  return res.data;
 }
 const work='/engineering',board=async()=>(await call(work)).entries as Entry[];
 const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Orders'}]}]};
 const page=await call('/pages',{parent:null,content},owner,201);
 await call(work,{kind:'team',name:'Orders team',revision:0,links:[pageUrl(space,page.id)],fields:{}});
 const [team]=await board();
 await call('/edits',{revision:(await call('/workspace')).revision,commands:[{op:'entity.create',id:'user',viewId:'SystemContext',kind:'person',name:'User',description:'Uses the system',technology:''}]});
 const links=[modelUrl(space,'entity','user'),modelUrl(space,'view','SystemContext'),entryUrl(space,team.id)];
 const bundle={kind:'release',revision:0,name:'Orders',links,fields:{Version:'1'}};
 await call(work,bundle);
 const first=(await board()).find(e=>e.kind==='release')!;
 const workspace=await call('/workspace');
 await call('/edits',{revision:workspace.revision,commands:[{op:'entity.update',id:'system.main',kind:'system',viewId:'SystemContext',name:'Changed',description:'Revised',technology:''}]});
 await call(work,{...bundle,fields:{Version:'2'}});
 const second=(await board()).find(e=>e.fields.Version==='2')!;
 assert.notEqual(first.versions[0],second.versions[0]);
 const left=JSON.parse((await call(work+'/releases/'+first.id))[links[0]]);
 const right=JSON.parse((await call(work+'/releases/'+second.id))[links[0]]);
 assert.deepEqual(left,right);
 assert.equal(left.raw,undefined);
 const notes=releaseNotes(second,new Map(),first);
 assert.match(notes,/Unchanged · User/);
 assert.match(notes,/Changed · System context/);
 const endpoint=work+'/releases/'+first.id;
 const snapshot=await call(endpoint,undefined,peer);
 await call(work,{...team,links:[]});
 await call('/pages/'+page.id+'/manage',{action:'policy',policy:{inherit:false,rules:[]}});
 await call(endpoint,undefined,peer,404);
 assert.deepEqual(await call(endpoint),snapshot);
});
