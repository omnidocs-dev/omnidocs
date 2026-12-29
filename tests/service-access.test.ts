import {queueDailyReports} from '../server/service/daily-report.ts';
import test from 'node:test';
import {createHash,createHmac,generateKeyPairSync,sign} from 'node:crypto';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {normalizeSixDigitCode} from '../src/SignInFields.tsx';
import {initializePersonalAccounts} from '../server/service/personal-accounts.ts';
import {tenantDatabase,origin,password,createServiceApp,seedCaptcha,request,fixture,type Login,type TestCaptcha,type Mail} from './service-fixture.ts';

test('verified accounts, private hierarchy, invitation inheritance, future descendants and revocation are enforced server-side',async t=>{
 const f=await fixture(t),alice=await f.user('alice@example.com'),bob=await f.user('bob@example.com'),eve=await f.user('eve@example.com');
 const organization=await f.create(alice,'organization'),project=await f.create(alice,'project',organization),space=await f.create(alice,'space',project);
 assert.deepEqual((await f.call('GET','/api/health')).data,{status:'ok'});
 assert.deepEqual((await f.call('GET','/api/tree',undefined,eve)).data.resources,[]);
 assert.equal((await f.call('GET',`/api/spaces/${space}/workspace`)).status,401);
 assert.equal((await f.call('GET',`/api/spaces/${space}/workspace`,undefined,eve)).status,404);
 assert.equal((await f.call('POST','/api/resources',{kind:'space',parentId:organization,name:'Wrong parent',description:'Invalid tree'},alice)).status,422);
 const invite=await f.call('POST',`/api/resources/${organization}/invitations`,{email:'BOB@example.com',role:'editor'},alice);assert.equal(invite.status,201);
 assert.equal((await f.call('POST',`/api/invitations/${invite.data.id}/accept`,{},eve)).status,404);
 assert.equal((await f.call('POST',`/api/invitations/${invite.data.id}/accept`,{},bob)).status,200);
 const second=await f.create(alice,'space',project),workspace=await f.call('GET',`/api/spaces/${second}/workspace`,undefined,bob);assert(workspace.data.writable);
 assert.equal((await f.call('POST',`/api/resources/${project}/invitations`,{email:'eve@example.com',role:'viewer'},bob)).status,403);
 assert.equal((await f.call('POST',`/api/spaces/${space}/shares`,{mode:'public'},bob)).status,403);
 const command={op:'entity.update',id:'system.main',viewId:'SystemContext',kind:'system',name:'Edited by member',description:'Changed only in this space',technology:''};
 const saved=await f.call('POST',`/api/spaces/${second}/edits`,{revision:workspace.data.revision,commands:[command]},bob);assert.equal(saved.status,200);
 assert.equal((await f.call('POST',`/api/spaces/${second}/edits`,{revision:workspace.data.revision,commands:[command]},bob)).status,409);
 const original=await f.call('GET',`/api/spaces/${space}/workspace`,undefined,alice);assert(!original.data.files.some((file:{content:string})=>file.content.includes('Edited by member')));
 const lower=await f.call('POST',`/api/resources/${space}/invitations`,{email:'bob@example.com',role:'viewer'},alice);await f.call('POST',`/api/invitations/${lower.data.id}/accept`,{},bob);
 assert((await f.call('GET',`/api/spaces/${space}/workspace`,undefined,bob)).data.writable,'direct viewer cannot downgrade inherited editor');
 const access=await f.call('GET',`/api/resources/${organization}/access`,undefined,alice);await f.call('DELETE',`/api/memberships/${access.data.members[0].id}`,undefined,alice);
 assert.equal((await f.call('GET',`/api/spaces/${second}/workspace`,undefined,bob)).status,404);
 const remaining=await f.call('GET',`/api/spaces/${space}/workspace`,undefined,bob);assert.equal(remaining.data.writable,false);assert.equal(remaining.data.editToken,undefined);
 const childOnly=(await f.call('GET','/api/tree',undefined,bob)).data.resources;
 assert.equal(childOnly.find((resource:{id:string})=>resource.id===organization).description,'');
 assert.equal(childOnly.find((resource:{id:string})=>resource.id===organization).name,'Shared organization');
 assert.equal(childOnly.find((resource:{id:string})=>resource.id===project).name,'Shared project');
 assert.equal((await f.call('GET','/api/wiki/'+organization,undefined,bob)).status,404);
 assert(!childOnly.some((resource:{id:string})=>resource.id===second));
 assert.equal((await f.call('POST',`/api/spaces/${space}/edits`,{revision:remaining.data.revision,commands:[command]},bob)).status,403);
 assert.equal((await f.call('GET','/api/workspace',undefined,alice)).status,404,'local workspace API must not leak into service');
});

test('public and email-restricted links grant read-only access, expire and revoke independently of memberships',async t=>{
 const f=await fixture(t),alice=await f.user('alice@example.com'),bob=await f.user('bob@example.com'),eve=await f.user('eve@example.com');
 const org=await f.create(alice,'organization'),project=await f.create(alice,'project',org),space=await f.create(alice,'space',project);
 const publicShare=await f.call('POST',`/api/spaces/${space}/shares`,{mode:'public'},alice);const token=publicShare.data.url.split('/').at(-1);
 const read=await f.call('GET',`/api/share/${token}/workspace`);assert.equal(read.status,200);assert.equal(read.data.writable,false);assert.equal(read.data.editToken,undefined);assert.equal(read.headers['cache-control'],'no-store');assert.equal(read.headers['x-frame-options'],'DENY');
 assert.equal((await f.call('POST',`/api/spaces/${space}/edits`,{revision:read.data.revision,commands:[]},{cookie:'',csrf:token})).status,403);
 const privateShare=await f.call('POST',`/api/spaces/${space}/shares`,{mode:'restricted',emails:['BOB@example.com']},alice),privateToken=privateShare.data.url.split('/').at(-1);
 assert.equal((await f.call('GET',`/api/share/${privateToken}/workspace`)).status,401);
 assert.equal((await f.call('GET',`/api/share/${privateToken}/workspace`,undefined,eve)).status,403);
 assert.equal((await f.call('GET',`/api/share/${privateToken}/workspace`,undefined,bob)).status,200);
 assert.equal((await f.call('GET',`/api/spaces/${space}/workspace`,undefined,bob)).status,404,'share does not create membership');
 await f.call('DELETE',`/api/shares/${publicShare.data.id}`,undefined,alice);assert.equal((await f.call('GET',`/api/share/${token}/workspace`)).status,404);
 assert.equal((await f.call('GET',`/api/spaces/${space}/workspace`,undefined,alice)).status,200);
 await f.db.transaction(sql=>sql.run('UPDATE shares SET expires=0 WHERE id=?',[privateShare.data.id]));assert.equal((await f.call('GET',`/api/share/${privateToken}/workspace`,undefined,bob)).status,404);
 await f.drainMail();
 assert.equal(f.mail.filter(m=>m.text.includes(privateShare.data.url)).length,1);
 assert(!f.mail.some(m=>m.text.includes(publicShare.data.url)));
 const stored=await f.db.transaction(sql=>sql.all<{hash:string}>('SELECT hash FROM shares WHERE id=?',[publicShare.data.id]));assert.notEqual(stored[0].hash,token);
});

test('unverified identities, CSRF, replayed verification and password reset cannot bypass access controls',async t=>{
 const f=await fixture(t),email='new@example.com',preActivationPassword='Pre-activation-password-123';
 await f.call('POST','/api/auth/register',{email,name:'New user',password:preActivationPassword});
 assert.equal((await f.call('POST','/api/auth/login',{email,password:preActivationPassword})).status,401);
 assert.equal((await f.call('GET','/api/tree')).status,401);
 const [pending]=await f.db.transaction(sql=>sql.all<{id:string;password:string}>('SELECT id,password FROM users WHERE email=?',[email]));
 assert.equal(pending.password,'!');
 const {digest}=await import('../server/service/security.ts');
 const legacyToken='legacy-unverified-session';
 await f.db.transaction(sql=>sql.run('INSERT INTO sessions(hash,user_id,csrf,expires) VALUES(?,?,?,?)',[digest(legacyToken),pending.id,'legacy-csrf',Date.now()+60_000]));
 const legacy={cookie:`omnidocs_session=${legacyToken}`,csrf:'legacy-csrf'};
 assert.equal((await f.call('GET','/api/tree',undefined,legacy)).status,403);
 await f.drainMail();
 const token=f.mail[0].text.match(/verify\/(\S+)/)![1];
 assert.equal((await f.call('POST','/api/auth/verify',{token})).status,422);
 assert.equal((await f.call('POST','/api/auth/verify',{token,password})).status,200);
 assert.equal((await f.call('POST','/api/auth/verify',{token,password})).status,400);
 assert.equal((await f.call('GET','/api/auth/me',undefined,legacy)).data.user,null);
 assert.equal((await f.call('POST','/api/auth/login',{email,password:preActivationPassword})).status,401);
 const login=await f.call('POST','/api/auth/login',{email,password}),session={cookie:login.cookie,csrf:login.data.csrf};
 assert.equal(login.status,200);
 assert.equal((await request(f.app,'POST','/api/resources',{kind:'organization',name:'No CSRF',description:'Must fail'},{...session,csrf:'bad'})).status,403);
 assert.equal((await request(f.app,'POST','/api/resources',{kind:'organization',name:'Bad origin',description:'Must fail'},session,'https://evil.example')).status,403);
 await f.call('POST','/api/auth/forgot',{email:'new@example.com'});await f.drainMail();const reset=f.mail.find(m=>m.text.includes('/reset/'))!.text.match(/reset\/(\S+)/)![1];
 assert.equal((await f.call('POST','/api/auth/reset',{token:reset,password:'Another-Strong-Password-123'})).status,200);
 await f.drainMail();
 assert(f.mail.some(m=>m.subject==='Your OmniDocs password changed'));
 assert.equal((await f.call('GET','/api/auth/me',undefined,session)).data.user,null);
 assert.equal((await f.call('POST','/api/auth/login',{email:'new@example.com',password})).status,401);
});

test('account sessions, hierarchy and independent workspace documents survive a service restart',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-service-restart-'));let service=await createServiceApp({root,origin,devMail:true,mail:async()=>{throw new Error('Development mail must not use an external transport.');}});
 t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
 await request(service.app,'POST','/api/auth/register',{email:'restart@example.com',name:'Restart',password});
 const [token]=await service.db.transaction(sql=>sql.all<{hash:string}>('SELECT hash FROM auth_tokens'));assert(token.hash.length===64);
 await service.drainMail();const {readdir,readFile}=await import('node:fs/promises');const messages=await readdir(path.join(root,'development-mail'));const mail=JSON.parse(await readFile(path.join(root,'development-mail',messages[0]),'utf8'));
 await request(service.app,'POST','/api/auth/verify',{token:mail.text.match(/verify\/(\S+)/)[1],password});
 const login=await request(service.app,'POST','/api/auth/login',{email:'restart@example.com',password}),session={cookie:login.cookie,csrf:login.data.csrf};
 let parent:string|undefined;for(const kind of ['organization','project','space']){const creation=await request(service.app,'POST','/api/resources',{kind,parentId:parent,name:kind,description:'Persists after restart'},session);assert.equal(creation.status,201);parent=creation.data.id;}
 const workspaceUrl=`/api/spaces/${parent}/workspace`, historyUrl=`/api/spaces/${parent}/history`;
 const before=await request(service.app,'GET',workspaceUrl,undefined,session);
 const edited=await request(service.app,'POST',`/api/spaces/${parent}/edits`,{revision:before.data.revision,commands:[
  {op:'entity.update',id:'system.main',viewId:'SystemContext',kind:'system',name:'Survives restart',description:'Revision persisted',technology:''},
 ]},session);
 assert.equal(edited.status,200);
 await service.close();service=await createServiceApp({root,origin,devMail:true});
 assert.equal((await request(service.app,'GET','/api/tree',undefined,session)).data.resources.length,3);
 const reopened=await request(service.app,'GET',workspaceUrl,undefined,session);
 assert.equal(reopened.status,200);
 assert.equal(reopened.data.revision,edited.data.revision);
 const {versions}=(await request(service.app,'GET',historyUrl,undefined,session)).data;
 assert.equal(versions.length,2);
 const original=await request(service.app,'GET',`${historyUrl}/versions/${versions[1].id}`,undefined,session);
 assert.deepEqual(original.data.after,before.data.files);
 await service.db.transaction(sql=>sql.run('UPDATE sessions SET expires=0'));
 assert.equal((await request(service.app,'POST','/api/auth/logout',{},session)).status,200,'expired sessions can still be signed out locally');
});

test('failed authentication is rate limited even when its transaction rolls back',async t=>{
 const f=await fixture(t);for(let i=0;i<12;i++)assert.equal((await f.call('POST','/api/auth/login',{email:'unknown@example.com',password:'wrong'})).status,401);
 assert.equal((await f.call('POST','/api/auth/login',{email:'unknown@example.com',password:'wrong'})).status,429);
});

test('hosted API rejects compressed JSON for ordinary requests and workspace imports',async t=>{
 const {app}=await fixture(t);
 for(const url of ['/api/auth/register','/api/spaces/import']){
  const response=await request(app,'POST',url,{sample:true},undefined,origin,'127.0.0.1',undefined,null,true);
  assert.equal(response.status,415);
 }
});

test('successful registration and password sign-ins can start without CAPTCHA',async t=>{
 const credentials={username:'admin',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials);
 const post=(url:string,body:unknown)=>request(f.app,'POST',url,body,undefined,origin,'127.0.0.1',undefined,null);
 const member=await f.user('first-attempt@example.com');
 assert(member.cookie);
 assert.equal((await post('/api/auth/register',{email:'new-member@example.com',name:'New member'})).status,202);
 assert.equal((await post('/api/auth/login',{email:'first-attempt@example.com',password})).status,200);
 assert.equal((await post('/api/auth/login',{email:'first-attempt@example.com',password})).status,200);
 assert.equal((await post('/admin/api/login',credentials)).status,200);
});

