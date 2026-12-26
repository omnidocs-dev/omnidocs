import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {readWorkspace} from '../server/workspace-store.ts';
import {compileModel} from '../shared/model.ts';
import {prepareEdits} from '../shared/edit-model.ts';
import {scaffoldSpace} from '../shared/space-scaffold.ts';
import {connectDatabase,migrate} from '../server/service/database.ts';
import {guardedUpgrade,inspectStorage} from '../server/service/compatibility.ts';
import {fixture} from './service-fixture.ts';

test('legacy scope-less code diagrams stay readable and editable without rewriting old metadata',async()=>{
 const files=(await readWorkspace('docs/demo')).map(f=>f.path==='views/checkout-code.md'?
  {...f,content:f.content.replace('scope: checkout','customKey: preserved')}:f);
 const original=structuredClone(files);
 const model=compileModel(files);
 assert.deepEqual(model.errors,[]);
 assert.deepEqual(files,original);
 const view=model.views.find(v=>v.id==='checkout-code')!;
 const id=view.nodes[0];
 const before=model.entities.find(e=>e.id===id)!;
 const result=prepareEdits(files,[{op:'entity.update',viewId:view.id,id,kind:'code',name:'Updated',description:'Revised'}]);
 assert.deepEqual(result.changes.map(c=>c.path),[before.source]);
 assert.deepEqual(result.model.entities.find(e=>e.id===id)?.code,before.code);
 assert.equal(result.model.views.find(v=>v.id===view.id)?.raw,view.raw);
 for(const version of [1,2,99]){
  const tagged=files.map(f=>f.path===view.source?{...f,content:f.content.replace('kind: view','kind: view\nomnidocsSchemaVersion: '+version)}:f);
  const errors=compileModel(tagged).errors;
  if(version===1)assert.deepEqual(errors,[]);
  else assert.match(errors.join(' '),version===2?/component scope/:/Unsupported OmniDocs/);
 }
});

test('legacy Structurizr Markdown examples do not become elements or block edits',()=>{
 const files=scaffoldSpace({name:'Existing',description:'Original'});
 const example={path:'notes/example.md',content:'---\nkind: code\nid: system.main\n---\nSource example'};
 const edited=prepareEdits([...files,example],[{op:'entity.update',kind:'system',id:'system.main',viewId:'SystemContext',name:'System',description:'Changed'}]);
 assert.deepEqual(edited.files.find(f=>f.path===example.path),example);
 assert.equal(edited.model.entities.length,1);
});

test('a protected data change rolls back the migration, and unknown versions are rejected',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omni-migration-'));
 const db=await connectDatabase(path.join(root,'metadata.sqlite'));
 t.after(async()=>{await db.close();await rm(root,{recursive:true,force:true});});
 await guardedUpgrade(db,root);
 await db.transaction(async sql=>{
  await sql.run("INSERT INTO users (id,name,email,password,verified,created_at) VALUES ('old','Original','old@example.com','test',1,1)");
  await sql.run('DELETE FROM omnidocs_migrations');
  await sql.run("CREATE TRIGGER simulate_regression AFTER INSERT ON omnidocs_migrations BEGIN UPDATE users SET name='Lost'; END");
 });
 await assert.rejects(guardedUpgrade(db,root),/rolled back/);
 await db.transaction(async sql=>{
  assert.equal((await sql.all('SELECT name FROM users'))[0].name,'Original');
  assert.equal((await sql.all('SELECT * FROM omnidocs_migrations')).length,0);
  await sql.run('DROP TRIGGER simulate_regression');
  await sql.run("INSERT INTO omnidocs_migrations VALUES(99,'future',0)");
 });
 await assert.rejects(migrate(db),/Unknown or out-of-order/);
});

test('rollout restricts new code views by workspace and leaves existing diagrams accessible',async t=>{
 const previous=process.env.OMNIDOCS_CODE_VIEW_SPACES;
 t.after(()=>{if(previous===undefined)delete process.env.OMNIDOCS_CODE_VIEW_SPACES;else process.env.OMNIDOCS_CODE_VIEW_SPACES=previous;});
 const f=await fixture(t),owner=await f.user('owner@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const base='/api/spaces/'+space;
 const workspace=async()=>(await f.call('GET',base+'/workspace',undefined,owner)).data;
 const revision=(await workspace()).revision;
 const commands=[
  {op:'entity.create',id:'api',viewId:'Containers',kind:'container',name:'API',description:'Handles HTTP',technology:'Go'},
  {op:'view.create',id:'Parts',viewId:'Containers',scope:'api',name:'Parts',description:'API parts'},
  {op:'entity.create',id:'handler',viewId:'Parts',kind:'component',name:'Handler',description:'Requests',technology:'Go'},
  {op:'view.create',id:'HandlerCode',viewId:'Parts',scope:'handler',name:'Implementation',description:'Request code'}
 ];
 process.env.OMNIDOCS_CODE_VIEW_SPACES='none';
 assert.equal((await workspace()).canCreateCodeView,false);
 assert.equal((await f.call('POST',base+'/edits',{revision,commands},owner)).status,403);
 assert.equal((await f.call('POST',base+'/history/proposals',{title:'Try',revision,commands},owner)).status,403);
 assert.equal((await workspace()).revision,revision);
 process.env.OMNIDOCS_CODE_VIEW_SPACES=space;
 assert.equal((await f.call('POST',base+'/edits',{revision,commands},owner)).status,200);
 process.env.OMNIDOCS_CODE_VIEW_SPACES='none';
 assert(compileModel((await workspace()).files).views.some(v=>v.id==='HandlerCode'));
 await f.db.transaction(async sql=>{
  await sql.run("UPDATE space_versions SET revision='incorrect' WHERE space_id=?",[space]);
  assert((await inspectStorage(sql,f.db.kind,f.root)).errors.some(e=>e.includes('revision mismatch')));
 });
 await assert.rejects(guardedUpgrade(f.db,f.root),/Upgrade blocked/);
});

test('preflight rejects silent loss of page attributes and scans beyond one batch',async t=>{
 const f=await fixture(t),owner=await f.user('page@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Orders'}]}]};
 const page=await f.call('POST','/api/spaces/'+space+'/pages',{parent:null,content},owner);
 assert.equal(page.status,201);
 await f.db.transaction(async sql=>{
  const [record]=await sql.all<{content:string}>('SELECT content FROM wiki_versions WHERE page=?',[page.data.id]);
  for(let i=2;i<=18;i++){
   const doc=JSON.parse(record.content);
   if(i===18)doc.content[0].attrs.future='retain';
   await sql.run('INSERT INTO wiki_versions(page,version,content,title,author,created) VALUES(?,?,?,?,?,?)',[page.data.id,i,JSON.stringify(doc),'Orders','Writer',i]);
  }
  const audit=await inspectStorage(sql,f.db.kind,f.root);
  assert.equal(audit.counts.wiki_versions,18);
  assert.deepEqual(audit.errors,['wiki_versions row 18 document loses fields on round trip']);
 });
});
