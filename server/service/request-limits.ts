import type {RequestHandler} from 'express';
import type {Database} from './database.ts';
import {rateLimit,ServiceError} from './security.ts';

// Per minute, in addition to account, login, mail and integration quotas.
export function routeBudget(method:string,path:string){
 const read=method==='GET';
 if(path==='/api/health')return 600;
 if(path.includes('/hooks/'))return 120;
 if(path.endsWith('/captcha')||path.includes('/auth/zitadel/'))return 30;
 if(path.endsWith('/login')||path.includes('/mfa/'))return 20;
 if(/\/auth\/(forgot|reset|register|verify|resend|change-password)$/.test(path))return 12;
 if(path.startsWith('/admin/api/'))return read?120:30;
 if(path.endsWith('/live')||path==='/api/activity/pulse')return 600;
 if(path.endsWith('/workspace/export')||path.endsWith('/import'))return 10;
 if(!read&&path.endsWith('assistant'))return 10;
 if(!read&&/\/(invitations|shares|sources|git|jira|sso|preview)$/.test(path))return 20;
 if(path.endsWith('/search')||path.endsWith('/code-index'))return read?90:30;
 if(path.endsWith('/workspace')||path.endsWith('/history'))return read?120:30;
 if(path.endsWith('/edits')||path.endsWith('/save'))return 90;
 return read?240:60;
}

function requestKey(method:string,path:string){
 const verb=method==='HEAD'?'GET':method;
 return {key:verb+':'+path,limit:routeBudget(verb,path)};
}

export function serviceLimiter(db:Database):RequestHandler{
 return async function enforceRouteLimit(req,res,next){
  req.app.locals.shield?.watch(req,res);
  // Express supplies the registered template. Exclude path parameter values, tokens and query strings.
  const path=String(req.route.path);
  const {key,limit}=requestKey(req.method,path);
  const shared=/^\/api\/(spaces|projects|organizations|resources|wiki|activity)\//.test(path);
  try{
   await db.transaction(sql=>rateLimit(sql,'route:ip:'+key+':'+req.ip,shared?limit*5:limit,60000),'independent');
  }catch(error){
   if(error instanceof ServiceError&&error.status===429){
    res.set('Retry-After',String(error.retryAfter??60)).status(429).json({error:error.message});
   }else res.status(503).json({error:'Request limit service unavailable.'});
   return;
  }
  res.locals.shieldLimiter=true;
  if((req.method==='GET'||req.method==='HEAD')&&res.locals.checkShield&&!res.locals.checkShield()){
   res.status(422).json({error:'Request does not match the API policy.'});return;
  }
  next();
 };
}

// Local Studio is one loopback process with no service database.
export function localLimiter():RequestHandler{
 const buckets=new Map<string,{count:number;until:number}>();
 return (req,res,next)=>{
  const {key,limit}=requestKey(req.method,String(req.route.path));
  const now=Date.now();
  let bucket=buckets.get(key);
  if(!bucket||bucket.until<=now){
   bucket={count:0,until:now+60000};
   buckets.set(key,bucket);
  }
  if(++bucket.count>limit){
   res.set('Retry-After',String(Math.ceil((bucket.until-now)/1000))).status(429).json({error:'Too many requests.'});
   return;
  }
  next();
 };
}
