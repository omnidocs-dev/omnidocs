import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gitClient} from '../server/service/git-client.ts';

test('self-managed HTTPS trusts only the configured CA and refuses redirects',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'omni-git-'));
 const previous=process.env.OMNIDOCS_GITLAB_SERVERS;
 t.after(async()=>{
  if(previous===undefined)delete process.env.OMNIDOCS_GITLAB_SERVERS;
  else process.env.OMNIDOCS_GITLAB_SERVERS=previous;
  await rm(dir,{recursive:true,force:true});
 });
 const caFile=join(dir,'cert.pem'),key=join(dir,'key.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',caFile,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
 const requests:string[]=[];
 const server=createServer({key:await readFile(key),cert:await readFile(caFile)},(req,res)=>{
  requests.push(String(req.url));
  if(req.headers['private-token']!=='fixture')return res.writeHead(403).end();
  if(req.url?.includes('search=redirect'))return res.writeHead(302,{Location:'/bad'}).end();
  res.writeHead(200,{'X-Next-Page':'2'}).end('[]');
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>server.close());
 const address=server.address();
 assert.ok(address&&typeof address!=='string');
 const url='https://127.0.0.1:'+address.port+'/gitlab';
 process.env.OMNIDOCS_GITLAB_SERVERS=JSON.stringify([{url}]);
 await assert.rejects(gitClient(url,'fixture').browse('',1),/self.signed/i);
 process.env.OMNIDOCS_GITLAB_SERVERS=JSON.stringify([{url,caFile}]);
 const client=gitClient(url,'fixture');
 assert.deepEqual(await client.browse('team',1),{items:[],more:true});
 await assert.rejects(client.browse('redirect',1),/302/);
 assert.equal(requests.length,2);
 assert.ok(requests.every(path=>path.startsWith('/gitlab/api/v4/projects?')));
});
