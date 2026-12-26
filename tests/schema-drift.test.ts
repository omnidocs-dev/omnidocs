import test from 'node:test';
import assert from 'node:assert/strict';
import {compare,designShape,fromTable,initialTracking,inspect,type Shape} from '../shared/database/drift.ts';
import {sql} from '../shared/database/adapters/sql.ts';
import {analyze} from '../shared/database/analyze.ts';
import {scanTables} from '../src/schema-check.ts';
import type {Entry} from '../shared/engineering.ts';
import {fixture} from './service-fixture.ts';

const shape=(columns:string):Shape=>({columns,keys:'',constraints:'',name:'orders',schema:''});
const base=shape('id int PRIMARY KEY');
const design=shape(base.columns+'\nprice int');
const code=shape(base.columns+'\ntracking text');
test('direction follows the common ancestor, including independent edits and deletions',()=>{
 assert.equal(compare(base,design,base).status,'design');
 assert.equal(compare(base,base,code).status,'code');
 assert.equal(compare(base,design,code).status,'diverged');
 assert.equal(compare(base,design,design).status,'sync');
 assert.equal(compare(base,design,shape(base.columns+'\nprice numeric')).status,'conflict');
 assert.equal(compare(design,base,design).status,'design');
 assert.equal(compare(design,design,base).rows.at(-1)?.risk,'Breaking');
 assert.equal(compare(design,base,shape(base.columns+'\nprice numeric')).status,'conflict');
 assert.equal(compare(undefined,design,base).status,'untracked');
 assert.equal(compare(design,design,shape(base.columns+'\ncost int')).rows.find(r=>r.key==='Column price')?.rename,'Column cost');
 assert.equal(compare(base,{...base,keys:'id → x.id'},{...base,keys:'id → y.id'}).status,'conflict');
});
test('ignore layout, binding IDs and SQL keyword case, preserve literal case',()=>{
 const a=designShape({name:'orders',fields:{Columns:'id INT PK',Layout:'{}','Foreign keys':'id → x.id [00000000-0000-0000-0000-000000000001]'}});
 assert.equal(compare(a,a,{...base,keys:'id → x.id'}).status,'sync');
 const literal=shape("name TEXT DEFAULT 'Foo Bar'");
 assert.equal(compare(literal,literal,shape("name text default 'foo bar'")).status,'code');
});
const extract=(body:string)=>analyze(sql,[{path:'schema.sql',text:'CREATE TABLE orders ('+body+');'}]);
const binding={id:'a',adapter:'sql',paths:['schema.sql']};
test('snapshot selection is scoped and incomplete extraction never implies deletion',()=>{
 const original=extract('id int').tables[0],check=fromTable(original,binding);
 const e:Entry={kind:'table',revision:1,links:[],author:'editor',updated:1,versions:[],id:'1',name:'orders',fields:{Columns:'id int'},tracking:initialTracking(check)};
 assert.equal(scanTables([e],extract('id int, extra int'),binding,'').reports.get('1')?.status,'code');
 assert.equal(scanTables([e],extract('id int'),{...binding,id:'b'},'').reports.size,0);
 assert.equal(scanTables([e],{tables:[],warnings:['partial']},binding,'').reports.get('1')?.status,'unknown');
 assert.equal(inspect(e,e.tracking,undefined,'offline').status,'unknown');
});
test('server keeps baseline through edits, scoped reviews, history, stale writes and restore',async t=>{
 const f=await fixture(t),owner=await f.user('owner@example.com'),viewer=await f.user('read@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const invite=await f.call('POST','/api/resources/'+space+'/invitations',{email:'read@example.com',role:'viewer'},owner);
 await f.call('POST','/api/invitations/'+invite.data.id+'/accept',{},viewer);
 const url='/api/spaces/'+space+'/engineering';
 const post=(body:unknown,session=owner)=>f.call('POST',url,body,session);
 const read=async()=>((await f.call('GET',url,undefined,owner)).data.entries as Entry[]).find(e=>e.kind==='table')!;
 assert.equal((await post({importTables:{database:'',tables:extract('id int primary key').tables}})).status,200);
 const first=await read();
 assert.equal(first.tracking?.version,1);
 assert.equal((await post({...first,fields:{...first.fields,Layout:'{}',Columns:design.columns},tracking:undefined})).status,200);
 const second=await read();
 assert.deepEqual(second.tracking,first.tracking);
 const reviewTable={id:first.id,revision:2,table:extract('id int primary key, tracking text, seen int').tables[0],
  choices:[{key:'Column tracking',action:'code'},{key:'Column price',action:'planned'}]};
 assert.equal((await post({reviewTable},viewer)).status,403);
 assert.equal((await post({reviewTable})).status,200);
 assert.equal((await post({reviewTable})).status,409);
 const third=await read();
 assert.equal(third.fields.Layout,'{}');
 assert.equal(third.tracking?.version,2);
 assert.ok(third.fields.Columns.includes('tracking text'));
 assert.ok(!third.fields.Columns.includes('seen int'));
 assert.equal(third.tracking?.notes[0].action,'planned');
 assert.equal(inspect(third,third.tracking,third.tracking?.review).status,'diverged');
 const history=url+'/'+first.id+'/history';
 const old=await f.call('GET',history+'?revision=1',undefined,owner);
 assert.equal(old.data.tracking.version,1);
 const result=await f.call('POST',history,{action:'restore',revision:1,head:3},owner);
 assert.equal(result.status,200);
 assert.equal((await read()).tracking?.version,2);
 assert.equal((await read()).fields.Columns,first.fields.Columns);
});
test('new Git declarations require an inventory and identical file scope',()=>{
 const original=extract('id int').tables[0],check=fromTable(original,binding);
 const e:Entry={kind:'table',revision:1,links:[],author:'editor',updated:1,versions:[],id:'1',name:'orders',fields:{Columns:'id int'},tracking:{...initialTracking(check),inventory:['orders','users']}};
 const result={tables:[original,{...original,name:'users'},{...original,name:'payments'}],warnings:[]};
 const scan=scanTables([e],result,binding,'');
 assert.deepEqual(scan.added,['payments']);
 assert.deepEqual(scan.extra,['users']);
 assert.deepEqual(scanTables([e],result,{...binding,paths:['other.sql']},'').added,[]);
});

test('legacy imports share a Git scope, while local tables are compared across the scope',async t=>{
 const {recoverSources}=await import('../server/service/legacy-table-source.ts');
 const {checkGit,localTable}=await import('../src/schema-check.ts');
 const sha='a'.repeat(40),paths=Array.from({length:10},(_,i)=>'src/'+i+'.sql');
 const row={project:JSON.stringify({path:'team/demo'}),revision:'main',id:'repo',latest:JSON.stringify({sha,files:{},pathsOnly:paths})};
 const mock=(rows:typeof row[])=>({all:async()=>rows}) as unknown as Parameters<typeof recoverSources>[0];
 const entries=Array.from({length:21},(_,i):Entry=>({kind:'table',id:String(i),revision:1,author:'test',versions:[],updated:1,links:[],
  name:i===20?'test-table':'t'+i,fields:i===20?{Columns:'id UUID PK'}:{Columns:'id int',Database:'',Source:'team/demo @ '+sha+' · '+paths[i%10]+':1 · sql'}}));
 await recoverSources(mock([row,row]),'space',entries);
 assert.ok(entries.every(e=>!e.tracking));
 await recoverSources(mock([row]),'space',entries);
 assert.equal(entries.filter(e=>e.tracking?.recovered).length,20);
 assert.equal(localTable(entries[20])?.status,'local');
 let broken=false,reads=0;
 t.mock.method(globalThis,'fetch',async(url:string)=>{
  if(!url.endsWith('preview'))return Response.json({repos:[{id:'repo',project:{path:'team/demo'},current:{sha,at:1},ref:'main',status:'ready'}]});
  reads++;
  if(broken)throw Error('offline');
  return Response.json({files:paths.map((path,i)=>({path,text:'CREATE TABLE t'+i+'(id int); CREATE TABLE t'+(i+10)+'(id int);'}))});
 });
 const result=await checkGit('space','csrf',entries);
 assert.equal(reads,1);
 assert.equal([...result.reports.values()].filter(r=>r.status==='sync').length,20);
 assert.equal(result.reports.get('20')?.status,'design');
 broken=true;
 assert.equal((await checkGit('space','csrf',entries)).reports.get('20')?.status,'unknown');
});
