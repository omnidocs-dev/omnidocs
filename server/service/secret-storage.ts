import {createCipheriv,createDecipheriv,randomBytes,createHash,randomUUID} from 'node:crypto';
import {readFile,writeFile,rename,lstat} from 'node:fs/promises';
import path from 'node:path';
import type {Database,SQL} from './database.ts';

const prefix='od:v1:';
export function keyring(keys:Buffer[]){
 if(!keys.length||keys.some(k=>k.length!==32))throw Error('Invalid service keyring');
 const ids=keys.map(k=>createHash('sha256').update(k).digest('hex').slice(0,32));
 const current=prefix+ids[0]+':';
 function seal(context:string,value:string){
  const iv=randomBytes(12);
  const c=createCipheriv('aes-256-gcm',keys[0],iv);
  c.setAAD(Buffer.from(current+context));
  const body=Buffer.concat([c.update(value,'utf8'),c.final()]);
  return current+Buffer.concat([iv,c.getAuthTag(),body]).toString('base64');
 }
 function open(context:string,value:string){
  try{
   if(!value.startsWith(prefix))throw Error();
   const [id,encoded,extra]=value.slice(prefix.length).split(':');
   const key=keys[ids.indexOf(id)],bytes=Buffer.from(encoded,'base64');
   if(!key||extra!==undefined||bytes.length<28||bytes.toString('base64')!==encoded)throw Error();
   const c=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
   c.setAAD(Buffer.from(prefix+id+':'+context));
   c.setAuthTag(bytes.subarray(12,28));
   return Buffer.concat([c.update(bytes.subarray(28)),c.final()]).toString('utf8');
  }catch{throw Error('Cannot authenticate protected data. Restore the matching service keyring.');}
 }
 return {seal,open,current};
}
export type Vault=ReturnType<typeof keyring>;
export function vault(sql:SQL){
 if(!sql.vault)throw Error('Service keyring not initialized');
 return sql.vault;
}
export async function saveConnection(sql:SQL,scope:string,id:string,kind:string,config:object,value:string){
 const settings=JSON.stringify(config);
 const secret=vault(sql).seal('integration_connections:'+id,JSON.stringify({scope,kind,settings,value}));
 await sql.run('INSERT INTO integration_connections(id,scope,kind,settings,secret) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET settings=excluded.settings,secret=excluded.secret WHERE integration_connections.scope=excluded.scope AND integration_connections.kind=excluded.kind',[id,scope,kind,settings,secret]);
}
export const mailContext=(id:string,to:string,subject:string)=>JSON.stringify(['mail',id,to,subject]);

// Called under the global database lock before serving requests. Never discard
// old keys on rotation, so a failed commit and earlier dumps remain readable.
export async function protectStorage(db:Database,root:string,rotate=false){
 const file=process.env.OMNIDOCS_KEYRING_FILE||path.join(root,'.security-keys');
 const ring=await db.transaction(async sql=>{
  let keys:Buffer[]=[];
  try{
   const stat=await lstat(file);
   if(!stat.isFile()||stat.mode&0o077)throw Error('Service keyring must be a private regular file (0600).');
   keys=(await readFile(file,'utf8')).trim().split(/\s+/).map(s=>Buffer.from(s,'base64'));
   keyring(keys);
  }catch(e){
   if((e as NodeJS.ErrnoException).code!=='ENOENT'||process.env.OMNIDOCS_KEYRING_FILE)throw e;
   for(const [table,column] of [['integration_connections','secret'],['git_indexes','secret'],['admin_mfa','secret'],['admin_mfa_pending','secret'],['mail_outbox','body']]){
    if((await sql.all('SELECT 1 FROM '+table+' WHERE '+column+" LIKE 'od:%' LIMIT 1")).length)
     throw Error('Missing service keyring. Restore it before startup.');
   }
  }
  if(!keys.length||rotate){
   if(rotate&&process.env.OMNIDOCS_KEYRING_FILE)throw Error('Rotate externally managed keys in the mounted keyring.');
   keys.unshift(randomBytes(32));
   const tmp=file+'.'+randomUUID();
   await writeFile(tmp,keys.map(k=>k.toString('base64')).join('\n')+'\n',{mode:0o600,flag:'wx',flush:true});
   await rename(tmp,file);
  }
  const v=keyring(keys);
  function upgrade(ctx:string,value:string){
   const plain=value.startsWith('od:')?v.open(ctx,value):value;
   return value.startsWith(v.current)?value:v.seal(ctx,plain);
  }
  for(const [table,id] of [['integration_connections','id'],['git_indexes','id'],['admin_mfa','id'],['admin_mfa_pending','session_hash']]){
   for(const row of await sql.all<{pk:string;secret:string}>('SELECT '+id+' AS pk,secret FROM '+table)){
    const value=upgrade(table+':'+row.pk,row.secret);
    if(value!==row.secret)await sql.run('UPDATE '+table+' SET secret=? WHERE '+id+'=?',[value,row.pk]);
   }
  }
  // The keyring is available only at service startup. Preserve each old repository's
  // exact grant and never turn its token into a general project browser.
  for(const row of await sql.all<{id:string;secret:string;scope:string;server:string;project_id:number;project:string}>(`
   SELECT g.id,g.secret,r.parent_id AS scope,g.server,g.project_id,g.project FROM git_indexes g
   JOIN resources r ON r.id=g.space LEFT JOIN git_bindings b ON b.repo=g.id WHERE b.repo IS NULL`)){
   const ctx='git_indexes:'+row.id;
   const data=JSON.parse(v.open(ctx,row.secret));
   if(data.server!==row.server||data.project!==Number(row.project_id)||typeof data.value!=='string')throw Error('Invalid legacy Git binding.');
   const binding=randomUUID();
   await saveConnection({...sql,vault:v},row.scope,binding,'git',{server:row.server,name:JSON.parse(row.project).path,legacy:true},data.value);
   await sql.run('INSERT INTO git_bindings(repo,connection_id) VALUES(?,?)',[row.id,binding]);
   await sql.run('UPDATE git_indexes SET secret=? WHERE id=?',[v.seal(ctx,JSON.stringify({server:data.server,project:data.project,binding})),row.id]);
  }
  for(const r of await sql.all<{id:string;hook:string}>("SELECT id,hook FROM git_indexes WHERE hook LIKE 'od:%'")){
   const value=upgrade('github-hook:'+r.id,r.hook);
   if(value!==r.hook)await sql.run('UPDATE git_indexes SET hook=? WHERE id=?',[value,r.id]);
  }
  for(const m of await sql.all<{id:string;recipient:string;subject:string;body:string;html:string|null}>('SELECT id,recipient,subject,body,html FROM mail_outbox')){
   const ctx=mailContext(m.id,m.recipient,m.subject);
   const body=upgrade(ctx,m.body),html=m.html===null?null:upgrade(ctx+'/html',m.html);
   if(body!==m.body||html!==m.html)await sql.run('UPDATE mail_outbox SET body=?,html=? WHERE id=?',[body,html,m.id]);
  }
  return v;
 });
 const secured:Database={kind:db.kind,close:()=>db.close(),transaction:(fn,mode)=>db.transaction(sql=>fn({...sql,vault:ring}),mode)};
 return secured;
}