test('CAPTCHA is issued as an image and is bound to one submission, action and client',async t=>{
 const f=await fixture(t,{username:'admin',password:'Separate-Admin-Password-123'});
 const challenge=await f.call('POST','/api/auth/captcha',{purpose:'login'});
 assert.equal(challenge.status,200);
 assert.deepEqual(Object.keys(challenge.data).sort(),['id','image']);
 assert.match(challenge.data.image,/^data:image\/png;base64,iVBORw0KGgo/);
 const body={email:'person@example.com',password};
 const login=(captcha:TestCaptcha|null,client='127.0.0.1')=>request(f.app,'POST','/api/auth/login',body,undefined,origin,client,undefined,captcha);
 const failed=await login(null);
 assert.equal(failed.status,401);
 assert.equal(failed.data.captchaRequired,true);
 const retry=await login(null);
 assert.equal(retry.status,400);
 assert.equal(retry.data.captchaRequired,true);
 assert.equal((await login(await seedCaptcha(f.app,'register'))).status,400);
 assert.equal((await login(await seedCaptcha(f.app,'login','127.0.0.1',Date.now()-1))).status,400);
 const wrong=await seedCaptcha(f.app,'login');
 assert.equal((await login({...wrong,answer:'654321'})).status,400);
 assert.equal((await login(wrong)).status,400);
 const once=await seedCaptcha(f.app,'login');
 assert.equal((await login(once,'127.0.0.2')).status,400);
 assert.equal((await login(once)).status,401);
 assert.equal((await login(once)).status,400);
 assert.equal((await request(f.app,'POST','/admin/api/login',{username:'admin',password:'wrong'},undefined,origin,'127.0.0.1',undefined,null)).status,401);
 for(let index=0;index<11;index++)assert.equal((await f.call('POST','/admin/api/login',{username:'admin',password:'wrong'})).status,401);
 const limited=await f.call('POST','/admin/api/login',{username:'admin',password:'wrong'});
 assert.equal(limited.status,429);
 assert.ok(Number(limited.headers['retry-after'])>0&&Number(limited.headers['retry-after'])<=900);
});

test('ZITADEL sign-in validates the identity and honors the administrator toggle',async t=>{
 const issuer='https://identity.example.test',clientId='omnidocs-test';
 const credentials={username:'admin',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials,undefined,tenantDatabase('identity'));
 const member=await f.user('member@example.com');
 const signed=await f.call('POST','/admin/api/login',credentials);
 const admin={cookie:signed.cookie,csrf:signed.data.csrf};
 const settings='/admin/api/zitadel',configuration=settings+'/config',start='/api/auth/zitadel/start',callback='/api/auth/zitadel/callback';
 assert.deepEqual((await f.call('GET',settings,undefined,admin)).data,{issuer:'',clientId:'',enabled:false,allowedNetworks:'',callbackUrl:origin+callback});
 assert.equal((await f.call('GET',start)).headers.location,'/#/login/zitadel-error');
 assert.equal((await f.call('POST',settings,{enabled:true},member)).status,401);
 assert.equal((await f.call('POST',settings,{enabled:true},{...admin,csrf:'wrong'})).status,403);
 assert.equal((await f.call('POST',settings,{enabled:true},admin)).status,409);
 assert.equal((await f.call('POST',configuration,{issuer,clientId},member)).status,401);
 assert.equal((await f.call('POST',configuration,{issuer:'http://identity.example.test',clientId},admin)).status,422);
 assert.equal((await f.call('POST',configuration,{issuer,clientId},admin)).status,200);
 assert.deepEqual((await f.call('GET',settings,undefined,admin)).data,{issuer,clientId,enabled:false,allowedNetworks:'',callbackUrl:origin+callback});
 assert.equal((await f.call('POST',settings,{enabled:true},admin)).status,200);
 assert.equal((await f.call('GET','/api/auth/registration')).data.zitadelEnabled,true);

 const traces:string[]=[];
 t.mock.method(console,'info',(message:string)=>traces.push(message));
 t.mock.method(console,'warn',(message:string)=>traces.push(message));
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 let nonce='',challenge='',verified=true,subject='member-subject',profileEmail='member@example.com',rejectToken=false;
 const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url');
 t.mock.method(globalThis,'fetch',async(input:URL|Request|string,init?:RequestInit)=>{
  switch(String(input)){
   case issuer+'/.well-known/openid-configuration':
    return Response.json({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',
     jwks_uri:issuer+'/jwks',userinfo_endpoint:issuer+'/userinfo',id_token_signing_alg_values_supported:['RS256'],
     code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none']});
   case issuer+'/token': {
    if(rejectToken)return Response.json({error:'invalid_grant',error_description:'private-provider-description'},{status:400});
    const body=new URLSearchParams(String(init?.body));
    assert.equal(createHash('sha256').update(body.get('code_verifier')!).digest('base64url'),challenge);
    assert.equal(body.get('redirect_uri'),origin+callback);
    const now=Math.floor(Date.now()/1000);
    const jwt=encode({alg:'RS256',kid:'test'})+'.'+encode({iss:issuer,sub:subject,aud:clientId,nonce,iat:now,exp:now+300});
    return Response.json({access_token:'test-access-token',token_type:'Bearer',
     id_token:jwt+'.'+sign('RSA-SHA256',Buffer.from(jwt),privateKey).toString('base64url')});
   }
   case issuer+'/jwks':
    return Response.json({keys:[{...publicKey.export({format:'jwk'}),kid:'test',alg:'RS256',use:'sig'}]});
   case issuer+'/userinfo':
    return Response.json({sub:subject,email:profileEmail,email_verified:verified,name:'SSO Member'});
   default: throw new Error('Unexpected OIDC request');
  }
 });
 async function begin(path=start){
  const response=await f.call('GET',path);
  const url=new URL(String(response.headers.location));
  assert.equal(url.origin+url.pathname,issuer+'/authorize');
  nonce=url.searchParams.get('nonce')!;
  challenge=url.searchParams.get('code_challenge')!;
  const state=url.searchParams.get('state');
  return {url:callback+'?code=test&state='+state,session:{cookie:response.cookie,csrf:''}};
 }
 const org=await f.create(member,'organization'),orgSettings='/api/organizations/'+org+'/sso',orgLogin=start+'?organization='+org;
 const originalTrust=process.env.OMNIDOCS_ORG_SSO_TRUST;
 t.after(()=>{if(originalTrust===undefined)delete process.env.OMNIDOCS_ORG_SSO_TRUST;else process.env.OMNIDOCS_ORG_SSO_TRUST=originalTrust;});
 process.env.OMNIDOCS_ORG_SSO_TRUST=JSON.stringify([{organization:org,issuer,clientId,domain:'example.com'}]);
 assert.equal((await f.call('POST',orgSettings,{issuer,clientId:'untrusted'},member)).status,403);
 assert.equal((await f.call('POST',orgSettings,{issuer,clientId,allowedNetworks:'127.0.0.1'},member)).status,200);
 assert.equal((await request(f.app,'GET',orgLogin,undefined,undefined,origin,'203.0.113.1')).headers.location,'/#/login/zitadel-error');
 const discover=(domain:string,ip='127.0.0.1')=>request(f.app,'POST','/api/auth/discover',{domain},undefined,origin,ip);
 const options=(await f.call('GET','/api/auth/registration')).data;
 assert.equal(options.emailFirst,true);
 assert.equal(options.zitadelAutoRedirect,undefined);
 assert.deepEqual((await discover('EXAMPLE.com')).data,{sso:true});
 assert.deepEqual((await discover('other.example.com')).data,{sso:false});
 assert.deepEqual((await discover('example.com','203.0.113.1')).data,{sso:false});
 assert.equal((await discover('member@example.com')).status,422);
 const denied=await begin(orgLogin);
 profileEmail='outside@example.com';
 assert.equal((await f.call('GET',denied.url,undefined,denied.session)).headers.location,'/#/login/zitadel-error');
 profileEmail='member@example.com';
 const allowed=await begin('/api/auth/zitadel/start?domain=example.com');
 const tenantResult=await f.call('GET',allowed.url,undefined,allowed.session);
 assert.equal(tenantResult.headers.location,'/');
 const tenantCookie=(tenantResult.headers['set-cookie'] as string[]).find(c=>c.startsWith('omnidocs_session='))!.split(';')[0];
 const tenantSession={cookie:tenantCookie,csrf:''};
 tenantSession.csrf=(await f.call('GET','/api/auth/me',undefined,tenantSession)).data.csrf;
 const activity=(await f.call('GET','/api/organizations/'+org+'/activity',undefined,member)).data;
 assert.equal(activity.totals.success,1);
 assert.equal(activity.totals.failed,2);
 assert.ok(!JSON.stringify(activity).includes('outside@example.com'));
 const otherOwner=await f.user('other-owner@example.com');
 const otherOrg=await f.create(otherOwner,'organization'),otherSettings='/api/organizations/'+otherOrg+'/sso';
 process.env.OMNIDOCS_ORG_SSO_TRUST=JSON.stringify([org,otherOrg].map(organization=>({organization,issuer,clientId,domain:'example.com'})));
 assert.equal((await f.call('POST',otherSettings,{issuer,clientId},otherOwner)).status,200);
 // SSO authenticates one account. Memberships and owner rights remain independent per organization.
 const otherProject=await f.create(otherOwner,'project',otherOrg);
 const otherSpace=await f.create(otherOwner,'space',otherProject);
 const fromSSO=(path:string)=>f.call('GET',path,undefined,tenantSession);
 const roles=async()=>new Map((await fromSSO('/api/tree')).data.resources.map((r:{id:string;role:string})=>[r.id,r.role]));
 assert.equal((await roles()).get(org),'owner');
 assert.equal((await roles()).has(otherOrg),false);
 assert.equal((await fromSSO(otherSettings)).status,404);
 assert.equal((await fromSSO(orgSettings)).status,200);
 const invite=await f.call('POST','/api/resources/'+otherOrg+'/invitations',{email:'member@example.com',role:'viewer'},otherOwner);
 assert.equal((await f.call('POST','/api/invitations/'+invite.data.id+'/accept',{},tenantSession)).status,200);
 const permissions=await roles();
 assert.equal(permissions.get(org),'owner');
 assert.equal(permissions.get(otherOrg),'viewer');
 assert.equal(permissions.get(otherSpace),'viewer');
 assert.equal((await fromSSO('/api/spaces/'+otherSpace+'/workspace')).status,200);
 assert.equal((await fromSSO(otherSettings)).status,403);
 assert.equal((await fromSSO('/api/projects/'+otherProject+'/git')).status,403);
 assert.equal((await f.call('POST',otherSettings,{disconnect:true},tenantSession)).status,403);
 assert.equal((await f.call('GET',otherSettings,undefined,otherOwner)).data.configured,true);
 const accessList=await f.call('GET','/api/resources/'+otherOrg+'/access',undefined,otherOwner);
 const membership=accessList.data.members.find((m:{email:string})=>m.email==='member@example.com');
 assert.equal((await f.call('DELETE','/api/memberships/'+membership.id,undefined,otherOwner)).status,200);
 assert.equal((await fromSSO('/api/spaces/'+otherSpace+'/workspace')).status,404);
 assert.equal((await roles()).has(otherOrg),false);
 assert.equal((await fromSSO(orgSettings)).status,200);
 assert.deepEqual((await discover('example.com')).data,{sso:false});
 assert.deepEqual((await discover('example.com','203.0.113.1')).data,{sso:true});
 await f.call('POST',otherSettings,{disconnect:true},otherOwner);
 const interrupted=await begin(orgLogin);
 await f.call('POST',orgSettings,{disconnect:true},member);
 assert.deepEqual((await discover('example.com')).data,{sso:false});
 assert.equal((await f.call('GET',interrupted.url,undefined,interrupted.session)).headers.location,'/#/login/zitadel-error');
 traces.length=0; // Check correlation for the following platform sign-in independently.
 const policy={issuer,clientId,allowedNetworks:'127.0.0.1, 2001:db8::/48'};
 for(const value of ['invalid',', ,','192.0.2.0/33','::/0','127.0.0.1,invalid']){
  assert.equal((await f.call('POST',configuration,{...policy,allowedNetworks:value},admin)).status,422);
 }
 const beforeChange=await begin();
 assert.equal((await f.call('POST',configuration,policy,admin)).status,200);
 assert.equal((await f.call('GET',settings,undefined,admin)).data.allowedNetworks,'127.0.0.1 2001:db8::/48');
 assert.equal((await f.call('GET',beforeChange.url,undefined,beforeChange.session)).headers.location,'/#/login/zitadel-error');
 const registration='/api/auth/registration';
 assert.equal((await f.call('GET',registration)).data.zitadelAutoRedirect,true);
 assert.equal((await request(f.app,'GET',registration,undefined,undefined,origin,'2001:db8::1')).data.zitadelEnabled,true);
 const outside=(url:string,session?:Login)=>request(f.app,'GET',url,undefined,session,origin,'203.0.113.1','127.0.0.1');
 assert.equal((await outside(registration)).data.zitadelEnabled,false);
 assert.equal((await outside(start)).headers.location,'/#/login/zitadel-error');
 const attempt=await begin();
 assert.equal((await outside(attempt.url,attempt.session)).headers.location,'/#/login/zitadel-error');
 assert.equal((await f.call('GET',attempt.url)).headers.location,'/#/login/zitadel-error');
 const result=await f.call('GET',attempt.url,undefined,attempt.session);
 assert.equal(result.headers.location,'/');
 const sessionCookie=(result.headers['set-cookie'] as string[]).find(cookie=>cookie.startsWith('omnidocs_session='))!.split(';')[0];
 assert.equal((await f.call('GET','/api/auth/me',undefined,{cookie:sessionCookie,csrf:''})).data.user.email,'member@example.com');
 const linked={cookie:sessionCookie,csrf:(await f.call('GET','/api/auth/me',undefined,{cookie:sessionCookie,csrf:''})).data.csrf};
 assert.equal((await f.call('GET','/api/profile',undefined,linked)).data.canChangePassword,false);
 assert.equal((await f.call('GET','/api/profile',undefined,member)).data.canChangePassword,true);
 assert.equal((await f.call('POST','/api/auth/change-password',{currentPassword:password,newPassword:'Other-valid-password'},linked)).status,403);
 assert.equal((await f.call('GET',attempt.url,undefined,attempt.session)).headers.location,'/#/login/zitadel-error');
 verified=false;
 const unverified=await begin();
 assert.equal((await f.call('GET',unverified.url,undefined,unverified.session)).headers.location,'/#/login/zitadel-error');
 verified=true;
 subject='different-subject';
 const mismatched=await begin();
 assert.equal((await f.call('GET',mismatched.url,undefined,mismatched.session)).headers.location,'/#/login/zitadel-error');
 rejectToken=true;
 const rejected=await begin();
 assert.equal((await f.call('GET',rejected.url,undefined,rejected.session)).headers.location,'/#/login/zitadel-error');
 rejectToken=false;
 const events=traces.map(line=>JSON.parse(line));
 const success=events.find(event=>event.event==='sso.succeeded');
 assert.ok(success);
 assert.ok(events.some(event=>event.flowId===success.flowId&&event.stage==='redirect_to_provider'));
 assert.ok(events.some(event=>event.flowId===success.flowId&&event.reason==='flow_cookie_missing'));
 assert.ok(events.some(event=>event.stage==='validate_email'&&event.reason==='email_unverified'));
 assert.ok(events.some(event=>event.stage==='match_account_and_create_session'&&event.reason==='identity_mismatch'));
 assert.ok(events.some(event=>event.stage==='exchange_code_and_validate_id_token'&&event.providerError==='invalid_grant'&&event.upstreamStatus===400));
 for(const secret of [issuer,clientId,nonce,'test-access-token','private-provider-description','member@example.com',new URL(attempt.url,origin).searchParams.get('state')!]){
  assert.ok(traces.every(line=>!line.includes(secret)));
 }
 subject='new-member-subject';
 profileEmail='new-sso-member@example.com';
 verified=false;
 const unverifiedSignup=await begin();
 assert.equal((await f.call('GET',unverifiedSignup.url,undefined,unverifiedSignup.session)).headers.location,'/#/login/zitadel-error');
 assert.deepEqual(await f.db.transaction(sql=>sql.all('SELECT id FROM users WHERE email=?',[profileEmail]),'read'),[]);
 verified=true;
 const signup=await begin();
 const created=await f.call('GET',signup.url,undefined,signup.session);
 assert.equal(created.headers.location,'/');
 const createdCookie=(created.headers['set-cookie'] as string[]).find(cookie=>cookie.startsWith('omnidocs_session='))!.split(';')[0];
 const {user:newMember}= (await f.call('GET','/api/auth/me',undefined,{cookie:createdCookie,csrf:''})).data;
 assert.equal(newMember.email,profileEmail);
 assert.equal(newMember.name,'SSO Member');
 const federated={cookie:createdCookie,csrf:(await f.call('GET','/api/auth/me',undefined,{cookie:createdCookie,csrf:''})).data.csrf};
 const profile=(await f.call('GET','/api/profile',undefined,federated)).data;
 assert.equal(profile.hasPassword,false);
 assert.equal(profile.canChangePassword,false);
 assert.equal((await f.call('POST','/api/auth/change-password',{currentPassword:password,newPassword:'Other-valid-password'},federated)).status,403);
 assert.equal((await f.call('POST','/api/auth/forgot',{email:profileEmail})).status,200);
 assert.deepEqual(await f.db.transaction(sql=>sql.all('SELECT user_id FROM auth_tokens WHERE user_id=?',[newMember.id])),[]);
 assert.equal(newMember.verified,true);
 const repeat=await begin();
 assert.equal((await f.call('GET',repeat.url,undefined,repeat.session)).headers.location,'/');
 const rows=await f.db.transaction(sql=>sql.all('SELECT id,platform_role FROM users WHERE email=?',[profileEmail]),'read');
 assert.equal(rows.length,1);
 assert.equal(rows[0].id,newMember.id);
 assert.equal(rows[0].platform_role,'member');
 profileEmail='changed-sso-email@example.com';
 const changedEmail=await begin();
 assert.equal((await f.call('GET',changedEmail.url,undefined,changedEmail.session)).headers.location,'/#/login/zitadel-error');
 assert.deepEqual(await f.db.transaction(sql=>sql.all('SELECT id FROM users WHERE email=?',[profileEmail]),'read'),[]);
 const pending=await begin();
 assert.equal((await f.call('POST',settings,{enabled:false},admin)).status,200);
 assert.equal((await f.call('GET','/api/auth/registration')).data.zitadelEnabled,false);
 assert.equal((await f.call('GET',pending.url,undefined,pending.session)).headers.location,'/#/login/zitadel-error');
 assert.equal((await f.call('POST',settings,{enabled:true},admin)).status,200);
 assert.equal((await f.call('POST',configuration,{...policy,allowedNetworks:''},admin)).status,200);
 assert.equal((await outside(registration)).data.zitadelEnabled,true);
 assert.equal((await outside(registration)).data.zitadelAutoRedirect,undefined);
 const outdated=await begin();
 assert.equal((await f.call('POST',configuration,{issuer,clientId:'replacement-client'},admin)).status,200);
 assert.equal((await f.call('GET',outdated.url,undefined,outdated.session)).headers.location,'/#/login/zitadel-error');
 assert.deepEqual((await f.call('GET',settings,undefined,admin)).data,
  {issuer,clientId:'replacement-client',enabled:false,allowedNetworks:'',callbackUrl:origin+callback});
});

test('administrator controls registration and issues single-use manual activation links',async t=>{
 const credentials={username:'admin',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials);
 assert.equal((await f.call('GET','/api/auth/registration')).data.mode,'email');
 assert.equal((await f.call('POST','/admin/api/registration',{mode:'manual'})).status,401);
 const signed=await f.call('POST','/admin/api/login',credentials);
 const admin={cookie:signed.cookie,csrf:signed.data.csrf};
 assert.equal((await f.call('POST','/admin/api/registration',{mode:'manual'},{...admin,csrf:'invalid'})).status,403);
 assert.equal((await f.call('POST','/admin/api/registration',{mode:'manual'},admin)).status,200);
 const account={email:'pending@example.com',name:'Pending'};
 assert.equal((await f.call('POST','/api/auth/register',account)).status,202);
 await f.drainMail();assert.equal(f.mail.length,0);
 assert.equal((await f.call('POST','/api/auth/login',{email:account.email,password})).status,401);
 const pending=(await f.call('GET','/admin/api/users?status=pending',undefined,admin)).data.users[0];
 const approved=await f.call('POST',`/admin/api/users/${pending.id}`,{action:'approve'},admin);
 assert.equal(approved.status,200);
 await f.drainMail();
 assert.equal(f.mail.length,1);
 assert(f.mail[0].text.includes(approved.data.activationUrl));
 const token=new URL(approved.data.activationUrl).hash.split('/').at(-1);
 assert.equal((await f.call('POST','/api/auth/verify',{token,password})).status,200);
 assert.equal((await f.call('POST','/api/auth/verify',{token,password})).status,400);
 assert.equal((await f.call('POST','/api/auth/login',{email:account.email,password})).status,200);
 assert.equal((await f.call('POST','/admin/api/registration',{mode:'automatic'},admin)).status,200);
 const local={email:'local@example.com',name:'Local',password};
 assert.equal((await f.call('POST','/api/auth/register',local)).status,202);
 assert.equal((await f.call('POST','/api/auth/login',{email:local.email,password})).status,200);
 await f.drainMail();assert.equal(f.mail.length,2);
 assert.equal(f.mail[1].subject,'Welcome to OmniDocs');
 const hostedOrigin='https://docs.example.test';
 const hosted=await createServiceApp({root:f.root,origin:hostedOrigin,mail:async()=>{}});
 t.after(()=>hosted.close());
 assert.equal((await request(hosted.app,'GET','/api/auth/registration',undefined,undefined,hostedOrigin)).data.mode,'email');
 assert.equal((await request(hosted.app,'POST','/api/auth/login',{email:local.email,password},undefined,hostedOrigin)).status,401);
});

test('local service can start without email and offers administrator or automatic activation',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-local-no-mail-'));
 const credentials={username:'admin',password:'Separate-Admin-Password-123'};
 const service=await createServiceApp({root,origin,admin:credentials});
 t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
 const signed=await request(service.app,'POST','/admin/api/login',credentials);
 const admin={cookie:signed.cookie,csrf:signed.data.csrf};
 assert.deepEqual((await request(service.app,'GET','/admin/api/registration',undefined,admin)).data,
  {mode:'manual',automaticAvailable:true,emailAvailable:false});
 assert.equal((await request(service.app,'POST','/admin/api/registration',{mode:'email'},admin)).status,409);
 assert.equal((await request(service.app,'POST','/admin/api/registration',{mode:'automatic'},admin)).status,200);
 assert.equal((await request(service.app,'POST','/api/auth/register',{name:'Local',email:'local@example.com',password})).status,202);
 assert.equal((await request(service.app,'POST','/api/auth/login',{email:'local@example.com',password})).status,200);
 assert.deepEqual(await service.db.transaction(sql=>sql.all('SELECT id FROM mail_outbox')),[]);
});

test('registration keeps activation links in the mailbox, including on loopback',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-local-verification-'));
 const service=await createServiceApp({root,origin,devMail:true});
 t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
 const call=(method:string,url:string,body?:unknown,session?:Login)=>request(service.app,method,url,body,session);
 const registration=await call('POST','/api/auth/register',{email:'local@example.com',name:'Local'});
 assert.equal(registration.status,202);
 assert.equal(registration.data.verificationUrl,undefined);
 await service.drainMail();
 const {readdir,readFile}=await import('node:fs/promises');
 const mailbox=path.join(root,'development-mail');
 const message=JSON.parse(await readFile(path.join(mailbox,(await readdir(mailbox))[0]),'utf8'));
 const link=new URL(message.text.match(/https?:\/\/\S+\/verify\/\S+/)[0]);
 assert.equal(link.origin,origin);
 assert.equal((await call('GET','/api/auth/me')).data.user,null);
 const token=link.hash.split('/').at(-1);
 assert.equal((await call('POST','/api/auth/verify',{token,password})).status,200);
 const login=await call('POST','/api/auth/login',{email:'local@example.com',password});
 assert.equal(login.data.user.verified,true);
 const f=await fixture(t);
 const remote=await f.call('POST','/api/auth/register',{email:'delivery@example.com',name:'Delivery'});
 assert.equal(remote.data.verificationUrl,undefined);
 await f.call('POST','/api/auth/register',{email:'expired@example.com',name:'Expired'});
 await f.db.transaction(sql=>sql.run('UPDATE mail_outbox SET expires_at=0 WHERE recipient=?',['expired@example.com']));
 await f.drainMail();
 assert(f.mail.some(message=>message.to==='delivery@example.com'));
 assert(!f.mail.some(message=>message.to==='expired@example.com'));
 assert.deepEqual(await f.db.transaction(sql=>sql.all('SELECT id FROM mail_outbox')),[]);
});

