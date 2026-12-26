import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './service-fixture.ts';
import {trim,sweepHistory} from '../server/service/retention.ts';
import {guardedUpgrade} from '../server/service/compatibility.ts';
import {defaultHistory} from '../shared/plans.ts';
import {starterWire} from '../shared/wireframe.ts';

test('version limits, pins, comments, grace period, scoped catalog history and immutable releases',async t=>{
 const f=await fixture(t),owner=await f.user('owner@example.com'),other=await f.user('outsider@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const root='/api/spaces/'+space,work=root+'/engineering',pages=root+'/pages';
 const get=async(url:string)=>(await f.call('GET',url,undefined,owner)).data;
 const post=async(url:string,body:unknown,status=200)=>{
  const result=await f.call('POST',url,body,owner);
  assert.equal(result.status,status,JSON.stringify(result.data));
  return result.data;
 };
 assert.deepEqual(['free','basic','pro','enterprise'].map(defaultHistory),[{versions:10,days:30},{versions:50,days:90},{versions:200,days:365},{versions:null,days:null}]);
 await f.db.transaction(sql=>sql.run("INSERT INTO history_limits(plan_id,versions,days) VALUES('free',2,30)"));
 const content=(text:string)=>({type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text}]},{type:'paragraph'}]});
 const page=pages+'/'+(await post(pages,{content:content('First'),parent:null},201)).id;
 await post(page+'/pins',{revision:1,pinned:true});
 await post(page+'/save',{version:1,content:content('Second')});
 await post(page+'/comments',{version:2,body:'Keep the original context'});
 for(let i=2;i<=5;i++)await post(page+'/save',{version:i,content:content('Edition '+(i+1))});
 const versions=async()=>(await get(page)).versions.map((v:{version:number})=>v.version);
 assert.deepEqual(await versions(),[6,5,2,1]);
 assert.equal((await get(page)).versions.at(-1).pinned,true);
 await post(page+'/pins',{revision:1,pinned:false});
 await sweepHistory(f.db);
 assert.deepEqual(await versions(),[6,5,2]);
 const now=Date.now();
 await f.db.transaction(sql=>trim(sql,space,'page',page.split('/').at(-1)!,now+86400000,{versions:1,days:1,installed:now+1}));
 assert.deepEqual(await versions(),[6,5,2]);
 await f.db.transaction(sql=>trim(sql,space,'page',page.split('/').at(-1)!,now+32*86400000));
 assert.deepEqual(await versions(),[6,2]);
 const link='#/space/'+space+'/pages/'+page.split('/').at(-1);
 const release=await post(work+'?returnId=1',{name:'Frozen',kind:'release',revision:0,links:[link],fields:{Version:'1'}});
 const snap=await get(work+'/releases/'+release.id);
 assert.ok(snap[link]);
 for(const input of [{kind:'table',fields:{Columns:'id bigint',Database:'Orders'}},{kind:'wireframe',wire:starterWire(),fields:{}}]){
  const body={...input,revision:0,name:'Orders',links:[]};
  const {id}=await post(work+'?returnId=1',body);
  const url=work+'/'+id+'/history';
  await post(url,{action:'pin',revision:1,pinned:true});
  for(let revision=1;revision<4;revision++)await post(work,{...body,id,revision,name:'Orders '+revision});
  assert.equal((await f.call('GET',url,undefined,other)).status,404);
  assert.deepEqual((await get(url)).versions.map((v:{revision:number})=>v.revision),[4,3,1]);
  assert.equal((await get(url+'?revision=1')).name,'Orders');
  await post(url,{action:'restore',revision:1,head:3},409);
  await post(url,{action:'restore',revision:1,head:4});
  assert.equal((await get(url+'?revision=5')).name,'Orders');
  assert.equal((await get(url+'?revision=4')).name,'Orders 3');
 }
 assert.deepEqual(await get(work+'/releases/'+release.id),snap);
 assert.deepEqual((await guardedUpgrade(f.db,f.root)).errors,[]);
});

test('architecture compare and restore respect head checks, review and protected baselines',async t=>{
 const f=await fixture(t),owner=await f.user('owner@example.com'),editor=await f.user('editor@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const base='/api/spaces/'+space,url=base+'/history';
 const get=async(path=url)=>(await f.call('GET',path,undefined,owner)).data;
 const post=async(path:string,body:unknown,status=200)=>{
  const r=await f.call('POST',path,body,owner);assert.equal(r.status,status,JSON.stringify(r.data));return r.data;
 };
 const invite=await post('/api/resources/'+space+'/invitations',{email:'editor@example.com',role:'editor'},201);
 await f.call('POST','/api/invitations/'+invite.id+'/accept',{},editor);
 const first=(await get()).versions[0],source=url+'/versions/'+first.id;
 await post(source,{action:'pin',pinned:true});
 assert.equal((await f.call('POST',source,{action:'pin',pinned:false},editor)).status,403);
 await f.db.transaction(sql=>sql.run("INSERT INTO history_limits(plan_id,versions,days) VALUES('free',2,30)"));
 let revision=first.revision;
 for(let i=1;i<=3;i++){
  const command={op:'entity.update',id:'system.main',viewId:'SystemContext',kind:'system',name:'Updated '+i,description:'Architecture',technology:''};
  revision=(await post(base+'/edits',{revision,commands:[command]})).revision;
 }
 const list=(await get()).versions;
 assert.deepEqual(list.map((v:{version:number})=>v.version),[4,3,1]);
 assert.deepEqual((await get(url+'/versions/'+list[0].id+'?from='+first.id)).before,(await get(source)).after);
 await post(source,{action:'restore',head:first.id},409);
 const copy=await post(source,{action:'restore',head:list[0].id});
 assert.equal((await get()).versions[0].revision,first.revision);
 await post(url+'/settings',{required:true,emails:['editor@example.com']});
 const proposal=await post(url+'/versions/'+list[0].id,{action:'restore',head:copy.id});
 assert.equal(proposal.pending,true);
 assert.equal((await get()).versions[0].id,copy.id);
 assert.deepEqual((await guardedUpgrade(f.db,f.root)).errors,[]);
 const result=await f.call('POST',url+'/proposals/'+proposal.id,{action:'approve',revision:list[0].revision},editor);
 assert.equal(result.status,200,JSON.stringify(result.data));
 assert.equal((await get()).versions[0].revision,list[0].revision);
});
