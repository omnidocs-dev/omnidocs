import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './service-fixture.ts';
test('timeline respects page revocation for both event metadata and historical ERD',async t=>{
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
 const path='/engineering';
 await call(path,{name:'First',kind:'table',fields:{Columns:'id UUID PK'},links:[pageUrl(space,id)],revision:0});
 const [first]=(await call(path)).entries;
 await new Promise(resolve=>setTimeout(resolve,12));
 await call(path,{...first,fields:{Columns:'id UUID PK\nflag text'},links:[]});
 const history=async()=> (await call('/timeline',undefined,peer)).events as Moment[];
 const events=await history();
 assert.ok(events.some(e=>e.id===id&&e.title==='Orders'));
 assert.deepEqual(events.filter(e=>e.id===first.id).map(e=>e.revision).sort(),[1,2]);
 const at='/timeline?at='+first.updated;
 assert.equal((await call(at,undefined,peer)).tables[0].fields.Columns,'id UUID PK');
 await call('/pages/'+id+'/manage',{action:'policy',policy:{inherit:false,rules:[]}});
 assert.ok(!(await history()).some(e=>e.id===id||e.id===first.id&&e.revision===1));
 assert.equal((await call(at)).tables.length,1);
 const hidden=await f.call('GET',base+at,undefined,peer);
 assert.ok(hidden.status===404||hidden.status===200&&hidden.data.tables.length===0);
 const outsider=await f.user('outside@example.com');
 assert.ok([403,404].includes((await f.call('GET',base+'/timeline',undefined,outsider)).status));
});
import {pageUrl} from '../shared/pages.ts';
import {asOf,chronological,previous,type Moment} from '../shared/time-machine/timeline.ts';
test('ERD never substitutes an older version for a missing or restricted one',()=>{
 const a={id:'a',revision:1,updated:10,visible:true};
 const b={...a,revision:3,updated:30};
 assert.deepEqual(asOf([b,a],20),{selected:[],incomplete:true});
 assert.deepEqual(asOf([b,a],10),{selected:[a],incomplete:false});
 assert.deepEqual(asOf([a,{...b,visible:false}],40),{selected:[],incomplete:true});
});
test('comparison follows the same document even across other edits',()=>{
 const a:Moment={source:'page',kind:'page',id:'a',revision:1,at:1,author:'owner',title:'A',label:'v1'};
 const b={...a,revision:2,at:3};
 const events=chronological([b,{...a,id:'other',at:2},a]);
 assert.equal(previous(events,b),a);
 assert.equal(previous(events,a),undefined);
});

import {frameDelta} from '../src/time-machine/frame-delta.ts';
import type {Entry} from '../shared/engineering.ts';
test('frame highlights individual ERD additions, edits and removals, ignoring sort order',()=>{
 const table=(id:string,Columns:string)=>({id,name:id,fields:{Columns},links:[],kind:'table',author:'User',updated:1,revision:1,versions:[]} satisfies Entry);
 const a=table('Orders','id int\namount int\nold text'),b=table('Orders','amount bigint\nid int\nnote text');
 const delta=frameDelta({tables:[a,table('People','name text')],text:''},{tables:[table('Stores','name text'),b],text:''});
 assert.deepEqual(delta.cues.map(c=>c.tone+' '+c.name).sort(),['added Orders.note','added Stores','changed Orders.amount','removed Orders.old','removed People']);
});
test('text frames retain removed and added lines and ignore identical snapshots',()=>{
 const a={text:'Intro\nold\n'},b={text:'Intro\nnew\n'};
 assert.deepEqual(frameDelta(a,b).cues.map(c=>c.tone),['removed','added']);
 assert.deepEqual(frameDelta(a,a).cues,[]);
});

import {scopedMoments} from '../shared/time-machine/timeline.ts';
test('page-local playback excludes other documents and never falls back to unrelated history',()=>{
 const page:Moment={source:'page',kind:'page',id:'one',revision:1,at:1,author:'user',title:'Same title',label:'v1'};
 const list=[page,{...page,id:'two'},{...page,kind:'sequence'},{...page,revision:2}];
 assert.deepEqual(scopedMoments(list,'page','one'),[page,list[3]]);
 assert.deepEqual(scopedMoments(list,'page','missing'),[]);
 assert.equal(scopedMoments(list,'page').length,3);
 assert.deepEqual(scopedMoments(list),list);
});