test('delivery failure alerts carry only event metadata and are throttled',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-security-alert-'));
 const alerts:unknown[]=[],warnings:string[]=[];
 t.mock.method(console,'warn',(line:string)=>warnings.push(line));
 const service=await createServiceApp({root,origin,mail:async()=>{throw Object.assign(new Error('Private mail adapter diagnostics'),{httpStatus:429});},
  securityAlert:async event=>{alerts.push(event);}});
 t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
 for(const email of ['one@example.com','two@example.com']){
  assert.equal((await request(service.app,'POST','/api/auth/register',{email,name:'Test account'})).status,202);
 }
 await service.drainMail();
 const {deliveryHistory}=await import('../server/service/mail-delivery.ts');
 const records=await service.db.transaction(sql=>deliveryHistory(sql));
 assert.equal(records.length,2);
 assert(records.every(row=>row.state==='retry'&&row.attempts===1&&row.nextAttempt));
 assert.doesNotMatch(JSON.stringify(records),/adapter diagnostics|verify\//);
 assert.equal(alerts.length,1);
 assert.deepEqual(Object.keys(alerts[0] as object).sort(),['event','level','route','status','time']);
 assert.match(JSON.stringify(alerts),/mail\.delivery_failed/);
 const failures=warnings.map(line=>JSON.parse(line)).filter(e=>e.event==='mail.delivery_failed');
 assert.equal(failures.length,2);
 assert.equal(failures[0].channel,'webhook');
 assert.equal(failures[0].httpStatus,429);
 assert.equal(failures[0].attempt,1);
 assert.equal(failures[0].retrySeconds,30);
 assert.doesNotMatch(JSON.stringify(failures),/example\.com|adapter diagnostics|verify\//);
 assert.doesNotMatch(JSON.stringify(alerts),/example\.com|adapter diagnostics|verify\//);
});

test('space history records immutable snapshots and requires approval from an authorized peer',async t=>{
 const f=await fixture(t);
 const owner=await f.user('owner@example.com'), editor=await f.user('editor@example.com'), viewer=await f.user('viewer@example.com');
 const org=await f.create(owner,'organization'), project=await f.create(owner,'project',org), space=await f.create(owner,'space',project);
 const url=`/api/spaces/${space}`, history=`${url}/history`;
 for (const [email,role,account] of [['editor@example.com','editor',editor],['viewer@example.com','viewer',viewer]] as const) {
  const grant=await f.call('POST',`/api/resources/${space}/invitations`,{email,role},owner);
  assert.equal((await f.call('POST',`/api/invitations/${grant.data.id}/accept`,{},account)).status,200);
 }
 const settings={required:true,emails:['editor@example.com','viewer@example.com']};
 assert.equal((await f.call('POST',`${history}/settings`,settings,editor)).status,403);
 assert.equal((await f.call('POST',`${history}/settings`,settings,owner)).status,200);
 const initial=await f.call('GET',`${url}/workspace`,undefined,owner);
 assert.equal(initial.data.reviewRequired,true);
 const commands=[{op:'entity.update',id:'system.main',viewId:'SystemContext',kind:'system',name:'Reviewed system',description:'Approved architecture change',technology:''}];
 assert.equal((await f.call('POST',`${url}/edits`,{revision:initial.data.revision,commands},owner)).status,403);
 const submit=await f.call('POST',`${history}/proposals`,{revision:initial.data.revision,commands,title:'Update system'},owner);
 assert.equal(submit.status,201,JSON.stringify(submit.data));
 const proposal=`${history}/proposals/${submit.data.id}`, revision=submit.data.revision;
 assert.equal((await f.call('GET',proposal,undefined,viewer)).status,404);
 assert.deepEqual((await f.call('GET',history,undefined,viewer)).data.proposals,[]);
 assert.equal((await f.call('GET',`${url}/workspace`,undefined,viewer)).data.revision,initial.data.revision);
 assert.equal((await f.call('POST',proposal,{action:'approve',revision},owner)).status,403);
 assert.equal((await f.call('POST',proposal,{action:'approve',revision:initial.data.revision},editor)).status,409);
 const review=await f.call('GET',proposal,undefined,editor);
 assert.equal(review.data.canReview,true);
 const reviews=async(account:typeof owner)=>(await f.call('GET','/api/dashboard',undefined,account)).data.feeds.reviews;
 assert.equal((await reviews(editor)).items[0].href,'#/space/'+space+'/proposal/'+submit.data.id);
 assert.equal((await reviews(viewer)).total,0);
 assert.equal((await reviews(owner)).total,0);
 assert.deepEqual(review.data.before,initial.data.files);
 assert.equal((await f.call('POST',proposal,{action:'comment',revision,note:'Checked the architecture'},editor)).status,200);
 const approval=await f.call('POST',proposal,{action:'approve',revision},editor);
 assert.equal(approval.status,200,JSON.stringify(approval.data));
 await f.drainMail();
 assert.deepEqual(f.mail.filter(m=>m.subject==='OmniDocs review requested').map(m=>m.to),['editor@example.com']);
 assert(f.mail.some(m=>m.subject==='Your OmniDocs changes were published'&&m.to==='owner@example.com'));
 assert(f.mail.some(m=>m.to==='editor@example.com'&&m.text.includes('/#/invitations')));
 const snapshots=(await f.call('GET',history,undefined,viewer)).data.versions;
 assert.deepEqual(snapshots.map((entry:{version:number})=>entry.version),[2,1]);
 assert.equal(snapshots[0].parent_id,snapshots[1].id);
 const published=await f.call('GET',`${history}/versions/${snapshots[0].id}`,undefined,viewer);
 assert.deepEqual(published.data.before,initial.data.files);
 assert.deepEqual(published.data.after,review.data.after);
 assert.equal((await f.call('GET',`${url}/workspace`,undefined,viewer)).data.revision,revision);
 const events=(await f.call('GET',proposal,undefined,owner)).data.events;
 assert.deepEqual(events.map(({action,actor}:{action:string;actor:string})=>[action,actor]),
  [['submitted','owner'],['comment','editor'],['approved','editor'],['published','editor']]);
 assert.equal(events[1].note,'Checked the architecture');
 assert.equal((await f.call('POST',proposal,{action:'approve',revision},editor)).status,409);

 const declined=await f.call('POST',`${history}/proposals`,{
  revision,commands:[{...commands[0],name:'Draft revision'}],title:'Another change',
 },owner);
 const declinedUrl=`${history}/proposals/${declined.data.id}`;
 assert.equal((await f.call('POST',declinedUrl,{action:'request_changes',revision:declined.data.revision,note:'Clarify scope'},editor)).status,200);
 assert.equal((await f.call('GET',`${url}/workspace`,undefined,viewer)).data.revision,revision);
});

test('stale approval cannot overwrite another edit and a changed layout can be rebased',async t=>{
 const f=await fixture(t), owner=await f.user('owner@example.com'), editor=await f.user('editor@example.com');
 const org=await f.create(owner,'organization'), project=await f.create(owner,'project',org), space=await f.create(owner,'space',project);
 const url=`/api/spaces/${space}`, history=`${url}/history`;
 const invite=await f.call('POST',`/api/resources/${space}/invitations`,{email:'editor@example.com',role:'editor'},owner);
 await f.call('POST',`/api/invitations/${invite.data.id}/accept`,{},editor);
 const command={op:'entity.update',id:'system.main',viewId:'SystemContext',kind:'system',name:'Requested name',description:'Architecture details',technology:''};
 const initial=(await f.call('GET',`${url}/workspace`,undefined,owner)).data;
 const submit=(revision:string)=>f.call('POST',`${history}/proposals`,{revision,commands:[command],title:'New system name'},editor);
 const first=(await submit(initial.revision)).data;
 const changed=await f.call('POST',`${url}/edits`,{revision:initial.revision,commands:[{...command,name:'Different name'}]},owner);
 assert.equal(changed.status,200);
 const action=(id:string,revision:string,action:string,session:Login)=>f.call('POST',`${history}/proposals/${id}`,{action,revision},session);
 assert.equal((await action(first.id,first.revision,'approve',owner)).status,409);
 const conflict=await action(first.id,first.revision,'rebase',editor);
 assert.equal(conflict.status,409);
 assert.match(conflict.data.error,/Conflicting changes/);

 const second=(await submit(changed.data.revision)).data;
 const layout=await f.call('POST',`${url}/edits`,{revision:changed.data.revision,commands:[
  {op:'layout.save',viewId:'SystemContext',key:'SystemContext',layout:{positions:{'system.main':{x:230,y:180}},viewport:{x:0,y:0,zoom:1},size:{width:900,height:600}}},
 ]},owner);
 assert.equal(layout.status,200,JSON.stringify(layout.data));
 const rebased=await action(second.id,second.revision,'rebase',editor);
 assert.equal(rebased.status,200,JSON.stringify(rebased.data));
 const approve=await action(rebased.data.id,rebased.data.revision,'approve',owner);
 assert.equal(approve.status,200,JSON.stringify(approve.data));
 const all=(await f.call('GET',history,undefined,editor)).data;
 assert.equal(all.proposals.find((entry:{id:string})=>entry.id===rebased.data.id).parent_id,second.id);
 assert.equal(all.proposals.find((entry:{id:string})=>entry.id===second.id).state,'superseded');
 assert.equal(all.versions[1].presentation,1);
 const current=await f.call('GET',`${url}/workspace`,undefined,editor);
 assert(current.data.files.some((file:{path:string;content:string})=>file.path==='studio/layout.md'&&file.content.includes('230')));
});

test('the Free plan limits owned resources across projects and concurrent requests',async t=>{
 const f=await fixture(t), owner=await f.user('owner@example.com'), collaborator=await f.user('collaborator@example.com');
 const create=(kind:string,parentId?:string)=>f.call('POST','/api/resources',{
  kind,parentId,name:`Extra ${kind}`,description:'Checks the Free plan limit',
 },owner);
 const org=await f.create(owner,'organization');
 const blockedOrg=await create('organization');
 assert.equal(blockedOrg.status,409);
 assert.match(blockedOrg.data.error,/1 organization/);
 const first=await f.create(owner,'project',org), second=await f.create(owner,'project',org);
 const blockedProject=await create('project',org);
 assert.equal(blockedProject.status,409);
 assert.match(blockedProject.data.error,/2 projects/);
 await f.create(owner,'space',first);
 await f.create(owner,'space',second);
 const lastSlot=await Promise.all([create('space',first),create('space',second)]);
 assert.deepEqual(lastSlot.map(response=>response.status).sort(),[201,409]);
 assert.match(lastSlot.find(response=>response.status===409)!.data.error,/3 workspaces/);
 const resources=(await f.call('GET','/api/tree',undefined,owner)).data.resources;
 assert.equal(resources.filter((resource:{kind:string})=>resource.kind==='space').length,3);

 const invite=await f.call('POST',`/api/resources/${org}/invitations`,{
  email:'collaborator@example.com',role:'editor',
 },owner);
 assert.equal((await f.call('POST',`/api/invitations/${invite.data.id}/accept`,{},collaborator)).status,200);
 assert.equal((await f.call('GET','/api/tree',undefined,collaborator)).data.resources.length,6);
 const ownOrg=await f.create(collaborator,'organization'), ownProject=await f.create(collaborator,'project',ownOrg);
 await f.create(collaborator,'space',ownProject);
});

test('administrator sign-in and user directory are isolated from ordinary accounts',async t=>{
 const admin={username:'site-operator',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,admin);
 const user=await f.user('member@example.com');
 assert.equal((await f.call('POST','/api/auth/register',{
  email:'pending@example.com',name:'Pending member',password,
 })).status,202);
 assert.equal((await f.call('POST','/api/auth/register',{
  email:'elevated@example.com',name:'Elevated',password,role:'admin',
 })).status,422);
 assert.equal((await f.call('POST','/api/auth/login',admin)).status,422);
 assert.equal((await f.call('GET','/admin/api/users',undefined,user)).status,401);
 assert.equal((await f.call('GET','/admin/api/me',undefined,user)).data.username,null);
 assert.equal((await f.call('POST','/admin/api/login',{
  username:'member@example.com',password,
 },user)).status,401);
 assert.equal((await request(f.app,'POST','/admin/api/login',admin,undefined,'https://invalid.example')).status,403);

 const login=await f.call('POST','/admin/api/login',admin);
 assert.equal(login.status,200);
 assert.match(login.setCookie,/HttpOnly; SameSite=Strict; Path=\/admin\//);
 assert.equal(login.headers['cache-control'],'no-store');
 const administrator={cookie:login.cookie,csrf:login.data.csrf};
 assert.equal((await f.call('GET','/admin/api/me',undefined,administrator)).data.username,admin.username);
 assert.equal((await f.call('GET','/api/auth/me',undefined,administrator)).data.user,null);
 assert.equal((await f.call('GET','/api/tree',undefined,administrator)).status,401);

 const tampered={...administrator,cookie:administrator.cookie.slice(0,-1)+'x'};
 assert.equal((await f.call('GET','/admin/api/users',undefined,tampered)).status,401);
 const directory=await f.call('GET','/admin/api/users',undefined,administrator);
 assert.equal(directory.status,200);
 assert.equal(directory.data.total,3);
 const siteAdmin=directory.data.users.find((row:{platform_role:string})=>row.platform_role==='admin');
 assert.equal(siteAdmin.login_name,admin.username);
 const listed=new Map(directory.data.users.filter((row:{platform_role:string})=>row.platform_role==='member').map((row:{email:string;verified:boolean})=>[row.email,row.verified]));
 assert.deepEqual(listed,new Map([['pending@example.com',false],['member@example.com',true]]));
 assert.deepEqual(Object.keys(directory.data.users[0]).sort(),['created_at','email','id','login_name','name','owned','plan_id','plan_name','platform_role','suspended','verified']);
 const search=await f.call('GET','/admin/api/users?q=MEMBER%40',undefined,administrator);
 assert.equal(search.data.total,1);
 assert.equal(search.data.users[0].email,'member@example.com');
 assert.equal((await f.call('GET','/admin/api/users?q=%25',undefined,administrator)).data.total,0);
 assert.equal((await f.call('POST','/admin/api/logout',{}, {...administrator,csrf:'incorrect'})).status,403);
 assert.equal((await f.call('POST','/admin/api/logout',{},administrator)).status,200);
 assert.equal((await f.call('GET','/admin/api/users',undefined,administrator)).status,401);
 assert.equal((await f.call('GET','/api/tree',undefined,user)).status,200);
});

test('admin access is disabled until an administrator is configured',async t=>{
 const f=await fixture(t);
 assert.deepEqual((await f.call('GET','/admin/api/me')).data,{enabled:false,username:null});
 assert.equal((await f.call('POST','/admin/api/login',{username:'admin',password})).status,403);
 assert.equal((await f.call('GET','/admin/api/users')).status,401);
});

test('personal setup provides working administrator and member credentials exactly once',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-personal-'));
 let service:Awaited<ReturnType<typeof createServiceApp>>|undefined;
 t.after(async()=>{await service?.close();await rm(root,{recursive:true,force:true});});
 const created=await initializePersonalAccounts(root);
 assert.equal(created.length,2);
 const admin=created.find(account=>account.role==='admin')!,member=created.find(account=>account.role==='member')!;
 assert.notEqual(admin.password,member.password);
 assert.deepEqual(await initializePersonalAccounts(root),[]);
 const application=await createServiceApp({root,origin});
 service=application;
 const call=(method:string,url:string,body?:unknown,session?:Login)=>request(application.app,method,url,body,session);
 const manager=await call('POST','/admin/api/login',{username:admin.login,password:admin.password});
 const user=await call('POST','/api/auth/login',{email:member.login,password:member.password});
 assert.equal(manager.status,200);
 assert.equal(user.status,200);
 assert.equal(user.data.user.verified,true);
 assert.equal((await call('GET','/admin/api/overview',undefined,{cookie:user.cookie,csrf:user.data.csrf})).status,401);
 const hashes=await application.db.transaction(sql=>sql.all<{password:string}>('SELECT password FROM users'));
 assert.equal(hashes.length,2);
 assert(hashes.every(({password})=>/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(password)));
});

test('the administrator is a database user and password reset survives restarts without environment credentials',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-admin-database-'));
 const original={username:'site-operator',password:'Original-Test-Password-1234'};
 const options={root,origin,mail:async()=>{}};
 let service=await createServiceApp({...options,admin:original});
 t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
 const getAccount=()=>service.db.transaction(sql=>sql.all<{id:string;email:string;login_name:string;password:string}>("SELECT id,email,login_name,password FROM users WHERE platform_role='admin'"));
 const [account]=await getAccount();
 assert.equal(account.login_name,original.username);
 assert.match(account.password,/^[a-f0-9]{32}:[a-f0-9]{128}$/);
 assert.notEqual(account.password,original.password);
 const login=(passwordValue:string)=>request(service.app,'POST','/admin/api/login',{username:original.username,password:passwordValue});
 const oldLogin=await login(original.password);
 assert.equal(oldLogin.status,200);
 const [session]=await service.db.transaction(sql=>sql.all<{user_id:string}>('SELECT user_id FROM admin_sessions'));
 assert.equal(session.user_id,account.id);
 const {resetAdminPassword}=await import('../server/service/admin.ts');
 const replacement='Replacement-Test-Password-1234';
 await resetAdminPassword(service.db,'unused',replacement);
 const previous={cookie:oldLogin.cookie,csrf:oldLogin.data.csrf};
 assert.equal((await request(service.app,'GET','/admin/api/overview',undefined,previous)).status,401);
 await service.close();
 service=await createServiceApp({...options,admin:original});
 assert.equal((await login(original.password)).status,401,'old bootstrap settings must never overwrite a database password');
 await service.close();
 service=await createServiceApp(options);
 assert.equal((await getAccount())[0].id,account.id);
 assert.equal((await login(replacement)).status,200);
 assert.equal((await request(service.app,'POST','/api/auth/login',{email:account.email,password:replacement})).status,401);
});

test('migration keeps the effective legacy authenticator and ignores later bootstrap changes',async t=>{
 const f=await fixture(t);
 const {bootstrapAdmin}=await import('../server/service/admin.ts');
 const {digest}=await import('../server/service/security.ts');
 const previous='A'.repeat(32),active='B'.repeat(32);
 await f.db.transaction(sql=>sql.run('INSERT INTO admin_mfa(id,environment_id,secret) VALUES(1,?,?)',[digest(previous),previous]));
 const credentials={username:'admin',password:'Migration-Test-Password-1234',totpSecret:active};
 await bootstrapAdmin(f.db,credentials);
 await bootstrapAdmin(f.db,{...credentials,totpSecret:'C'.repeat(32)});
 const [stored]=await f.db.transaction(sql=>sql.all<{secret:string}>('SELECT secret FROM admin_mfa WHERE id=1'));
 assert.notEqual(stored.secret,active);
 assert.equal(await f.db.transaction(async sql=>sql.vault!.open('admin_mfa:1',stored.secret)),active);
});

test('HTTPS administrator access requires an approved network and a single-use authenticator code',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-admin-https-'));
 const secureOrigin='https://docs.example.com';
 const admin={username:'site-operator',password:'Separate-Admin-Password-123'};
 const totpSecret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
 const service=await createServiceApp({root,origin:secureOrigin,admin:{...admin,totpSecret},mail:async()=>{},trustProxyHops:1});
 t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
 const requestAdmin=(body:unknown,address='127.0.0.1',forwardedFor?:string)=>request(service.app,'POST','/admin/api/login',body,undefined,secureOrigin,address,forwardedFor);
 assert.equal((await request(service.app,'GET','/admin/api/me',undefined,undefined,secureOrigin,'192.0.2.5')).status,404);
 assert.equal((await requestAdmin(admin,'10.0.0.8','192.0.2.5')).status,404);
 assert.equal((await requestAdmin(admin)).status,401);
 const counter=Buffer.alloc(8);
 counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30_000)));
 const mac=createHmac('sha1','12345678901234567890').update(counter).digest();
 const code=String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1_000_000).padStart(6,'0');
 const login=await requestAdmin({...admin,code});
 assert.equal(login.status,200);
 assert.match(login.setCookie,/^__Secure-omnidocs_admin=/);
 assert.match(login.setCookie,/Path=\/admin\/; Max-Age=28800; Secure$/);
 assert.equal((await requestAdmin({...admin,code})).status,401);
});

