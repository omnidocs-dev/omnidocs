import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,password} from './service-fixture.ts';

test('member profile edits only the authenticated display name',async t=>{
 const f=await fixture(t),one=await f.user('one@example.com'),other=await f.user('two@example.com');
 const read=(who=one)=>f.call('GET','/api/profile',undefined,who);
 assert.equal((await f.call('GET','/api/profile')).status,401);
 const profile=(await read()).data;
 assert.equal(profile.canChangePassword,true);
 assert.equal(profile.linked,false);
 assert.equal(profile.password,undefined);
 assert.ok(profile.joined>0);
 for(const body of [{name:''},{name:'admin',email:'two@example.com'},{name:'test',role:'owner'}])
  assert.equal((await f.call('POST','/api/profile',body,one)).status,422);
 assert.equal((await f.call('POST','/api/profile',{name:'new'},{...one,csrf:'wrong'})).status,403);
 assert.equal((await f.call('POST','/api/profile',{name:'  نام جدید  '},one)).status,200);
 assert.equal((await read()).data.name,'نام جدید');
 assert.equal((await read(other)).data.name,'two');
 assert.equal((await f.call('GET','/api/auth/me',undefined,one)).data.user.name,'نام جدید');
});

test('password change requires current password and rotates sessions and recovery links atomically',async t=>{
 const f=await fixture(t),email='local@example.com',member=await f.user(email);
 const login=(password:string)=>f.call('POST','/api/auth/login',{email,password});
 const other=await login(password);
 const newPassword='Replacement-password-2026',input={currentPassword:password,newPassword};
 const change=(body:unknown,session=member)=>f.call('POST','/api/auth/change-password',body,session);
 assert.equal((await change(input,{...member,csrf:'wrong'})).status,403);
 assert.equal((await change({...input,currentPassword:'not correct'})).status,403);
 assert.equal((await change({...input,newPassword:'short'})).status,422);
 assert.equal((await change({...input,newPassword:password})).status,422);
 await f.call('POST','/api/auth/forgot',{email});
 await f.drainMail();
 const token=f.mail.find(m=>m.text.includes('/reset/'))!.text.match(/reset\/(\S+)/)![1];
 const result=await change(input);
 assert.equal(result.status,200);
 assert.notEqual(result.cookie,member.cookie);
 assert.notEqual(result.data.csrf,member.csrf);
 for(const cookie of [other.cookie,member.cookie])
  assert.equal((await f.call('GET','/api/profile',undefined,{cookie,csrf:''})).status,401);
 const rotated={cookie:result.cookie,csrf:result.data.csrf};
 assert.equal((await f.call('POST','/api/profile',{name:'Still here'},rotated)).status,200);
 assert.equal((await f.call('POST','/api/auth/reset',{token,password})).status,400);
 assert.equal((await login(password)).status,401);
 assert.equal((await login(newPassword)).status,200);
 await f.drainMail();
 assert.ok(f.mail.some(m=>m.subject==='Your OmniDocs password changed'&&!m.text.includes(newPassword)));
});
