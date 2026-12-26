import {chromium} from 'playwright-core';
import express from 'express';
import {once} from 'node:events';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {fixture} from '../service-fixture.ts';

const cleanups=[];
try{
  const f=await fixture({after:fn=>cleanups.push(fn)});
  f.app.use(express.static('dist'));
  f.app.get('/{*path}',(_,res)=>res.sendFile(resolve('dist/index.html')));
  const server=f.app.listen(0,'127.0.0.1');
  cleanups.push(()=>new Promise(done=>server.close(done)));
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'chrome',headless:true});
  cleanups.push(()=>browser.close());
  const errors=[];
  async function session(account){
    const context=await browser.newContext({serviceWorkers:'block'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    const [name,value]=account.cookie.split('=');
    await context.addCookies([{name,value,url:origin,httpOnly:true,sameSite:'Lax'}]);
    const page=await context.newPage();
    page.on('pageerror',err=>errors.push(err.name));
    page.on('response',res=>{if(res.status()>=500)errors.push(res.status())});
    return page;
  }
  async function createSpace(account){
    const org=await f.create(account,'organization');
    const project=await f.create(account,'project',org);
    return {org,space:await f.create(account,'space',project)};
  }
  const owner=await f.user('owner-a@example.org'), second=await f.user('owner-b@example.org');
  const a=await createSpace(owner), b=await createSpace(second);
  async function grant(org,by,email,role,account){
    const invite=await f.call('POST','/api/resources/'+org+'/invitations',{email,role},by);
    assert.equal(invite.status,201);
    assert.equal((await f.call('POST','/api/invitations/'+invite.data.id+'/accept',{},account)).status,200);
  }
  await grant(b.org,second,'owner-a@example.org','viewer',owner);
  const editor=await f.user('editor@example.org');
  await grant(a.org,owner,'editor@example.org','editor',editor);
  const p=await session(owner);
  async function workspace(page,id,role){
    await page.goto(origin+'/#/space/'+id,{waitUntil:'networkidle'});
    await page.getByText('System context',{exact:true}).first().waitFor({timeout:10000});
    const labels=(await page.locator('body').innerText()).split('\n');
    assert.equal(labels.includes('Read-only access'),role==='viewer');
    assert.equal(labels.includes('Authenticated workspace'),role!=='viewer');
    for(const text of ['Access','Export workspace'])assert.equal(labels.includes(text),role==='owner',role+' '+text);
    console.log('Verified Studio controls for',role);
  }
  await workspace(await session(editor),a.space,'editor');
  await workspace(p,b.space,'viewer');
  await p.goto(origin+'/#/',{waitUntil:'networkidle'});
  const dashboard=async()=> (await p.locator('body').innerText()).split('\n');
  assert((await dashboard()).includes('Owner'));
  assert((await dashboard()).includes('Viewer'));
  const members=(await f.call('GET','/api/resources/'+b.org+'/access',undefined,second)).data.members;
  const membership=members.find(x=>x.email==='owner-a@example.org');
  assert.equal((await f.call('DELETE','/api/memberships/'+membership.id,undefined,second)).status,200);
  await p.reload({waitUntil:'networkidle'});
  assert((await dashboard()).includes('Owner'));
  assert(!(await dashboard()).includes('Viewer'));
  await workspace(p,a.space,'owner');
  assert.deepEqual(errors,[]);
  console.log('Revoked membership disappeared on reload. Original organization retained.');
}finally{
  for(const cleanup of cleanups.reverse())await cleanup();
}