test('six-digit sign-in fields preserve grouped and localized codes',()=>{
 for(const value of ['012345',' 012 345 ','۰۱۲ ۳۴۵','٠١٢-٣٤٥','\u200e012\u200f345'])assert.equal(normalizeSixDigitCode(value),'012345');
 assert.equal(normalizeSixDigitCode('ABCD2345EFGH'),'');
});

function enrollmentCode(key:string,offset=0){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
 const bits=[...key].map(letter=>alphabet.indexOf(letter).toString(2).padStart(5,'0')).join('');
 const decoded=Buffer.from(bits.match(/.{8}/g)!.map(byte=>parseInt(byte,2)));
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30_000)+offset));
 const mac=createHmac('sha1',decoded).update(counter).digest();
 return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1_000_000).padStart(6,'0');
}

test('HTTPS administrator can enroll and rotate from the panel with limited bootstrap access',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-admin-enroll-'));
 const secureOrigin='https://docs.example.com',credentials={username:'admin',password:'Separate-Admin-Password-123'};
 const service=await createServiceApp({root,origin:secureOrigin,admin:credentials,mail:async()=>{}});
 t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
 const call=(method:string,url:string,body?:unknown,session?:Login)=>request(service.app,method,'/admin/api/'+url,body,session,secureOrigin);
 assert.equal((await call('POST','mfa/start',{})).status,401);
 const signed=await call('POST','login',credentials);
 assert.equal(signed.status,200);assert.equal(signed.data.enrollmentRequired,true);
 assert.match(signed.setCookie,/Max-Age=600; Secure$/);
 const bootstrap={cookie:signed.cookie,csrf:signed.data.csrf};
 assert.equal((await call('GET','me',undefined,bootstrap)).data.enrollmentRequired,true);
 assert.equal((await call('GET','overview',undefined,bootstrap)).status,403);
 assert.equal((await call('POST','mfa/start',{},{...bootstrap,csrf:'invalid'})).status,403);
 const started=await call('POST','mfa/start',{},bootstrap);
 assert.equal(started.status,200);assert.match(started.data.key,/^[A-Z2-7]{32}$/);
 const firstCode=enrollmentCode(started.data.key);
 assert.equal((await call('POST','mfa/confirm',{code:'abc'},bootstrap)).status,422);
 const confirmed=await call('POST','mfa/confirm',{code:firstCode},bootstrap);
 assert.equal(confirmed.status,200);assert.equal(confirmed.data.mfaRequired,true);
 assert.equal((await call('GET','overview',undefined,bootstrap)).status,401);
 const signedIn={cookie:confirmed.cookie,csrf:confirmed.data.csrf};
 assert.equal((await call('GET','me',undefined,signedIn)).data.mfaRequired,true);
 assert.equal((await call('GET','overview',undefined,signedIn)).status,200);
 assert.equal((await call('POST','login',credentials)).status,401);
 assert.equal((await call('POST','mfa/start',{code:firstCode},signedIn)).status,401);
 const replacement=await call('POST','mfa/start',{code:enrollmentCode(started.data.key,1)},signedIn);
 assert.equal(replacement.status,200);
 assert.notEqual(replacement.data.key,started.data.key);
 assert.equal((await call('GET','overview',undefined,signedIn)).status,200);
 const rotated=await call('POST','mfa/confirm',{code:enrollmentCode(replacement.data.key)},signedIn);
 assert.equal(rotated.status,200);
 assert.equal((await call('GET','overview',undefined,signedIn)).status,401);
 assert.equal((await call('GET','overview',undefined,{cookie:rotated.cookie,csrf:rotated.data.csrf})).status,200);
});

