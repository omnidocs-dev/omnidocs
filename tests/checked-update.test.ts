import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {tmpdir} from 'node:os';

// Exercise the real maintenance lock, archives, checksums and failure traps.
// The fake Docker client never contacts a Docker daemon or an existing service.
for(const failure of ['pull','external-pull','dump','migration','interrupted','none']){
 test('checked Compose update with '+failure+' failure',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'omni-compose-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(path.join(root,'scripts'));
  for(const file of ['omnidocs','scripts/compose-env.sh','scripts/backup-security.sh','scripts/backup-crypto.mjs'])await copyFile(file,path.join(root,file));
  await writeFile(path.join(root,'docker'),`#!/usr/bin/env bash
set -eu
printf '%s\\n' "$*" >> calls
case "$*" in
 *"pull --policy missing"*) if [[ "$FAIL" == *pull ]]; then exit 15; fi;;
 *"ps --status running"*) echo running;;
 *"pg_dump"*) if [[ "$FAIL" == dump ]]; then exit 13; fi; echo sample;;
 *"pg_restore --list"*) grep sample;;
 *"tar -czf"*) tar -czf - -T /dev/null;;
 *"server/upgrade-storage.ts"*) if [[ "$FAIL" == migration ]]; then exit 42; elif [[ "$FAIL" == interrupted ]]; then exit 14; fi;;
esac
`,{mode:0o700});
  const result=spawnSync('bash',['omnidocs','update'],{cwd:root,encoding:'utf8',env:{
   HOME:root,PATH:root+':'+process.env.PATH,FAIL:failure,OMNIDOCS_POSTGRES_PASSWORD:'test',
   OMNIDOCS_DATABASE_MODE:failure==='external-pull'?'external':'bundled'
  }});
  const log=await readFile(path.join(root,'calls'),'utf8');
  if(failure.endsWith('pull')){
   assert.equal(result.status,15,result.stderr);
   assert.match(log,failure==='external-pull'?/pull --policy missing database-tools$/m:/pull --policy missing database$/m);
   assert.doesNotMatch(log,/build backend|stop backend|pg_dump|upgrade-storage|up -d/);
   return;
  }
  assert.match(log,/pull --policy missing database[\s\S]*build backend frontend[\s\S]*stop backend[\s\S]*pg_dump/);
  if(failure==='none'){
   assert.equal(result.status,0,result.stderr);
   assert.match(log,/pg_restore --list[\s\S]*server\/upgrade-storage.ts[\s\S]*up -d --no-build --wait/);
   assert.doesNotMatch(log,/start backend/);
  }else if(failure==='interrupted'){
   assert.equal(result.status,14);
   assert.doesNotMatch(log,/start backend|up -d --no-build --wait backend/);
  }else{
   assert.equal(result.status,failure==='dump'?13:42,result.stderr);
   assert.match(log,/start backend/);
   assert.doesNotMatch(log,/up -d --no-build --wait backend/);
   if(failure==='dump')assert.doesNotMatch(log,/upgrade-storage/);
  }
 });
}

test('migrate-backup rejects checksum drift before Docker and leaves the input intact',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omni-backup-test-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 for(const name of ['database.dump','workspaces.tar.gz','SHA256SUMS'])await writeFile(path.join(root,name),'original');
 const result=spawnSync('bash',['omnidocs','migrate-backup',root],{env:{...process.env,OMNIDOCS_BACKUP_DIR:path.join(root,'output')}});
 assert.notEqual(result.status,0);
 assert.equal(await readFile(path.join(root,'database.dump'),'utf8'),'original');
});
