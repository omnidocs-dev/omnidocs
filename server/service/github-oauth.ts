import {createHash} from 'node:crypto';
import type {Express,RequestHandler} from 'express';
import {z} from 'zod';
import type {SQL} from './database.ts';
import {vault} from './secret-storage.ts';
import {fail,secret} from './security.ts';

const callback='/api/git/github/callback';
export function oauthReady(origin:string){
 return !!(process.env.OMNIDOCS_GITHUB_CLIENT_ID&&process.env.OMNIDOCS_GITHUB_CLIENT_SECRET&&
  (origin.startsWith('https://')||['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname)));
}
export function registerGitCallback(app:Express,limitRequest:RequestHandler){
 app.get(callback,limitRequest,(_req,res)=>res.type('html').send('<!doctype html><title>OmniDocs</title><p>Return to OmniDocs to check the connection.</p><script src="/api/git/github/return.js"></script>'));
 app.get('/api/git/github/return.js',limitRequest,(_req,res)=>res.type('application/javascript').send(`
  const params=new URLSearchParams(location.search);
  history.replaceState(null,'',location.pathname);
  const channel=new BroadcastChannel('omnidocs-github');
  channel.postMessage({state:params.get('state'),code:params.get('code')});
  channel.close();
  window.close();
 `));
}
export function startGitHub(sql:SQL,origin:string,context:string,privateRepos:boolean){
 if(!oauthReady(origin))fail(409,'GitHub OAuth is unavailable.');
 const state=secret(),verifier=secret(),client_id=process.env.OMNIDOCS_GITHUB_CLIENT_ID!;
 const params=new URLSearchParams({client_id,state,redirect_uri:origin+callback,code_challenge_method:'S256',
  code_challenge:createHash('sha256').update(verifier).digest('base64url')});
 if(privateRepos)params.set('scope','repo');
 const ticket=vault(sql).seal(context,JSON.stringify({state,verifier,client_id,origin,expires:Date.now()+600000}));
 return {state,ticket,url:'https://github.com/login/oauth/authorize?'+params};
}
export function finishGitHub(sql:SQL,origin:string,context:string,input:unknown,exchange=fetch){
 const {ticket,state,code}=z.object({ticket:z.string().max(4096),state:z.string().length(43),code:z.string().min(1).max(512)}).parse(input);
 let flow;
 try{flow=JSON.parse(vault(sql).open(context,ticket));}catch{fail(403,'Invalid GitHub authorization.');}
 if(!oauthReady(origin)||flow.state!==state||flow.origin!==origin||flow.client_id!==process.env.OMNIDOCS_GITHUB_CLIENT_ID||flow.expires<Date.now())fail(403,'Restart GitHub authorization.');
 return async()=>{
  try{
   const response=await exchange('https://github.com/login/oauth/access_token',{method:'POST',redirect:'error',
    signal:AbortSignal.timeout(15000),headers:{Accept:'application/json'},body:new URLSearchParams({
     client_id:flow.client_id,client_secret:process.env.OMNIDOCS_GITHUB_CLIENT_SECRET!,code,redirect_uri:origin+callback,code_verifier:flow.verifier
    })});
   if(!response.ok)throw Error();
   return z.object({access_token:z.string().min(8).max(512).regex(/^[!-~]+$/)}).parse(await response.json()).access_token;
  }catch{fail(502,'GitHub authorization failed. Try connecting again.');}
 };
}
