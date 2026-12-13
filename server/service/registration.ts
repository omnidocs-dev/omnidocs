import {createHmac} from 'node:crypto';
import type {RegistrationMode} from '../../shared/registration.ts';
import type {SQL} from './database.ts';
import {digest,secret} from './security.ts';

export const registrationSchema=[
 'CREATE TABLE IF NOT EXISTS service_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS local_accounts (user_id TEXT PRIMARY KEY REFERENCES users(id))',
];

export async function registrationMode(sql:SQL,local:boolean,emailAvailable:boolean):Promise<RegistrationMode>{
 const [setting]=await sql.all<{value:string}>("SELECT value FROM service_settings WHERE key='registration_mode'");
 if(setting?.value==='automatic'&&local)return 'automatic';
 return setting?.value==='manual'||!emailAvailable?'manual':'email';
}

// Reconstruct only a still-valid verification link. Reset tokens remain random and single use.
export async function issueAccountLink(sql:SQL,userId:string,purpose:'verify'|'reset',key?:Buffer,reuse=false){
 const verificationToken=(expires:number)=>createHmac('sha256',key!).update(`verify:${userId}:${expires}`).digest('base64url');
 if(reuse&&purpose==='verify'&&key){
  const [active]=await sql.all<{hash:string;expires:number|string}>(
   "SELECT hash,expires FROM auth_tokens WHERE user_id=? AND purpose='verify' AND expires>?",[userId,Date.now()]);
  if(active){
   const expires=Number(active.expires),token=verificationToken(expires);
   if(digest(token)===active.hash)return {token,expires,reused:true};
  }
 }
 const expires=Date.now()+(purpose==='verify'?86400_000:3600_000);
 const token=purpose==='verify'&&key?verificationToken(expires):secret();
 await sql.run('DELETE FROM auth_tokens WHERE user_id=? AND purpose=?',[userId,purpose]);
 await sql.run('INSERT INTO auth_tokens(hash,user_id,purpose,expires) VALUES(?,?,?,?)',[digest(token),userId,purpose,expires]);
 return {token,expires,reused:false};
}
