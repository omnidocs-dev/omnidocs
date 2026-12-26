import {z} from 'zod';
import type {Request} from 'express';
import type {SQL} from './database.ts';
import {requireAccess,fail,type User} from './security.ts';
import {vault} from './secret-storage.ts';

export type IntegrationRoute=(method:'get'|'post',url:string,handler:(ctx:{req:Request;sql:SQL;user?:User})=>Promise<{body?:unknown;afterCommit?:()=>Promise<void>}>)=>void;
export type Connection={id:string;scope:string;kind:string;settings:string;secret:string};
export async function owner(sql:SQL,user:User|undefined,id:string,kind:'organization'|'project'){
 await requireAccess(sql,user,z.string().uuid().parse(id),'owner');
 if(!(await sql.all('SELECT 1 FROM resources WHERE id=? AND kind=?',[id,kind])).length)fail(404,'Scope unavailable.');
}
export async function connection(sql:SQL,scope:string,id:string,kind:string){
 return (await sql.all<Connection>('SELECT * FROM integration_connections WHERE scope=? AND id=? AND kind=?',[scope,id,kind]))[0];
}
export {saveConnection} from './secret-storage.ts';
export function credential(sql:SQL,row:Connection){
 const data=JSON.parse(vault(sql).open('integration_connections:'+row.id,row.secret));
 if(data.scope!==row.scope||data.kind!==row.kind||data.settings!==row.settings)fail(409,'Reconnect this integration.');
 return data.value as string;
}
// Egress policy only. A deployment may limit an approved endpoint to a single tenant.
export function approved(scope:string,url:string){
 try{
  const hosts=z.array(z.object({url:z.string(),scope:z.string().optional()})).parse(JSON.parse(process.env.OMNIDOCS_INTEGRATION_HOSTS||'[]'));
  return hosts.some(h=>(!h.scope||h.scope===scope)&&h.url.replace(/\/+$/,'')===url);
 }catch{return false;}
}
