import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './service-fixture.ts';
import type {Dashboard} from '../shared/dashboard.ts';

test('dashboard scopes activity, drafts and watches to active accessible branches',async t=>{
 const f=await fixture(t);
 const owner=await f.user('owner@example.com'),peer=await f.user('peer@example.com'),other=await f.user('other@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const invite=await f.call('POST','/api/resources/'+project+'/invitations',{email:'peer@example.com',role:'editor'},owner);
 await f.call('POST','/api/invitations/'+invite.data.id+'/accept',{},peer);
 const base='/api/spaces/'+space+'/pages';
 const content=(text:string)=>({type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text}]}]});
 const post=async(path:string,body:unknown,user=owner)=>{
  const result=await f.call('POST',base+path,body,user);
  assert(result.status<300,JSON.stringify(result.data));
  return result.data;
 };
 const get=async(user=peer):Promise<Dashboard>=>{
  const result=await f.call('GET','/api/dashboard?offset=-210',undefined,user);
  assert.equal(result.status,200);
  return result.data;
 };
 assert.equal((await f.call('GET','/api/dashboard')).status,401);
 const parent=(await post('',{parent:null,content:content('Private')})).id;
 const child=(await post('',{parent,content:content('Internal')})).id;
 await post('',{parent:null,content:content('Public')});
 await post('/'+child+'/watch',{enabled:true},peer);
 await post('/writing/'+child,{base:1,revision:null,content:content('Personal draft')},peer);
 const before=await get();
 assert.equal(before.feeds.watching.total,1);
 assert.equal(before.feeds.drafts.items[0].href,'#/space/'+space+'/pages/'+child+'/edit');
 assert(!JSON.stringify(before).includes('Personal draft'));
 assert.equal((await get(owner)).feeds.drafts.total,0);
 assert.equal((await get(other)).feeds.recent.total,0);
 assert.equal(before.days.reduce((n,d)=>n+d.pages,0),3);
 await post('/'+parent+'/manage',{action:'policy',policy:{inherit:false,rules:[]}});
 const restricted=await get();
 assert.deepEqual(restricted.feeds.recent.items.map(item=>item.title),['Public']);
 assert.equal(restricted.feeds.drafts.total,0);
 assert.equal(restricted.feeds.watching.total,0);
 assert.equal(restricted.days.reduce((n,d)=>n+d.pages,0),1);
 await post('/'+parent+'/manage',{action:'archive',archived:true});
 assert.equal((await get(owner)).feeds.recent.total,1);
});
