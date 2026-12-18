import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './service-fixture.ts';
import {guardedUpgrade,inspectStorage} from '../server/service/compatibility.ts';
import {pageUrl} from '../shared/pages.ts';
import {entryUrl,dictionary,type Entry} from '../shared/engineering.ts';

async function setup(t:Parameters<typeof fixture>[0]){
 const f=await fixture(t),owner=await f.user('owner@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const base='/api/spaces/'+space;
 const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Orders'}]}]};
 const page=pageUrl(space,(await f.call('POST',base+'/pages',{parent:null,content},owner)).data.id);
 const post=async(input:unknown,status=200,session=owner)=>{
  const r=await f.call('POST',base+'/engineering',input,session);
  assert.equal(r.status,status,JSON.stringify(r.data).slice(0,200));
 };
 const board=async()=>(await f.call('GET',base+'/engineering',undefined,owner)).data;
 const entries=async():Promise<Entry[]>=>(await board()).entries;
 return {f,space,owner,page,post,board,entries};
}
test('preflight rejects corrupt, missing and altered release content',async t=>{
 const {f,page,post}=await setup(t);
 await post({kind:'release',revision:0,fields:{Version:'1'},links:[page],name:'Audit'});
 const check=()=>f.db.transaction(sql=>inspectStorage(sql,f.db.kind,f.root));
 assert.deepEqual((await check()).errors,[]);
 await f.db.transaction(sql=>sql.run('UPDATE engineering_snapshots SET content=?',[JSON.stringify({[page]:'tampered'})]));
 assert.match((await check()).errors.join(),/engineering_snapshots/);
 await f.db.transaction(sql=>sql.run('DELETE FROM engineering_snapshots'));
 await assert.rejects(guardedUpgrade(f.db,f.root),/Missing release snapshot/);
 await f.db.transaction(sql=>sql.run("UPDATE engineering_records SET payload='malformed'"));
 await assert.rejects(guardedUpgrade(f.db,f.root),/engineering_records/);
});
test('same-name tables require explicit binding and never switch targets on rename or column recreation',async t=>{
 const {space,entries,post}=await setup(t);
 for(const Database of ['CRM','Billing'])await post({name:'users',kind:'table',fields:{Database,Columns:'id bigint'},links:[],revision:0});
 const tables=await entries(),billing=tables.find(e=>e.fields.Database==='Billing')!;
 const input={kind:'table',name:'invoices',fields:{Columns:'uid bigint','Foreign keys':'uid → users.id'},revision:0,links:tables.map(e=>entryUrl(space,e.id))};
 assert.equal(dictionary(input,tables).relations[0].target,undefined);
 assert.equal(dictionary({...input,fields:{...input.fields,Database:'Billing'}},tables).relations[0].target,billing.id);
 input.fields['Foreign keys']+=' ['+billing.id+']';
 await post(input);
 const resolved=async()=>{
  const all=await entries();
  return dictionary(all.find(e=>e.name==='invoices')!,all).relations[0].target;
 };
 assert.equal(await resolved(),billing.id);
 await post({...billing,name:'customers'});
 assert.equal(await resolved(),billing.id);
 for(const Columns of ['key bigint','id bigint']){
  const current=(await entries()).find(e=>e.id===billing.id)!;
  await post({...current,fields:{...current.fields,Columns}});
  assert.equal(await resolved(),undefined);
 }
});
import {schemaChanges} from '../shared/event-compatibility.ts';
test('catch-all and optional property constraints narrow previously valid data',()=>{
 for(const next of [{additionalProperties:{type:'integer'}},{properties:{a:{type:'integer'}}},{properties:{a:false}}])
  assert.ok(schemaChanges('type: object',JSON.stringify({type:'object',...next})).length);
 assert.deepEqual(schemaChanges('type: object','type: object\nproperties: {a: {}}'),[]);
});
import {importFields} from '../shared/engineering-import.ts';
test('manual changes preserve server sync state and imports cannot reuse an old commit',async t=>{
 const {f,post,entries,page}=await setup(t);
 for(const [kind,fields] of Object.entries({repo:{'Repository URL':'https://example.com/a'},requirement:{'Test result':'passed'},environment:{Environment:'prod'}})){
  await post({kind,name:kind,fields,links:[page],revision:0});
  const rec=(await entries()).find(e=>e.kind===kind)!;
  const sync={failed:true,checked:42};
  await f.db.transaction(sql=>sql.run('UPDATE engineering_records SET payload=? WHERE id=?',[JSON.stringify({...rec,sync}),rec.id]));
  await post({...rec,name:'Renamed',sync:{checked:333,failed:false}});
  assert.deepEqual((await entries()).find(e=>e.kind===kind)?.sync,sync);
 }
 assert.equal(importFields('repo',[{new_path:'file.ts'}],{Revision:'prior'}).Revision,'');
 assert.equal(importFields('repo',{files:[],sha:'new'},{Revision:'prior'}).Revision,'new');
});
test('AsyncAPI uses channel server references and refuses mixed or unresolved protocols',()=>{
 const servers={web:{protocol:'http'},events:{protocol:'kafka'}};
 const read=(refs:unknown[])=>importFields('event',{asyncapi:'3.0',servers,channels:{orders:{servers:refs}}},{});
 assert.equal(read([{$ref:'#/servers/events'}]).Broker,'kafka');
 assert.equal(read(['events']).Broker,'kafka');
 assert.throws(()=>read(['unknown']));
 assert.throws(()=>read(['web','events']));
});
test('legacy onboarding completion is pinned before sharing a step and ambiguous updates are refused',async t=>{
 const {post,page,space,f,board,entries}=await setup(t);
 const path={kind:'path',fields:{Assignees:'owner@example.com'},links:[page],revision:0};
 await post({...path,name:'first'});
 const [first]=await entries();
 await f.db.transaction(sql=>sql.run("INSERT INTO engineering_personal(space,member,target,action) SELECT ?,id,?,'done' FROM users",[space,page]));
 assert.equal((await board()).progress[first.id][0].done,1);
 await post({...path,name:'second'});
 const next=(await entries()).find(e=>e.name==='second')!;
 await post({action:'done',target:page,enabled:true},409);
 const {progress}=await board();
 assert.equal(progress[first.id][0].done,1);
 assert.equal(progress[next.id][0].done,0);
 await post({action:'done:'+next.id,target:page,enabled:true});
 await post({action:'done:'+first.id,target:page,enabled:false});
 assert.equal((await board()).progress[next.id][0].done,1);
 assert.equal((await board()).progress[first.id][0].done,0);
});
test('release name and version are unique per space and reviews require another editor',async t=>{
 const {post,page,entries,f}=await setup(t);
 const base={name:'Service',links:[page],revision:0};
 const release={...base,kind:'release',fields:{Version:'1'}};
 await Promise.all([post(release),post(release,409)]);
 await post({...release,fields:{Version:'2'}});
 const review={...base,kind:'review',fields:{Reviewer:'owner@example.com',Status:'In review'}};
 await post(review,422);
 await post({...review,fields:{Status:'Draft'}});
 const prior=(await entries()).find(e=>e.kind==='review')!;
 await f.db.transaction(sql=>sql.run('UPDATE engineering_records SET payload=? WHERE id=?',[JSON.stringify({...prior,fields:review.fields}),prior.id]));
 await post({...prior,fields:{...review.fields,Status:'Approved'}},403);
});
test('deep graph with 10000 entries resolves transitively and remains searchable',async t=>{
 const {space,f,page,owner,entries}=await setup(t);
 const ids=Array.from({length:10000},()=>crypto.randomUUID());
 await f.db.transaction(async sql=>{
  for(const [i,id] of ids.entries()){
   const links=i?[entryUrl(space,ids[i-1]),page]:[page];
   const record={kind:'requirement',id,name:'Trace'+i,fields:{},revision:1,author:'owner@example.com',updated:1,links,versions:links.map(()=>'1')};
   await sql.run('INSERT INTO engineering_records(space,id,revision,payload) VALUES(?,?,1,?)',[space,id,JSON.stringify(record)]);
  }
 });
 const start=performance.now();
 assert.equal((await entries()).length,ids.length);
 const search=performance.now();
 const result=await f.call('GET','/api/spaces/'+space+'/search?q=Trace9999',undefined,owner);
 assert.equal(result.data[0].url,entryUrl(space,ids.at(-1)!));
 t.diagnostic('SQLite board '+Math.round(search-start)+' ms, search '+Math.round(performance.now()-search)+' ms');
 const report=await guardedUpgrade(f.db,f.root);
 assert.deepEqual(report.warnings,[]);
});
