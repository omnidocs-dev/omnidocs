import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './service-fixture.ts';

test('hosted API applies browser policy and prevents caching for members and guests',async t=>{
 const f=await fixture(t);
 const member=await f.user('member@example.org');
 for(const [path,login,expected] of [
  ['/api/health',undefined,200],
  ['/api/tree',member,200],
  ['/api/tree',undefined,401],
  ['/admin/api/users',member,401]
 ] as const){
  const {headers,status}=await f.call('GET',path,undefined,login);
  assert.equal(status,expected,path);
  assert.equal(headers['cache-control'],'no-store');
  assert.equal(headers['permissions-policy'],'camera=(), microphone=(), geolocation=()');
  assert.equal(headers['x-content-type-options'],'nosniff');
  assert.equal(headers['x-frame-options'],'DENY');
  assert.equal(headers['referrer-policy'],'no-referrer');
  assert.match(String(headers['content-security-policy']),/frame-ancestors 'none'/);
 }
});
