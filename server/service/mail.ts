import {mailDebugger,type MailTrace} from './mail-debug.ts';
import {trackMail} from './mail-delivery.ts';
import {issueAccountLink} from './registration.ts';
import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createTransport} from 'nodemailer';
import {z} from 'zod';
import type {MailSetup,SmtpSettings} from '../../shared/mail.ts';
import type {SQL} from './database.ts';
import {fail} from './security.ts';

export type Mail={to:string;subject:string;text:string;html?:string};
type Stored=SmtpSettings&{secret:string};
const line=z.string().trim().min(1).max(160).regex(/^[^\r\n\0]+$/);
const tlsServerName=z.string().trim().toLowerCase().max(253).refine(name=>
 !name||(!/^[0-9.]+$/.test(name)&&name.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))),
 'Enter a DNS name for TLS without a scheme, port or wildcard.'
).transform(name=>name||undefined).optional();
const input=z.object({
 tlsServerName,
 host:z.string().trim().max(253).regex(/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/),
 port:z.number().int().min(1).max(65535),security:z.enum(['tls','starttls']),
 username:z.string().trim().max(254).regex(/^[^\r\n\0]*$/),password:z.string().max(1024).default(''),
 sender:line,from:z.string().trim().email().max(254),enabled:z.boolean(),
}).strict();