test('workspace imports preserve Markdown and layout in a new, independently editable space',async t=>{
 const f=await fixture(t), owner=await f.user('importer@example.com'), member=await f.user('member@example.com');
 const organization=await f.create(owner,'organization'), project=await f.create(owner,'project',organization);
 const source=await f.create(owner,'space',project);
 const sourceUrl=`/api/spaces/${source}`;
 const initial=(await f.call('GET',`${sourceUrl}/workspace`,undefined,owner)).data;
 const arranged=await f.call('POST',`${sourceUrl}/edits`,{revision:initial.revision,commands:[
  {op:'layout.save',viewId:'SystemContext',key:'SystemContext',layout:{
   positions:{'system.main':{x:230,y:180}},viewport:{x:0,y:0,zoom:1},size:{width:900,height:600},
  }},
 ]},owner);
 assert.equal(arranged.status,200);
 const exported=(await f.call('GET',`${sourceUrl}/workspace`,undefined,owner)).data;
 const bundle={format:'omnidocs-workspace',version:1,name:'Imported architecture',description:exported.description,files:exported.files};

 const invitation=await f.call('POST',`/api/resources/${project}/invitations`,{email:'member@example.com',role:'editor'},owner);
 assert.equal((await f.call('POST',`/api/invitations/${invitation.data.id}/accept`,{},member)).status,200);
 const importWorkspace=(session:Login,input=bundle,parentId=project)=>f.call('POST','/api/spaces/import',{parentId,bundle:input},session);
 assert.equal((await importWorkspace(member)).status,403);
 assert.equal((await importWorkspace(owner,bundle,organization)).status,422);
 assert.equal((await importWorkspace(owner,{...bundle,files:[{path:'../invalid.md',content:'# Invalid'}]})).status,422);
 assert.equal((await importWorkspace(owner,{...bundle,files:[{path:'notes.md',content:'# Invalid model'}]})).status,422);
 assert.equal((await importWorkspace(owner,{...bundle,files:[...bundle.files,{...bundle.files[0],path:bundle.files[0].path.toUpperCase()}]})).status,422);

 const imported=await importWorkspace(owner);
 assert.equal(imported.status,201,JSON.stringify(imported.data));
 assert.notEqual(imported.data.id,source);
 const url=`/api/spaces/${imported.data.id}`;
 const copied=(await f.call('GET',`${url}/workspace`,undefined,owner)).data;
 assert.equal(copied.name,bundle.name);
 assert.equal(copied.revision,exported.revision);
 assert.deepEqual(copied.files,bundle.files);
 assert(copied.files.some((file:{path:string})=>file.path==='studio/layout.md'));
 const history=(await f.call('GET',`${url}/history`,undefined,owner)).data;
 assert.deepEqual(history.versions.map((version:{version:number;title:string})=>[version.version,version.title]),[[1,'Imported workspace']]);
 const edited=await f.call('POST',`${url}/edits`,{revision:copied.revision,commands:[
  {op:'entity.update',id:'system.main',viewId:'SystemContext',kind:'system',name:'Imported system',description:'Edited copy',technology:''},
 ]},owner);
 assert.equal(edited.status,200);
 assert.equal((await f.call('GET',`${sourceUrl}/workspace`,undefined,owner)).data.revision,exported.revision);

 assert.equal((await importWorkspace(owner)).status,201);
 assert.equal((await importWorkspace(owner)).status,409);
});

test('administrator overview shows ownership and recorded activity, and account suspension revokes access',async t=>{
 const credentials={username:'site-operator',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials);
 const owner=await f.user('dash-owner@example.com');
 const org=await f.create(owner,'organization'), project=await f.create(owner,'project',org), space=await f.create(owner,'space',project);
 const account=(await f.call('GET','/api/auth/me',undefined,owner)).data.user;
 assert.equal((await f.call('GET','/admin/api/overview',undefined,owner)).status,401);

 const login=await f.call('POST','/admin/api/login',credentials);
 const administrator={cookie:login.cookie,csrf:login.data.csrf};
 const admin=(url:string,body?:unknown,session:Login=administrator)=>f.call(body?'POST':'GET',`/admin/api/${url}`,body,session);
 const summary=await admin('overview');
 assert.equal(summary.status,200,JSON.stringify(summary.data));
 assert.deepEqual(summary.data.users,{total:2,verified:2,pending:0,suspended:0});
 assert.deepEqual(summary.data.resources,{organization:1,project:1,space:1});
 assert(summary.data.activity.some((entry:{action:string})=>entry.action==='resource.create'));

 const userUrl=`users/${account.id}`;
 const detail=await admin(userUrl);
 assert.deepEqual(detail.data.user.owned,{organization:1,project:1,space:1});
 assert.deepEqual(detail.data.resources.map((item:{id:string})=>item.id).sort(),[org,project,space].sort());
 assert.equal(detail.data.sessions,1);
 assert.equal((await admin(userUrl,{action:'rename',name:'Changed account'},owner)).status,401);
 assert.equal((await admin(userUrl,{action:'suspend'},{...administrator,csrf:'invalid'})).status,403);
 assert.equal((await admin(userUrl,{action:'rename',name:'Changed account'})).status,200);
 assert.equal((await f.call('GET','/api/auth/me',undefined,owner)).data.user.name,'Changed account');

 assert.equal((await admin(userUrl,{action:'revoke_sessions'})).status,200);
 assert.equal((await f.call('GET','/api/tree',undefined,owner)).status,401);
 const signedIn=await f.call('POST','/api/auth/login',{email:account.email,password});
 assert.equal(signedIn.status,200);
 const renewed={cookie:signedIn.cookie,csrf:signedIn.data.csrf};
 assert.equal((await admin(userUrl,{action:'suspend'})).status,200);
 assert.equal((await f.call('GET','/api/tree',undefined,renewed)).status,401);
 assert.equal((await f.call('POST','/api/auth/login',{email:account.email,password})).status,401);
 assert.equal((await admin('users?status=suspended')).data.users[0].id,account.id);
 const suspended=await admin(userUrl);
 assert.equal(suspended.data.sessions,0);
 assert(suspended.data.activity.some((entry:{action:string;management:boolean})=>entry.management&&entry.action==='admin.user.suspend'));
 const management=await admin('activity?source=admin');
 assert.equal(management.status,200);
 assert.equal(management.data.total,3);
 assert(management.data.items.every((entry:{management:boolean})=>entry.management));
 const userEvents=await admin('activity?source=users');
 assert(userEvents.data.items.length>0);
 assert(userEvents.data.items.every((entry:{management:boolean})=>!entry.management));
 assert.equal((await admin(userUrl,{action:'restore'})).status,200);
 const restored=await f.call('POST','/api/auth/login',{email:account.email,password});
 assert.equal(restored.status,200);
 assert.equal((await f.call('GET','/api/tree',undefined,{cookie:restored.cookie,csrf:restored.data.csrf})).data.resources.length,3);
});

test('administrator resource archive covers nested access and is reversible without changing documents',async t=>{
 const credentials={username:'site-operator',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials);
 const owner=await f.user('owner@example.com'), invitee=await f.user('guest@example.com');
 const org=await f.create(owner,'organization'), project=await f.create(owner,'project',org), space=await f.create(owner,'space',project);
 const workspaceUrl=`/api/spaces/${space}/workspace`;
 const source=(await f.call('GET',workspaceUrl,undefined,owner)).data;
 const share=await f.call('POST',`/api/spaces/${space}/shares`,{mode:'public'},owner);
 const sharedUrl=`/api/share/${share.data.url.split('/').at(-1)}/workspace`;
 const invited=await f.call('POST',`/api/resources/${space}/invitations`,{email:'guest@example.com',role:'viewer'},owner);
 const inviteUrl=`/api/invitations/${invited.data.id}/accept`;
 const login=await f.call('POST','/admin/api/login',credentials);
 const administrator={cookie:login.cookie,csrf:login.data.csrf};
 const admin=(url:string,body?:unknown)=>f.call(body?'POST':'GET',`/admin/api/${url}`,body,administrator);

 assert.equal((await admin(`resources/${space}`,{action:'edit',name:'Renamed space',description:'Updated workspace metadata'})).status,200);
 assert.equal((await f.call('GET',workspaceUrl,undefined,owner)).data.name,'Renamed space');
 assert.equal((await admin('resources?kind=space&q=renamed')).data.items[0].owner_email,'owner@example.com');
 assert.equal((await admin(`resources/${project}`,{action:'archive'})).status,200);
 assert.equal((await f.call('GET',workspaceUrl,undefined,owner)).status,404);
 assert.equal((await f.call('GET',sharedUrl)).status,404);
 assert.equal((await f.call('POST',inviteUrl,{},invitee)).status,404);
 assert.equal((await f.call('GET','/api/invitations',undefined,invitee)).data.invitations.length,0);
 assert.deepEqual((await f.call('GET','/api/tree',undefined,owner)).data.resources.map((item:{id:string})=>item.id),[org]);
 const archived=await admin('resources?kind=space&status=archived');
 assert.equal(archived.data.items[0].blocked,true);
 assert.equal((await admin('overview')).data.archived,1);

 assert.equal((await admin(`resources/${project}`,{action:'restore'})).status,200);
 const recovered=await f.call('GET',workspaceUrl,undefined,owner);
 assert.equal(recovered.status,200);
 assert.equal(recovered.data.revision,source.revision);
 assert.equal((await f.call('GET',sharedUrl)).status,200);
 assert.equal((await f.call('POST',inviteUrl,{},invitee)).status,200);
 assert.equal((await f.call('GET',workspaceUrl,undefined,invitee)).data.permission,'viewer');
 const inviteeId=(await f.call('GET','/api/auth/me',undefined,invitee)).data.user.id;
 const guest=await admin(`users/${inviteeId}`);
 assert.equal(guest.data.memberships.length,1);
 const [grant]=guest.data.memberships;
 assert.equal(grant.scope_id,space);
 assert.equal(grant.role,'viewer');
 const membershipUrl=`users/${inviteeId}/memberships/${grant.id}`;
 assert.equal((await admin(membershipUrl,{action:'change_role',role:'editor'})).status,200);
 assert.equal((await f.call('GET',workspaceUrl,undefined,invitee)).data.permission,'editor');
 assert.equal((await admin(membershipUrl,{action:'revoke'})).status,200);
 assert.equal((await f.call('GET',workspaceUrl,undefined,invitee)).status,404);
});

