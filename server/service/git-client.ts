import {request} from 'node:https';
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import type {ProjectChoice} from '../../shared/code-index.ts';
export type GitRead=(url:string,token:string,signal:AbortSignal,ca?:string,bearer?:boolean)=>Promise<{data:unknown;next?:string}>;
export class GitError extends Error{}
export function servers(scope?:string){
 const list=z.array(z.object({provider:z.enum(['gitlab','github']).default('gitlab'),url:z.string().max(512),caFile:z.string().optional(),scope:z.string().uuid().optional()})).max(32);
 try{return list.parse([...JSON.parse(process.env.OMNIDOCS_GITLAB_SERVERS||'[]'),...JSON.parse(process.env.OMNIDOCS_GIT_SERVERS||'[]')]).filter(row=>!row.scope||row.scope===scope).map(row=>{
  const u=new URL(row.url);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error();
  return {...row,url:u.href.replace(/\/+$/,'')};
 });}catch{return [];}
}
// Only administrator-approved installation roots. Never follow redirects with credentials.
const httpsRead:GitRead=async(url,token,signal,caFile,bearer)=>{
 const ca=caFile?await readFile(caFile):undefined;
 return new Promise((resolve,reject)=>{
  const req=request(url,{signal,agent:false,ca,rejectUnauthorized:true,headers:{...(bearer?{Authorization:'Bearer '+token,'User-Agent':'OmniDocs'}:{'PRIVATE-TOKEN':token}),Accept:'application/json'}},res=>{
   res.on('error',reject);
   if(res.statusCode!==200){
    reject(new GitError('Git HTTP '+res.statusCode+'. Check access, project and ref.'));res.destroy();return;
   }
   let bytes=0;const chunks:Buffer[]=[];
   res.on('data',(b:Buffer)=>{bytes+=b.length;if(bytes>4000000)res.destroy(new GitError('Git response too large.'));else chunks.push(b);});
   res.on('end',()=>{try{resolve({data:JSON.parse(Buffer.concat(chunks).toString()),next:res.headers['x-next-page']?.toString()});}catch{reject(new GitError('Invalid Git response.'));}});
  });
  req.on('error',reject);req.end();
 });
};
const project=z.object({id:z.number().int().positive(),path_with_namespace:z.string().min(1).max(512),web_url:z.string().max(1024),default_branch:z.string().nullable().optional()});
const sha=z.string().regex(/^[0-9a-f]{40,64}$/i);
export function gitClient(server:string,token:string,read:GitRead=httpsRead,signal=AbortSignal.timeout(180000),scope?:string|{url:string;provider:string;caFile?:undefined}){
 if(server===github)return githubClient(token,read,signal);
 const config=server==='https://gitlab.com'?{url:server,provider:'gitlab',caFile:undefined}:typeof scope==='object'?(scope.url===server?scope:undefined):servers(scope).find(s=>s.url===server);
 if(!config)throw new GitError('Git installation not enabled by administrator.');
 const {url,caFile}=config;
 if(config.provider==='github')return githubClient(token,read,signal,url,caFile);
 async function get(path:string,params:Record<string,string>={}){
  const suffix=new URLSearchParams(params).toString();
  return read(url+'/api/v4/'+path+(suffix?'?'+suffix:''),token,AbortSignal.any([signal,AbortSignal.timeout(15000)]),caFile);
 }
 function choice(row:z.infer<typeof project>):ProjectChoice{
  if(!row.web_url.startsWith(url+'/')||/[?#\\\s]/.test(row.web_url)||new URL(row.web_url).href!==row.web_url)throw new GitError('Unexpected project URL. Check GitLab external URL.');
  return {id:row.id,path:row.path_with_namespace,url:row.web_url,branch:row.default_branch??''};
 }
 return {
  async browse(search:string,page:number){
   const {data,next}=await get('projects',{membership:'true',simple:'true',per_page:'40',page:String(page),search});
   const items=z.array(project).parse(data).map(choice);
   return {items,more:next===undefined?items.length===40:!!next};
  },
  async project(id:number){const p=choice(project.parse((await get('projects/'+id)).data));if(p.id!==id)throw new GitError('Project mismatch.');return p;},
  async head(id:number,ref:string){return z.object({id:sha}).parse((await get('projects/'+id+'/repository/commits/'+encodeURIComponent(ref))).data).id;},
  async tree(id:number,ref:string,path:string){
   const result:{path:string;id:string;link?:boolean}[]=[];
   for(let page=1;page<=300;page++){
    const {data,next}=await get('projects/'+id+'/repository/tree',{recursive:'true',ref,per_page:'100',page:String(page),...(path?{path}:{})});
    const rows=z.array(z.object({path:z.string().min(1).max(1024),id:sha,type:z.string(),mode:z.string().optional()})).parse(data);
    result.push(...rows.filter(r=>r.type==='blob'||r.type==='commit').map(r=>({path:r.path,id:r.id,link:r.mode==='120000'||r.type==='commit'})));
    if(next===''||!rows.length||next===undefined&&rows.length<100)return result;
    if(next&&Number(next)!==page+1)throw new GitError('Invalid tree pagination.');
   }
   throw new GitError('More than 30,000 tree entries. Narrow the root directory.');
  },
  async blob(id:number,hash:string):Promise<string>{return (await this.bytes(id,hash)).toString('utf8');},
  async bytes(id:number,hash:string){
   const data=z.object({encoding:z.literal('base64'),content:z.string().max(3000000)}).parse((await get('projects/'+id+'/repository/blobs/'+sha.parse(hash))).data);
   return Buffer.from(data.content,'base64');
  }
 };
}

export const github='https://github.com';
function githubClient(token:string,read:GitRead,signal:AbortSignal,server=github,caFile?:string){
 const names=new Map<number,string>();
 async function get(path:string){
  return (await read((server===github?'https://api.github.com/':server+'/api/v3/')+path,token,AbortSignal.any([signal,AbortSignal.timeout(15000)]),caFile,true)).data;
 }
 const repo=z.object({id:z.number().int().positive(),full_name:z.string().regex(/^[\w.-]+\/[\w.-]+$/).refine(n=>!n.split('/').some(v=>v==='.'||v==='..')),default_branch:z.string().nullish()});
 function choice(r:z.infer<typeof repo>):ProjectChoice{
  names.set(r.id,r.full_name);
  return {id:r.id,path:r.full_name,provider:'github',url:server+'/'+r.full_name,branch:r.default_branch??''};
 }
 async function project(id:number){
  const r=repo.parse(await get('repositories/'+id));
  if(r.id!==id)throw new GitError('Repository mismatch.');
  return choice(r);
 }
 async function endpoint(id:number){
  if(!names.has(id))await project(id);
  return 'repos/'+names.get(id)+'/';
 }
 return {
  project,
  async browse(search:string,page:number){
   const term=search.trim();
   if(term.includes('/')||term.includes('://')){
    const root=server+'/';
    const path=(term.startsWith(root)?term.slice(root.length):term).replace(/\/$/,'').replace(/\.git$/i,'');
    if(!/^[\w.-]+\/[\w.-]+$/.test(path)||path.split('/').some(part=>part==='.'||part==='..'))
     throw new GitError('Use owner/repository or a repository URL from '+server+' without credentials or extra paths.');
    const result=repo.parse(await get('repos/'+path));
    if(result.full_name.toLowerCase()!==path.toLowerCase())throw new GitError('Repository mismatch.');
    return {items:[choice(result)],more:false};
   }
   const rows=z.array(repo).parse(await get('user/repos?per_page=40&sort=full_name&page='+page));
   return {items:rows.map(choice).filter(r=>r.path.toLowerCase().includes(search.trim().toLowerCase())),more:rows.length===40};
  },
  async head(id:number,ref:string){
   return z.object({sha}).parse(await get(await endpoint(id)+'commits/'+encodeURIComponent(ref))).sha;
  },
  async tree(id:number,ref:string,path:string){
   const data=z.object({truncated:z.boolean(),tree:z.array(z.object({path:z.string().min(1).max(1024),sha,type:z.string(),mode:z.string()}))})
    .parse(await get(await endpoint(id)+'git/trees/'+sha.parse(ref)+'?recursive=1'));
   if(data.truncated)throw new GitError('GitHub returned an incomplete repository tree.');
   return data.tree.filter(r=>(r.type==='blob'||r.type==='commit')&&(!path||path==='.'||r.path.startsWith(path+'/'))).map(r=>({path:r.path,id:r.sha,link:r.mode==='120000'||r.type==='commit'}));
  },
  async blob(id:number,hash:string):Promise<string>{return (await this.bytes(id,hash)).toString('utf8');},
  async bytes(id:number,hash:string){
   const data=z.object({encoding:z.literal('base64'),content:z.string().max(3000000)}).parse(await get(await endpoint(id)+'git/blobs/'+sha.parse(hash)));
   return Buffer.from(data.content,'base64');
  }
 };
}
