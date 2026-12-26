import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {rename,writeFile} from 'node:fs/promises';
import {fixture} from './service-fixture.ts';
import {queueMail} from '../server/service/mail.ts';
import {protectStorage,vault,mailContext} from '../server/service/secret-storage.ts';
import {readSecretFiles} from '../server/service/secret-files.ts';

test('legacy MFA and outbox survive encryption and rotation and fail closed on missing key or tampering',async t=>{
 const f=await fixture(t),secret='A'.repeat(32),recipient='user@example.com';
 await f.db.transaction(async sql=>{
  await sql.run("INSERT INTO admin_mfa(id,environment_id,secret) VALUES(1,'',?)",[secret]);
  await sql.run("INSERT INTO mail_outbox(id,recipient,subject,body,html,next_at,expires_at) VALUES('a',?,'Title','legacy text','legacy html',?,?)",[recipient,Date.now()+1e6,Date.now()+2e6]);
  await queueMail(sql,recipient,{text:'sensitive text',subject:'New link'});
 });
 const db=await protectStorage(f.db,f.root);
 async function check(database:typeof db){
  return database.transaction(async sql=>{
   const [mfa]=await sql.all<{secret:string}>('SELECT secret FROM admin_mfa');
   const [mail]=await sql.all<{body:string;html:string}>("SELECT body,html FROM mail_outbox WHERE id='a'");
   assert.notEqual(mfa.secret,secret);
   assert.equal(vault(sql).open('admin_mfa:1',mfa.secret),secret);
   assert.equal(vault(sql).open(mailContext('a',recipient,'Title'),mail.body),'legacy text');
   assert.equal(vault(sql).open(mailContext('a',recipient,'Title')+'/html',mail.html),'legacy html');
   assert.throws(()=>vault(sql).open(mailContext('a','another@example.com','Title'),mail.body));
   assert.throws(()=>vault(sql).open('admin_mfa:1',mfa.secret+'abcd'));
   return mfa.secret;
  });
 }
 const old=await check(db),rotated=await protectStorage(db,f.root,true);
 assert.notEqual(await check(rotated),old);
 await rotated.transaction(async sql=>assert.equal(vault(sql).open('admin_mfa:1',old),secret));
 await rename(f.root+'/.security-keys',f.root+'/saved');
 await assert.rejects(protectStorage(f.db,f.root),/Missing service keyring/);
 await writeFile(f.root+'/token','private-value\n');
 const env={OMNIDOCS_AI_TOKEN:'old',OMNIDOCS_AI_TOKEN_FILE:f.root+'/token'};
 readSecretFiles(env);assert.equal(env.OMNIDOCS_AI_TOKEN,'private-value');
});
test('encrypted backups authenticate the complete ordered stream, including its end',()=>{
 const key=randomBytes(32),input=randomBytes(2200000);
 const run=(mode:string,data:Buffer,k=key)=>spawnSync(process.execPath,['scripts/backup-crypto.mjs',mode],{input:Buffer.concat([k,data]),maxBuffer:4000000});
 const sealed=run('seal',input);assert.equal(sealed.status,0);
 const archive=sealed.stdout;
 const result=run('open',archive);
 assert.equal(result.status,0);assert.ok(result.stdout.equals(input));
 assert.notEqual(run('open',archive,randomBytes(32)).status,0);
 assert.notEqual(run('open',archive.subarray(0,-20)).status,0);
 archive[1700000]^=1;
 assert.notEqual(run('open',archive).status,0);
});
test('diagram links expose a single projection without workspace source or hidden metadata',async t=>{
 const f=await fixture(t),user=await f.user('owner@example.com');
 const org=await f.create(user,'organization'),project=await f.create(user,'project',org),space=await f.create(user,'space',project);
 const base='/api/spaces/'+space;
 const views=await f.call('GET',base+'/share-views',undefined,user);
 assert.ok(views.data.length>=2);
 const link=await f.call('POST',base+'/shares',{mode:'public',view:'SystemContext'},user);
 assert.equal(link.status,201);
 const token=link.data.url.split('/').at(-1);
 const read=(key:string)=>f.call('GET','/api/share/'+key+'/workspace');
 const r=await read(token);
 assert.equal(r.status,200);
 assert.deepEqual(r.data.files,[]);
 assert.equal(r.data.projection.views.length,1);
 assert.ok(r.data.projection.entities.length);
 assert.doesNotMatch(JSON.stringify(r.data),/Containers|structurizr|Private independent documentation|system\.main/);
 assert.equal((await read(token.split('.')[0])).status,404);
 assert.equal((await read(token.replace('SystemContext','Containers'))).status,404);
 await f.call('DELETE','/api/shares/'+link.data.id,undefined,user);
 assert.equal((await read(token)).status,404);
});
test('assistant excludes private pages for owners and masks credentials before dispatch',async t=>{
 const f=await fixture(t),owner=await f.user('owner@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const base='/api/spaces/'+space;
 for(const [key,value] of Object.entries({OMNIDOCS_AI_URL:'https://mock.invalid/chat',OMNIDOCS_AI_MODEL:'local',OMNIDOCS_AI_SPACES:space,OMNIDOCS_AI_HOSTS:'mock.invalid'})){
  const previous=process.env[key];process.env[key]=value;
  t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
 }
 let sent='';
 t.mock.method(globalThis,'fetch',async(_url:URL,options:RequestInit)=>{sent=String(options.body);return Response.json({choices:[{message:{content:'ok'}}]});});
 const post=(path:string,data:unknown)=>f.call('POST',base+path,data,owner);
 const page=await post('/pages',{parent:null,content:{type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'SpecialGuide'}]}]}});
 const ask=()=>post('/assistant',{question:'password=do-not-send',query:'SpecialGuide'});
 assert.equal((await ask()).status,200);
 assert.match(sent,/redacted/);assert.doesNotMatch(sent,/do-not-send/);
 sent='';
 await post('/pages/'+page.data.id+'/manage',{action:'policy',policy:{inherit:false,rules:[]}});
 assert.equal((await ask()).status,404);assert.equal(sent,'');
 process.env.OMNIDOCS_AI_SPACES='none';
 assert.deepEqual((await f.call('GET',base+'/assistant',undefined,owner)).data,{});
});