test('LAN HTTP requires explicit opt-in, a private IP, matching origin and approved admin network',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-lan-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const lanOrigin='http://192.168.10.5:8417';
 const options={root,origin:lanOrigin,lanHttp:true,adminNetworks:'192.168.10.8'};
 for(const change of [{lanHttp:false},{origin:'http://203.0.113.1:8417'},{trustProxyHops:1}]){
  await assert.rejects(createServiceApp({...options,...change}),/must use HTTPS/);
 }
 const service=await createServiceApp(options);
 try{
  const {app}=service;
  assert.equal((await request(app,'GET','/admin/api/me',undefined,undefined,lanOrigin,'192.168.10.9','192.168.10.8')).status,404);
  assert.equal((await request(app,'GET','/admin/api/me',undefined,undefined,lanOrigin,'192.168.10.8')).status,200);
  assert.equal((await request(app,'POST','/api/auth/login',{},undefined,origin)).status,403);
  assert.equal((await request(app,'POST','/api/auth/login',{},undefined,lanOrigin)).status,422);
 }finally{await service.close();}
});

test('WAF accepts only its configured peer and the public HTTPS origin',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-waf-'));
 const origin='https://docs.example.com',waf='192.0.2.10',client='198.51.100.8';
 const service=await createServiceApp({root,origin,trustProxyHops:1,wafNetworks:waf,adminNetworks:client,mail:async()=>{}});
 t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
 const {app}=service;
 await service.db.transaction(async sql=>{
  await sql.run("INSERT INTO service_settings(key,value) VALUES ('zitadel_issuer','https://id.example.test'),('zitadel_client_id','test'),('zitadel_generation','active'),('zitadel_networks','198.51.100.0/24 192.0.2.10')");
 },'global');
 const signIn=(ip?:string)=>request(app,'GET','/api/auth/registration',undefined,undefined,origin,waf,ip);
 assert.equal((await signIn(client)).data.zitadelAutoRedirect,true);
 assert.equal((await signIn()).data.zitadelEnabled,false);
 assert.equal((await signIn(client+', 203.0.113.2')).data.zitadelEnabled,false);
 assert.equal((await request(app,'GET','/api/health')).status,200);
 assert.equal((await request(app,'GET','/admin/api/me',undefined,undefined,origin,client,client)).status,403);
 assert.equal((await request(app,'GET','/admin/api/me',undefined,undefined,origin,waf,client)).status,200);
 assert.equal((await request(app,'GET','/admin/api/me',undefined,undefined,origin,waf,'198.51.100.9')).status,404);
 for(const [url,status] of [[origin,422],['http://192.0.2.20:8417',403]] as const){
  assert.equal((await request(app,'POST','/api/auth/login',{},undefined,url,waf,client)).status,status);
 }
});

test('admin plans change creation limits without removing resources or edit access',async t=>{
 const credentials={username:'site-operator',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials),owner=await f.user('plans@example.com');
 const login=await f.call('POST','/admin/api/login',credentials);
 const admin={cookie:login.cookie,csrf:login.data.csrf};
 const plans='/admin/api/plans';
 const input={name:'Studio',organization:1,project:3,space:null};
 assert.equal((await f.call('POST',plans,input,owner)).status,401);
 const defaults=(await f.call('GET',plans,undefined,admin)).data;
 assert.deepEqual(defaults.map((p:{name:string})=>p.name),['Free','Basic','Pro','Enterprise','Custom']);
 assert.equal((await f.call('POST',plans,{...input,project:-1},admin)).status,422);
 const saved=await f.call('POST',plans,input,admin);
 assert.equal(saved.status,200);
 assert.equal((await f.call('POST',plans,{...input,name:'studio'},admin)).status,409);
 const user=(await f.call('GET','/api/auth/me',undefined,owner)).data.user;
 const assign=(planId:string)=>f.call('POST',`/admin/api/users/${user.id}`,{action:'assign_plan',planId},admin);
 const tree=async()=>(await f.call('GET','/api/tree',undefined,owner)).data;
 assert.equal((await tree()).plan.id,'free');
 assert.equal((await assign('missing')).status,404);
 assert.equal((await assign(saved.data.id)).status,200);
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org);
 await f.create(owner,'project',org);
 await f.create(owner,'project',org);
 const space=await f.create(owner,'space',project);
 const before=await tree();
 assert.equal((await assign('free')).status,200);
 assert.deepEqual((await tree()).resources,before.resources);
 const add=()=>f.call('POST','/api/resources',{kind:'space',parentId:project,name:'Extra',description:'Additional space'},owner);
 assert.equal((await add()).status,409);
 const workspace=await f.call('GET',`/api/spaces/${space}/workspace`,undefined,owner);
 const bundle={format:"omnidocs-workspace",version:1,name:"Imported architecture",description:workspace.data.description,files:workspace.data.files};
 assert.equal((await f.call("POST","/api/spaces/import",{parentId:project,bundle},owner)).status,409);
 const command={op:'entity.update',id:'system.main',viewId:'SystemContext',kind:'system',name:'Still editable',description:'After downgrade',technology:''};
 assert.equal((await f.call('POST',`/api/spaces/${space}/edits`,{revision:workspace.data.revision,commands:[command]},owner)).status,200);
 assert.equal((await assign(saved.data.id)).status,200);
 assert.equal((await add()).status,201);
 assert.equal((await f.call('POST',plans,{...input,id:saved.data.id,space:0},admin)).status,200);
 assert.equal((await add()).status,409);
 const {migrate}=await import('../server/service/database.ts');
 await migrate(f.db);
 assert.equal((await tree()).plan.space,0);
 const details=(await f.call('GET',`/admin/api/users/${user.id}`,undefined,admin)).data;
 assert.equal(details.user.plan_name,'Studio');
 assert.equal(details.plans.length,6);
 assert.equal((await assign('enterprise')).status,200);
 assert.equal((await add()).status,201);
});

test('SMTP settings are administrator-only, protect credentials and switch registration without restarting',async t=>{
 const credentials={username:'mail-admin',password:'Separate-Admin-Password-123'};
 const root=await mkdtemp(path.join(tmpdir(),'omnidocs-smtp-'));
 const service=await createServiceApp({root,origin,admin:credentials});
 t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
 const call=(method:string,url:string,body?:unknown,login?:Login)=>request(service.app,method,url,body,login);
 const login=await call('POST','/admin/api/login',credentials);
 const admin={cookie:login.cookie,csrf:login.data.csrf},url='/admin/api/mail';
 const config={host:'smtp.example.com',port:587,security:'starttls',sender:'OmniDocs',from:'docs@example.com',
  username:'sender',password:'Unique SMTP password',enabled:false};
 const mode=async()=>(await call('GET','/api/auth/registration')).data.mode;
 assert.equal(await mode(),'manual');
 assert.equal((await call('GET',url)).status,401);
 assert.equal((await call('POST',url,config,{...admin,csrf:'invalid'})).status,403);
 assert.equal((await call('POST',url+'/test',{to:'admin@example.com'},admin)).status,409);
 assert.equal((await call('POST',url,{...config,security:'plain'},admin)).status,422);
 assert.equal((await call('POST',url,config,admin)).status,200);
 const setup=(await call('GET',url,undefined,admin)).data;
 assert.equal(setup.hasPassword,true);
 assert.equal(setup.settings.host,config.host);
 assert(!('secret' in setup.settings||'password' in setup.settings));
 assert(setup.previews.some((m:Mail)=>m.text.includes('/#/invitations')));
 const [row]=await service.db.transaction(sql=>sql.all<{value:string}>("SELECT value FROM service_settings WHERE key='smtp'"));
 assert(!row.value.includes(config.password));
 const from='notifications@example.com';
 assert.equal((await call('POST',url,{...config,from,password:''},admin)).status,200);
 const updated=(await call('GET',url,undefined,admin)).data;
 assert.equal(updated.settings.from,from);
 assert.equal(updated.settings.username,config.username);
 assert.equal(updated.hasPassword,true);
 assert.equal((await call('POST',url,{...config,password:'',host:'other.example.com'},admin)).status,422);
 assert.equal((await call('POST',url,{...config,password:'',enabled:true},admin)).status,200);
 assert.equal(await mode(),'email');
 assert.equal((await call('POST',url,{...config,password:''},admin)).status,200);
 assert.equal(await mode(),'manual');
 const changed={...config,username:'account@example.com',from:'alerts@example.com'};
 assert.equal((await call('POST',url,{...changed,password:''},admin)).status,422);
 assert.deepEqual((await call('GET',url,undefined,admin)).data.settings,setup.settings);
 assert.equal((await call('POST',url,changed,admin)).status,200);
 const reloaded=(await call('GET',url,undefined,admin)).data;
 assert.equal(reloaded.settings.username,changed.username);
 assert.equal(reloaded.settings.from,changed.from);
 assert.equal(reloaded.hasPassword,true);
 const byIP={...changed,host:'192.0.2.10',tlsServerName:' MAIL.Example.com '};
 for(const tlsServerName of ['192.0.2.10','https://mail.example.com','smtp.example.com:587','*.example.org','a..b','-invalid.org','a'.repeat(64)+'.org']){
  assert.equal((await call('POST',url,{...byIP,tlsServerName},admin)).status,422);
 }
 assert.equal((await call('POST',url,byIP,admin)).status,200);
 const sni=(await call('GET',url,undefined,admin)).data;
 assert.equal(sni.settings.host,byIP.host);
 assert.equal(sni.settings.tlsServerName,'mail.example.com');
 assert.equal((await call('POST',url,{...byIP,password:''},admin)).status,200);
 for(const tlsServerName of ['other.example.org','',undefined]){
  assert.equal((await call('POST',url,{...byIP,tlsServerName,password:''},admin)).status,422);
 }
 assert.equal((await call('POST',url,{...byIP,tlsServerName:''},admin)).status,200);
 assert.equal((await call('GET',url,undefined,admin)).data.settings.tlsServerName,undefined);
 const warnings:string[]=[];
 t.mock.method(console,'warn',(line:string)=>warnings.push(line));
 await rm(path.join(root,'.smtp-key'));
 const failed=await call('POST',url+'/test',{to:'admin@example.com'},admin);
 assert.equal(failed.status,502);
 assert.match(failed.data.error,/SMTP_SECRET/);
 assert.match(warnings.join(' '),/mail\.test_failed/);
 assert.doesNotMatch(JSON.stringify([warnings,failed.data]),/Unique SMTP password|example\.com|omnidocs-smtp-/);
});

test('admin resends live links, renews expired links and cannot revive accepted or cancelled invitations',async t=>{
 const credentials={username:'invite-admin',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials),owner=await f.user('owner@example.com');
 const login=await f.call('POST','/admin/api/login',credentials);
 const admin={cookie:login.cookie,csrf:login.data.csrf},email='invited@example.com';
 await f.call('POST','/api/auth/register',{email,name:'Invited'});
 const pending=(await f.call('GET','/admin/api/users?status=pending',undefined,admin)).data.users[0];
 const endpoint=`/admin/api/users/${pending.id}`;
 const send=(invitationId?:string)=>f.call('POST',endpoint,invitationId?
  {action:'resend_invitation',invitationId}:{action:'resend_activation'},admin);
 const token=async()=>{
  await f.drainMail();
  return f.mail.filter(m=>m.to===email&&m.text.includes('/verify/')).at(-1)!.text.match(/verify\/(\S+)/)![1];
 };
 const first=await token();
 const history='/admin/api/mail/history';
 assert.equal((await f.call('GET',history,undefined,owner)).status,401);
 const activation=(await send()).data;
 assert.equal(activation.reused,true);
 assert.equal(activation.activationUrl,`${origin}/#/verify/${first}`);
 const status=async()=>(await f.call('GET',history+'?id='+activation.mailId,undefined,admin)).data[0];
 assert.equal((await status()).state,'queued');
 assert.equal(await token(),first);
 assert.equal((await status()).state,'webhook');
 assert.equal((await status()).attempts,1);
 const records=(await f.call('GET',history+'?userId='+pending.id,undefined,admin)).data;
 assert(records.length>=2&&records.every((entry:Mail)=>!('text' in entry)&&!('body' in entry)));
 assert(!JSON.stringify(records).includes(first));
 await f.db.transaction(sql=>sql.run('UPDATE auth_tokens SET expires=0 WHERE user_id=?',[pending.id]));
 assert.equal((await send()).data.reused,false);
 const replacement=await token();
 assert.notEqual(first,replacement);
 assert.equal((await f.call('POST','/api/auth/verify',{token:first,password})).status,400);
 assert.equal((await f.call('POST','/api/auth/verify',{token:replacement,password})).status,200);
 assert.equal((await send()).status,409);
 const member=await f.call('POST','/api/auth/login',{email,password});
 const session={cookie:member.cookie,csrf:member.data.csrf};
 const org=await f.create(owner,'organization');
 const invite=async()=>(await f.call('POST',`/api/resources/${org}/invitations`,{email,role:'viewer'},owner)).data.id;
 const id=await invite();
 await f.drainMail();
 assert.equal((await f.call('GET',endpoint,undefined,admin)).data.invitations[0].id,id);
 const resent=(await send(id)).data;
 assert.equal(resent.invitationId,id);
 assert.equal(resent.invitationUrl,`${origin}/#/invitations/${id}`);
 await f.drainMail();
 assert.equal(f.mail.filter(m=>m.to===email&&m.text.includes('/invitations/'+id)).length,2);
 await f.db.transaction(sql=>sql.run('UPDATE invitations SET expires=0 WHERE id=?',[id]));
 const renewed=(await send(id)).data;
 assert.equal(renewed.reused,false);
 assert.notEqual(renewed.invitationId,id);
 await f.drainMail();
 assert.equal(renewed.invitationUrl,`${origin}/#/invitations/${renewed.invitationId}`);
 assert(f.mail.some(m=>m.to===email&&m.text.includes(renewed.invitationUrl)));
 assert.equal((await send(id)).status,404);
 assert.equal((await f.call('POST',`/api/invitations/${renewed.invitationId}/accept`,{},session)).status,200);
 assert.equal((await send(renewed.invitationId)).status,404);
 const cancelled=await invite();
 await f.call('DELETE',`/api/invitations/${cancelled}`,undefined,owner);
 assert.equal((await send(cancelled)).status,404);
});