export function templates(origin:string,url=origin+'/#/login',resource='Example workspace',role='editor',days=30,expires?:number){
 const deadline=expires?'by '+new Date(expires).toUTCString():'within 24 hours';
 const name=resource.replace(/[\r\n]+/g,' ');
 return {
  verify:{event:'Email verification',subject:'Verify your OmniDocs email',text:`Activate your account and set your password using this one-time link ${deadline}:\n${url}\n\nIf you did not register, ignore this email.`},
  approval:{event:'Administrator approval',subject:'Your OmniDocs registration was approved',text:`An administrator approved your account. Set your password ${deadline} using this one-time link:\n${url}`},
  welcome:{event:'Account activated',subject:'Welcome to OmniDocs',text:`Your email is verified. Sign in to open your dashboard and review any pending invitations:\n${origin}/#/login`},
  reset:{event:'Password reset request',subject:'Reset your OmniDocs password',text:`Use this one-time link within one hour to reset your password:\n${url}\n\nIf you did not request this, ignore this email.`},
  passwordChanged:{event:'Password changed',subject:'Your OmniDocs password changed',text:'Your OmniDocs password was changed from your profile. Other sessions were signed out. If you did not make this change, reset your password and contact your administrator.'},
  changed:{event:'Password reset completed',subject:'Your OmniDocs password changed',text:'Your password was reset and all sessions were signed out. If this was unexpected, contact your administrator immediately.'},
  invite:{event:'Invitation',subject:`Invitation to ${name}`,text:`You have been invited as ${role} to ${name}. Sign in or register with this email address and accept ${expires?deadline:'within 7 days'}:\n${url}\n\nAccess includes current and future descendants.`},
  share:{event:'Restricted workspace link',subject:`Read-only access to ${name}`,text:`Sign in with this verified email address to view ${name}. This link expires in ${days} day${days===1?'':'s'}:\n${url}`},
  review:{event:'Review requested',subject:'OmniDocs review requested',text:`A change request is ready in ${name}. Open History to review it.\n${url}`},
  changes:{event:'Changes requested',subject:'Changes requested in OmniDocs',text:`A reviewer requested changes in ${name}. Open History for feedback.\n${url}`},
  published:{event:'Review approved',subject:'Your OmniDocs changes were published',text:`Your change request in ${name} was approved and published. Open History to see the new version.\n${url}`},
  test:{event:'SMTP test',subject:'OmniDocs SMTP test',text:'This is a test message from your OmniDocs mail settings.'},
 };
}
import {vault,mailContext} from './secret-storage.ts';
export async function queueMail(sql:SQL,to:string,message:Pick<Mail,'subject'|'text'|'html'>,expires=Date.now()+86400_000){
 const id=randomUUID();
 const ctx=mailContext(id,to,message.subject);
 await trackMail(sql,id,to,message.subject);
 await sql.run('INSERT INTO mail_outbox(id,recipient,subject,body,html,next_at,expires_at) VALUES(?,?,?,?,?,?,?)',
  [id,to,message.subject,vault(sql).seal(ctx,message.text),message.html===undefined?null:vault(sql).seal(ctx+'/html',message.html),Date.now(),expires]);
 return id;
}
export async function readSmtp(sql:SQL):Promise<Stored|null>{
 const [row]=await sql.all<{value:string}>("SELECT value FROM service_settings WHERE key='smtp'");
 return row?JSON.parse(row.value):null;
}
export function mailService(root:string,origin:string,fallback:MailSetup['fallback']){
 async function key(create=false){
  const filename=path.join(root,'.smtp-key');
  if(create)try{await writeFile(filename,randomBytes(32),{flag:'wx',mode:0o600});}
  catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;}
  return readFile(filename);
 }
 async function accountLink(sql:SQL,userId:string,purpose:'verify'|'reset',reuse=false){
  return issueAccountLink(sql,userId,purpose,purpose==='verify'?await key(true):undefined,reuse);
 }
 async function save(sql:SQL,body:unknown){
  const {password,...config}=input.parse(body);
  const old=await readSmtp(sql);
  let secret='';
  if(config.username){
   if(password){
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',await key(true),iv);
    const encrypted=Buffer.concat([cipher.update(password,'utf8'),cipher.final()]);
    secret=Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64');
   }else if(old?.secret&&old.host===config.host&&old.tlsServerName===config.tlsServerName&&old.port===config.port&&old.username===config.username&&old.security===config.security){
    secret=old.secret;
   }else fail(422,'Enter the SMTP password for this server and username.');
  }else if(password)fail(422,'Enter the SMTP username or clear the password.');
  await sql.run("INSERT INTO service_settings(key,value) VALUES('smtp',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
   [JSON.stringify({...config,secret})]);
 }
 async function send(config:Stored,message:Mail,trace?:MailTrace){
  trace?.smtp(config.port,config.security,!!config.secret);
  let auth;
  if(config.secret){
   try{
    const bytes=Buffer.from(config.secret,'base64');
    const decipher=createDecipheriv('aes-256-gcm',await key(),bytes.subarray(0,12));
    decipher.setAuthTag(bytes.subarray(12,28));
    auth={user:config.username,pass:Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString()};
   }catch{
    throw Object.assign(new Error('Cannot open stored SMTP credentials.'),{code:'SMTP_SECRET'});
   }
  }
  const transport=createTransport({...(trace?{logger:trace.logger,transactionLog:true}:{}),host:config.host,port:config.port,secure:config.security==='tls',
   ...(config.tlsServerName?{tls:{servername:config.tlsServerName,rejectUnauthorized:true}}:{}),
   requireTLS:true,auth,connectionTimeout:10000,greetingTimeout:10000,socketTimeout:20000,
   disableFileAccess:true,disableUrlAccess:true});
  try{
   const result=await transport.sendMail({...message,from:{name:config.sender,address:config.from},to:{name:'',address:message.to}});
   return result.messageId;
  }finally{transport.close();}
 }
 async function setup(sql:SQL):Promise<MailSetup>{
  const config=await readSmtp(sql);
  const {secret,...settings}=config??{secret:''};
  const examples=templates(origin,'{{link}}');
  examples.invite=templates(origin,origin+'/#/invitations/{{id}}').invite;
  return {settings:config?settings as SmtpSettings:null,hasPassword:!!secret,fallback,previews:Object.values(examples)};
 }
 return {debug:mailDebugger(),save,send,setup,accountLink,available:async(sql:SQL)=>fallback!=='None'||!!(await readSmtp(sql))?.enabled,
  development:async(sql:SQL)=>fallback==='Development mailbox'&&!(await readSmtp(sql))?.enabled};
}
export type MailService=ReturnType<typeof mailService>;

export async function queueInvitation(sql:SQL,origin:string,id:string,to:string,name:string,role:string,expires:number){
 const url=`${origin}/#/invitations/${id}`;
 const message=templates(origin,url,name,role,7,expires).invite;
 const queued=await sql.all<{id:string;body:string}>('SELECT id,body FROM mail_outbox WHERE recipient=? AND subject=?',[to,message.subject]);
 for(const row of queued)if(vault(sql).open(mailContext(row.id,to,message.subject),row.body)===message.text)
  await sql.run('DELETE FROM mail_outbox WHERE id=?',[row.id]);
 const mailId=await queueMail(sql,to,message,Math.min(expires,Date.now()+86400_000));
 return {mailId,invitationUrl:url,expires};
}