test('nested pages enforce inherited policies, version conflicts, scoped links and inline comments',async t=>{
 const f=await fixture(t),owner=await f.user('page-owner@example.com'),member=await f.user('reader@example.com'),other=await f.user('other@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const invitation=await f.call('POST',`/api/resources/${project}/invitations`,{email:'reader@example.com',role:'editor'},owner);
 await f.call('POST',`/api/invitations/${invitation.data.id}/accept`,{},member);
 const base=`/api/spaces/${space}/pages`;
 const get=(path:string,session=member)=>f.call('GET',base+path,undefined,session);
 const post=(path:string,body:unknown,session=owner)=>f.call('POST',base+path,body,session);
 const doc=(title:string,href='#/space/'+space+'/entity/system.main')=>({type:'doc',content:[
  {type:'heading',attrs:{level:1},content:[{type:'text',text:title}]},
  {type:'paragraph',content:[{type:'text',text:'Related',marks:[{type:'link',attrs:{href}}]}]},
 ]});
 const create=async(parent:string|null,title:string)=>{
  const result=await post('',{parent,content:doc(title)});
  assert.equal(result.status,201,JSON.stringify(result.data));return '/'+result.data.id;
 };
 const root=await create(null,'Platform'),child=await create(root.slice(1),'Operations'),leaf=await create(child.slice(1),'Deploy');
 assert.equal((await get('',other)).status,404);
 assert.equal((await get('')).data.pages.length,3);
 assert.equal((await post('',{parent:null,content:doc('')})).status,422);
 assert.equal((await post('',{parent:null,content:doc('Invalid','javascript:alert(1)')})).status,422);
 assert.equal((await post(root+'/manage',{action:'move',parent:leaf.slice(1)})).status,422);
 const restrict={action:'policy',policy:{inherit:false,rules:[]}};
 assert.equal((await post(child+'/manage',restrict,member)).status,403);
 assert.equal((await post(child+'/manage',restrict)).status,200);
 assert.equal((await get('')).data.pages.length,1);
 assert.equal((await get(leaf)).status,404);
 assert.equal((await get(leaf+'/versions/1')).status,404);
 assert.equal((await post(leaf+'/save',{version:1,content:doc('Hidden')},member)).status,404);
 assert.equal((await post(child+'/manage',{action:'policy',policy:{inherit:false,rules:[{email:'reader@example.com',role:'commenter'}]}})).status,200);
 const list=(await get('')).data.pages;
 assert.equal(list[2].role,'commenter');assert.equal(list[2].policy,undefined);
 assert.equal((await post(leaf+'/save',{version:1,content:doc('No')},member)).status,403);
 const comment={body:'Please clarify',version:1,anchor:{from:1,to:7,quote:'Deploy'}};
 assert.equal((await post(leaf+'/comments',{...comment,anchor:{...comment.anchor,quote:'wrong'}},member)).status,422);
 const thread=await post(leaf+'/comments',comment,member);
 assert.equal(thread.status,200);
 assert.equal((await post(leaf+'/comments',{version:1,reply:thread.data.id,body:'Done'})).status,200);
 assert.equal((await post(leaf+'/resolve',{id:thread.data.id,resolved:true})).status,200);
 const update={version:1,content:doc('Release','#/space/'+space+'/pages'+root)};
 assert.equal((await post(leaf+'/save',update)).status,200);
 assert.equal((await post(leaf+'/save',update)).status,409);
 assert.match((await get(root+'/backlinks')).data[leaf.slice(1)],/Related/);
 assert.equal((await get(leaf+'/live?base=2')).status,403);
 const page=(await get(leaf)).data;
 assert.equal(page.versions.length,2);assert.equal(page.comments.length,2);
 assert.equal(page.comments[0].resolved,1);assert.equal(page.versions[0].title,'Release');
 assert.equal((await get(leaf+'/versions/1')).data.content.content[0].content[0].text,'Deploy');
 assert.deepEqual((await get('')).data.pages[2].refs,['#/space/'+space+'/pages'+root]);
 assert.equal((await post(root+'/manage',{action:'archive',archived:true})).status,200);
 assert.equal((await get('')).data.pages.length,0);
 assert.equal((await post(root+'/manage',{action:'archive',archived:false})).status,200);
 assert.equal((await get('')).data.pages.length,3);
 const viewer={action:'policy',policy:{inherit:true,rules:[{email:'reader@example.com',role:'viewer'}]}};
 assert.equal((await post(leaf+'/manage',viewer)).status,200);
 assert.equal((await post(leaf+'/comments',{version:2,body:'Not allowed'},member)).status,403);
 assert.equal((await post('',{parent:leaf.slice(1),content:doc('Not allowed')},member)).status,403);
 assert.equal((await post(leaf+'/manage',{action:'policy',policy:{inherit:true,rules:[]}})).status,200);
 assert.equal((await post(leaf+'/manage',{action:'move',parent:root.slice(1)})).status,200);
 assert.equal((await get('')).data.pages.find((p:{id:string})=>p.id===leaf.slice(1)).role,'editor');
 const absolute=origin+'/#/space/'+space+'/pages'+root;
 assert.equal((await post(leaf+'/save',{version:2,content:doc('Moved',absolute)},member)).status,200);
 assert.deepEqual((await get('')).data.pages.find((p:{id:string})=>p.id===leaf.slice(1)).refs,[absolute.slice(origin.length+1)]);
 assert.equal((await post(leaf+'/save',{version:3,content:doc('Csrf')},{...member,csrf:'invalid'})).status,403);
 const second=await f.create(owner,'space',project);
 assert.equal((await f.call('GET','/api/spaces/'+second+'/pages'+leaf,undefined,member)).status,404);
 assert.equal((await post(leaf+'/manage',{action:'policy',policy:{inherit:true,rules:[{email:'reader@example.com',role:'editor'}]}})).status,200);
 assert.equal((await post(root+'/manage',restrict)).status,200);
 assert.equal((await get(leaf)).status,404,'a child override cannot bypass a hidden parent');
 assert.equal((await post(leaf+'/comments',{version:3,body:'Hidden'},member)).status,404);
 assert.equal((await get(leaf,owner)).status,200);
});

test('analytics settings are admin-only and only enabled public identifiers are published',async t=>{
 const credentials={username:'metrics-admin',password:'Separate-Admin-Password-123'};
 const f=await fixture(t,credentials);
 const path='/admin/api/analytics',read=()=>f.call('GET','/api/analytics');
 assert.deepEqual((await read()).data,{});
 assert.equal((await f.call('GET',path)).status,401);
 const login=await f.call('POST','/admin/api/login',credentials);
 const admin={cookie:login.cookie,csrf:login.data.csrf};
 const config={clarity:{enabled:true,projectId:'abc123xyz4'},google:{enabled:true,measurementId:'g-1234567890'},
  matomo:{enabled:true,url:'https://stats.example.com/analytics',siteId:'23'}};
 const save=(value:unknown)=>f.call('POST',path,value,admin);
 assert.equal((await f.call('POST',path,config,{...admin,csrf:'invalid'})).status,403);
 assert.equal((await save({...config,clarity:{enabled:true,projectId:'<script>'}})).status,422);
 assert.equal((await save({...config,google:{enabled:true,measurementId:''}})).status,422);
 for(const url of ['http://example.com','https://user:pass@example.com/','https://example.com/?token=a','javascript:alert(0)']){
  assert.equal((await save({...config,matomo:{...config.matomo,url}})).status,422);
 }
 assert.equal((await save(config)).status,200);
 const result=await read();
 assert.equal(result.headers['cache-control'],'no-store');
 assert.deepEqual(result.data,{clarity:'abc123xyz4',google:'G-1234567890',matomo:{url:'https://stats.example.com/analytics/',siteId:'23'}});
 assert.doesNotMatch(String(result.headers['content-security-policy']),/googletagmanager|clarity\.ms/);
 assert.equal((await save({...config,google:{...config.google,enabled:false}})).status,200);
 assert.equal((await read()).data.google,undefined);
 assert.equal((await f.call('GET',path,undefined,admin)).data.google.measurementId,'G-1234567890');
});

test('private autosaves, publishing, mentions and notification access follow page permissions',async t=>{
 const f=await fixture(t),owner=await f.user('writer@example.com'),member=await f.user('collaborator@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const invitation=await f.call('POST',`/api/resources/${project}/invitations`,{email:'collaborator@example.com',role:'editor'},owner);
 await f.call('POST',`/api/invitations/${invitation.data.id}/accept`,{},member);
 const base=`/api/spaces/${space}/pages`;
 const get=async(path:string,session=owner)=>(await f.call('GET',base+path,undefined,session)).data;
 const post=(path:string,body:unknown,session=owner)=>f.call('POST',base+path,body,session);
 const inbox=async(session=member)=>(await f.call('GET','/api/notifications',undefined,session)).data;
 const root='/writing/new-root';
 const [person]=(await get(root)).members;
 const search=async(query:string,session=member)=>(await f.call('GET','/api/spaces/'+space+'/search?q='+encodeURIComponent(query),undefined,session)).data;
 const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Rollout'}]},
  {type:'paragraph',content:[{type:'text',text:'Rollforward procedure '},{type:'mention',attrs:{id:person.id,label:person.name}}]},
  {type:'diagram',attrs:{id:'SystemContext'}}]};
 const payload={content,base:0,revision:null};
 const saved=await post(root,payload);
 assert.equal(saved.status,200,JSON.stringify(saved.data));
 assert.equal((await get(root,member)).draft,null);
 assert.equal((await get(root)).draft.revision,saved.data.revision);
 assert.equal((await post(root,payload)).status,409);
 assert.deepEqual(await inbox(),[]);
 assert.equal((await get('')).pages.length,0);
 assert.deepEqual(await search('Rollforward'),[]);
 const published=await post('',{parent:null,content,draftRevision:saved.data.revision});
 assert.equal(published.status,201);
 const id=published.data.id,path='/'+id;
 assert.equal((await search('rollforward'))[0].name,'Rollout');
 assert.deepEqual((await get('')).pages[0].refs,['#/space/'+space+'/view/SystemContext']);
 assert((await search('System context')).some((item:{kind:string})=>item.kind==='view'));
 assert.equal((await get(root)).draft,null);
 assert.equal((await post(root,{...payload,revision:saved.data.revision})).status,409);
 const [notice]=await inbox();
 assert.equal(notice.kind,'mention');assert.equal(notice.title,'Rollout');
 await f.call('POST','/api/notifications/read',{ids:[notice.id]},owner);
 assert.equal((await inbox())[0].seen,0);
 await f.call('POST','/api/notifications/read',{ids:[notice.id]},member);
 assert.equal((await inbox())[0].seen,1);
 assert.equal((await post(path+'/watch',{enabled:true},member)).status,200);
 const draft=await post('/writing'+path,{...payload,base:1},member);
 assert.equal((await get(path)).versions.length,1);
 assert.equal((await post(path+'/save',{version:1,content})).status,200);
 assert.equal((await inbox())[0].kind,'update');
 assert.equal((await post(path+'/save',{version:1,content,draftRevision:draft.data.revision},member)).status,409);
 assert.equal((await get('/writing'+path,member)).draft.base,1);
 await post(path+'/comments',{version:2,body:'Ready'},member);
 assert.equal((await inbox(owner))[0].kind,'comment');
 await post(path+'/manage',{action:'policy',policy:{inherit:false,rules:[]}});
 assert.deepEqual(await inbox(),[]);
 assert.deepEqual(await search('Rollforward'),[]);
 assert.equal((await get('/writing'+path,member)).draft,undefined);
 assert.equal((await post('/writing'+path,{...payload,base:2},member)).status,404);
});

test('shared editing, decision register, scoped assistant and publication webhook isolate drafts',async t=>{
 const f=await fixture(t),owner=await f.user('author@example.com'),member=await f.user('other@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const invitation=await f.call('POST',`/api/resources/${project}/invitations`,{email:'other@example.com',role:'editor'},owner);
 await f.call('POST',`/api/invitations/${invitation.data.id}/accept`,{},member);
 const base='/api/spaces/'+space;
 const get=async(path:string,session=owner)=>f.call('GET',base+path,undefined,session);
 const post=(path:string,body:unknown,session=owner)=>f.call('POST',base+path,body,session);
 const env={OMNIDOCS_AI_URL:'https://mock.invalid/chat',OMNIDOCS_AI_MODEL:'local',OMNIDOCS_PAGE_WEBHOOK:'https://mock.invalid/webhook'};
 for(const [key,value] of Object.entries(env)){
  const old=process.env[key];process.env[key]=value;
  t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
 }
 const calls:{url:string;body:string}[]=[];
 t.mock.method(globalThis,'fetch',async(url:URL,options:RequestInit)=>{
  calls.push({url:url.href,body:String(options.body)});
  return Response.json({choices:[{message:{content:'Evidence [1]'}}]});
 });
 const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Rollout'}]},
  {type:'reference',attrs:{category:'Accepted'}},{type:'paragraph'}]};
 const published=await post('/pages',{parent:null,content});
 assert.equal(published.status,201);
 const id=published.data.id,path='/pages/'+id;
 assert.deepEqual(JSON.parse(calls[0].body),{event:'page.published',page:id,space,version:1});
 assert.deepEqual((await get('/library',member)).data,[{id,category:'Accepted'}]);
 const url=path+'/live?base=1';
 const batch={client:crypto.randomUUID(),from:0,steps:[{stepType:'replace',from:1,to:1,slice:{content:[{type:'text',text:'Secret '}]}}]};
 const accepted=await post(url,batch);
 assert.equal(accepted.status,200,JSON.stringify(accepted.data));
 assert.deepEqual((await post(url,{...batch,client:crypto.randomUUID()},member)).data,accepted.data);
 assert.equal((await get(url,member)).data.seq,1);
 assert.equal((await post(path+'/save',{version:1,content})).status,409);
 assert.equal((await post(path+'/save',{version:1,liveSeq:0})).status,409);
 assert.equal(calls.length,1);
 const prompt={query:'Rollout',question:'What is planned?'};
 const answer=await post('/assistant',prompt,member);
 assert.equal(answer.data.answer,'Evidence [1]');
 assert.equal(calls[1].url,env.OMNIDOCS_AI_URL);
 assert(!calls[1].body.includes('Secret'));
 assert.equal((await post(path+'/save',{version:1,liveSeq:1})).status,200);
 assert.equal((await get(path)).data.versions[0].title,'Secret Rollout');
 assert.equal((await get(url,member)).status,409);
 await post(path+'/manage',{action:'policy',policy:{inherit:false,rules:[]}});
 assert.equal((await get(path+'/live?base=2',member)).status,404);
 assert.deepEqual((await get('/library',member)).data,[]);
 assert.equal((await post('/assistant',prompt,member)).status,404);
 assert.equal(calls.length,3);
});

test('Jira shares a restricted credential only inside its organization',async t=>{
 const f=await fixture(t);
 const alice=await f.user('jira-writer@example.com'),bob=await f.user('jira-reader@example.com');
 const org=await f.create(alice,'organization'),project=await f.create(alice,'project',org),space=await f.create(alice,'space',project);
 const otherOrg=await f.create(bob,'organization'),otherProject=await f.create(bob,'project',otherOrg),otherSpace=await f.create(bob,'space',otherProject);
 const site='https://tracker.internal:8443/tools/jira',token='TEST-JIRA-TOKEN',path='/api/organizations/'+org+'/jira';
 const previous=process.env.OMNIDOCS_INTEGRATION_HOSTS;
 process.env.OMNIDOCS_INTEGRATION_HOSTS=JSON.stringify([{url:site,scope:org}]);
 t.after(()=>{if(previous===undefined)delete process.env.OMNIDOCS_INTEGRATION_HOSTS;else process.env.OMNIDOCS_INTEGRATION_HOSTS=previous;});
 const connect=(value:string,url=site)=>f.call('POST',path,{site:url,token:value,projects:['OPS']},alice);
 assert.equal((await f.call('GET',path,undefined,bob)).status,404);
 assert.equal((await connect(token,'https://other.invalid')).status,403);
 assert.equal((await connect(token,'http://other.invalid')).status,422);
 const requests:string[]=[];
 t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit)=>{
  requests.push(url);
  assert.equal(options.redirect,'error');
  if(new Headers(options.headers).get('authorization')!=='Bearer '+token)return new Response('',{status:401});
  if(url.endsWith('/myself'))return Response.json({displayName:'Test user'});
  if(url.includes('OPS-404'))return new Response('private response',{status:403});
  return Response.json({key:'OPS-42',fields:{summary:'Restricted details',issuetype:{name:'Task'},status:{name:'In progress'},assignee:null,description:'Other details'}});
 });
 assert.equal((await connect('invalid')).status,401);
 assert.deepEqual((await connect(token)).data,{name:'Test user'});
 assert.deepEqual((await f.call('GET',path,undefined,alice)).data,{site,name:'Test user',projects:['OPS']});
 const [stored]=await f.db.transaction(sql=>sql.all<{secret:string}>('SELECT secret FROM integration_connections'));
 assert(!stored.secret.includes(token));
 const issue=(session:Login,key='OPS-42',host=site,id=space)=>f.call('GET','/api/spaces/'+id+'/jira/issues/'+key+'?site='+encodeURIComponent(host),undefined,session);
 assert.equal((await issue(bob)).status,404);
 assert.equal((await issue(bob,'OPS-42',site,otherSpace)).status,404);
 assert.equal((await issue(alice,'PRIVATE-1')).status,403);
 assert.equal((await issue(alice,'OPS-42','https://other.invalid')).status,409);
 assert.equal((await issue(alice,'BAD')).status,422);
 assert.equal(requests.length,2);
 assert.deepEqual((await issue(alice)).data,{key:'OPS-42',summary:'Restricted details',status:'In progress',type:'Task',assignee:null});
 assert.equal(requests[0],site+'/rest/api/2/myself');
 assert.equal(requests[2],site+'/rest/api/2/issue/OPS-42?fields=summary,status,assignee,issuetype');
 assert.equal((await issue(alice,'OPS-404')).status,404);
 const invite=await f.call('POST','/api/resources/'+space+'/invitations',{email:'jira-reader@example.com',role:'viewer'},alice);
 await f.call('POST','/api/invitations/'+invite.data.id+'/accept',{},bob);
 assert.equal((await issue(bob)).status,200);
 assert.equal((await f.call('POST',path,{disconnect:true},bob)).status,404);
 const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:'Rollout'}]},
  {type:'jiraIssue',attrs:{site,key:'OPS-42',summary:'Restricted details'}}]};
 const base='/api/spaces/'+space;
 const created=await f.call('POST',base+'/pages',{parent:null,content},alice);
 assert.equal(created.status,201);
 const doc=(await f.call('GET',base+'/pages/'+created.data.id,undefined,alice)).data;
 assert.deepEqual(doc.content.content[1].attrs,{site,key:'OPS-42'});
 assert.equal((await f.call('GET',base+'/search?q=OPS-42',undefined,alice)).data[0].name,'Rollout');
 await f.db.transaction(sql=>sql.run("INSERT INTO service_settings(key,value) VALUES('plan_jira_free','off')"));
 assert.equal((await issue(alice)).status,404);
 assert.equal((await f.call('GET',base+'/jira',undefined,bob)).data.enabled,false);
 assert.equal((await connect(token)).status,403);
 assert.equal((await f.call('POST',path,{disconnect:true},alice)).status,200);
 assert.equal((await issue(alice)).status,404);
});

test('only the creator can export a hosted workspace or model, including with inherited owner access',async t=>{
 const f=await fixture(t),owner=await f.user('owner@example.com'),member=await f.user('member@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const url='/api/spaces/'+space+'/workspace/export';
 const canExport=async(login:Login)=>(await f.call('GET','/api/tree',undefined,login)).data.resources.find((r:{id:string})=>r.id===space).canExport;
 assert.equal(await canExport(owner),true);
 assert.equal((await f.call('GET',url)).status,401);
 assert.ok((await f.call('GET',url,undefined,owner)).data.files.length);
 assert.equal((await f.call('HEAD',url,undefined,owner)).status,200);
 const invite=await f.call('POST','/api/resources/'+project+'/invitations',{email:'member@example.com',role:'editor'},owner);
 await f.call('POST','/api/invitations/'+invite.data.id+'/accept',{},member);
 assert.equal(await canExport(member),false);
 assert.equal((await f.call('GET',url,undefined,member)).status,403);
 assert.equal((await f.call('HEAD',url,undefined,member)).status,403);
 await f.db.transaction(sql=>sql.run("UPDATE resources SET owner_id=(SELECT id FROM users WHERE email='member@example.com') WHERE id=?",[project]));
 assert.equal((await f.call('GET','/api/spaces/'+space+'/workspace',undefined,member)).data.permission,'owner');
 assert.equal(await canExport(member),false);
 assert.equal((await f.call('GET',url,undefined,member)).status,403);
});

test('one HTML digest per creator at 08:00 Tehran includes only the previous local day and escapes titles',async t=>{
 const f=await fixture(t),owner=await f.user('creator@example.com'),editor=await f.user('writer@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org);
 const invite=await f.call('POST','/api/resources/'+project+'/invitations',{email:'writer@example.com',role:'editor'},owner);
 await f.call('POST','/api/invitations/'+invite.data.id+'/accept',{},editor);
 const first=await f.create(owner,'space',project),second=await f.create(owner,'space',project);
 const due=Date.parse('2040-01-03T08:00:00+03:30'),midnight=due-8*3600_000;
 async function page(space:string,title:string,at:number){
  const content={type:'doc',content:[{type:'heading',attrs:{level:1},content:[{type:'text',text:title}]}]};
  const result=await f.call('POST','/api/spaces/'+space+'/pages',{parent:null,content},editor);
  assert.equal(result.status,201);
  await f.db.transaction(sql=>sql.run('UPDATE wiki_versions SET created=? WHERE page=?',[at,result.data.id]));
  return result.data.id;
 }
 const id=await page(first,'API <script> & تست',midnight-1);
 await page(second,'Release notes',midnight-86400_000);
 await page(first,'Tomorrow',midnight);
 const run=(time:number)=>f.db.transaction(sql=>queueDailyReports(sql,origin,time));
 await run(due-1);
 await f.drainMail();
 assert.equal(f.mail.filter(m=>m.html).length,0);
 await run(due);
 await run(due+60_000);
 await f.drainMail();
 const reports=f.mail.filter(m=>m.html);
 assert.equal(reports.length,1);
 assert.equal(reports[0].to,'creator@example.com');
 assert.ok(reports[0].html!.includes('#/space/'+first+'/pages/'+id));
 assert.match(reports[0].html!,/API &lt;script&gt; &amp; تست/);
 assert.match(reports[0].html!,/Release notes/);
 assert.match(reports[0].text,/writer/);
 assert.doesNotMatch(reports[0].text,/Tomorrow/);
 assert.doesNotMatch(reports[0].html!,/<script>/);
 await run(due+2*86400_000);
 await f.drainMail();
 assert.equal(f.mail.filter(m=>m.html).length,1);
});

test('canvas creates a linked page immediately and appends other C4 targets without losing drafts or existing content',async t=>{
 const {linkedContent}=await import('../src/canvas-pages.ts');
 const {modelUrl}=await import('../shared/pages.ts');
 const f=await fixture(t),owner=await f.user('canvas@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const base='/api/spaces/'+space+'/pages';
 const post=(path:string,body:unknown)=>f.call('POST',base+path,body,owner);
 const get=(path:string)=>f.call('GET',base+path,undefined,owner);
 const entity={kind:'entity',id:'code/Order#1',label:'Order Handler'} as const;
 const content=linkedContent(space,entity);
 assert.equal((await post('/writing/new-root',{base:0,revision:null,content})).status,200);
 const created=await post('',{parent:null,content});
 assert.equal(created.status,201);
 const path='/'+created.data.id;
 const page=(await get(path)).data;
 assert.equal(page.content.content[0].content[0].text,entity.label);
 assert.equal(page.content.content.at(-1).type,'paragraph');
 assert.ok((await get('/writing/new-root')).data.draft);
 const links=[modelUrl(space,entity.kind,entity.id)];
 assert.deepEqual((await get('')).data.pages[0].refs,links);
 for(const kind of ['relation','view'] as const){
  const before=(await get(path)).data;
  const appended=linkedContent(space,{kind,id:kind+'.test',label:'Test'},before.content);
  const change={version:before.versions[0].version,content:appended};
  assert.equal((await post(path+'/save',change)).status,200);
  assert.equal((await post(path+'/save',change)).status,409);
  links.push(modelUrl(space,kind,kind+'.test'));
  assert.deepEqual((await get('')).data.pages[0].refs,links);
  assert.deepEqual((await get(path)).data.content.content.slice(0,-1),before.content.content);
 }
});

test('published code, view and relationship links survive API imports and are indexed per operation',async t=>{
 const {linkedContent}=await import('../src/canvas-pages.ts');
 const {modelUrl,pageUrl}=await import('../shared/pages.ts');
 const {importSpec,apiOperations}=await import('../shared/reference.ts');
 const {knowledge}=await import('../shared/knowledge.ts');
 const {compileModel}=await import('../shared/model.ts');
 const f=await fixture(t),owner=await f.user('codeapi@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const base='/api/spaces/'+space;
 const post=(path:string,body:unknown)=>f.call('POST',base+path,body,owner);
 const get=async(path:string)=>(await f.call('GET',base+path,undefined,owner)).data;
 const {revision}=await get('/workspace');
 const defaults={op:'entity.create',description:'Checks requests',technology:'Go'};
 const saved=await post('/edits',{revision,commands:[
  {...defaults,kind:'container',id:'api',viewId:'Containers',name:'Orders'},
  {op:'view.create',id:'Parts',viewId:'Containers',scope:'api',name:'Parts',description:'API parts'},
  {...defaults,kind:'component',id:'handler',viewId:'Parts',name:'Handler'},
  {op:'view.create',id:'Code',viewId:'Parts',scope:'handler',name:'Code',description:'Handler code'},
  {...defaults,kind:'code',elementType:'function',id:'validate',viewId:'Code',name:'ValidateOrder'},
  {...defaults,kind:'code',elementType:'struct',id:'order',viewId:'Code',name:'Order'},
  {op:'relation.create',viewId:'Code',source:'validate',target:'order',id:'reads',label:'Reads order'}
 ]});
 assert.equal(saved.status,200,JSON.stringify(saved.data).slice(0,200));
 const view={kind:'view',id:'Code',label:'Handler code'} as const;
 const entity={kind:'entity',id:'validate',label:'ValidateOrder'} as const;
 const relation={kind:'relation',id:'reads',label:'Reads order'} as const;
 const content=linkedContent(space,view,undefined,undefined,true);
 const spec=importSpec('openapi: 3.0.0\npaths:\n  /orders:\n    get: {}\n    post: {}');
 content.content!.push(...spec.blocks.slice(1));
 const created=await post('/pages',{parent:null,content});
 assert.equal(created.status,201);
 const id=created.data.id;
 const [entry]=await get('/library');
 assert.equal(entry.category,'API reference');
 const doc=(await get('/pages/'+id)).content;
 const linked=linkedContent(space,entity,doc,entry.operations[1]);
 const next=linkedContent(space,relation,linked,entry.operations[0]);
 assert.equal((await post('/pages/'+id+'/save',{version:entry.version,content:next})).status,200);
 const library=await get('/library');
 const url=modelUrl(space,'entity',entity.id);
 assert.deepEqual(library[0].operations,apiOperations(next,space));
 assert.deepEqual(library[0].operations.map((o:{refs:string[]})=>o.refs),[[modelUrl(space,'relation',relation.id)],[url]]);
 const model=compileModel((await get('/workspace')).files);
 const graph=knowledge(space,model,(await get('/pages')).pages,undefined,library);
 assert.equal(graph.edges.find(e=>e.from===pageUrl(space,id)&&e.to===url)?.label,'POST /orders');
 assert(graph.index.has(modelUrl(space,'view',view.id)));
 assert((await get('/search?q=ValidateOrder')).some((t:{url:string})=>t.url===url));
 assert.throws(()=>linkedContent(space,entity,next,library[0].operations[1]),/already linked/);
 assert.equal((await post('/pages/'+id+'/manage',{action:'archive',archived:true})).status,200);
 assert.deepEqual(await get('/library'),[]);
});
