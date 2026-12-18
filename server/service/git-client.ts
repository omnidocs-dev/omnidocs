import {request} from 'node:https';
import {readFile} from 'node:fs/promises';
import {z} from 'zod';
import type {ProjectChoice} from '../../shared/code-index.ts';
export type GitRead=(url:string,token:string,signal:AbortSignal,ca?:string)=>Promise<{data:unknown;next?:string}>;
export class GitError extends Error{}
export function servers(){
 const list=z.array(z.object({url:z.string().max(512),caFile:z.string().optional()})).max(32);
 try{return list.parse(JSON.parse(process.env.OMNIDOCS_GITLAB_SERVERS||'[]')).map(row=>{
  const u=new URL(row.url);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error();
  return {...row,url:u.href.replace(/\/+$/,'')};
 });}catch{return [];}
}
// Only administrator-approved installation roots. Never follow redirects with credentials.
const httpsRead:GitRead=async(url,token,signal,caFile)=>{
 const ca=caFile?await readFile(caFile):undefined;
 return new Promise((resolve,reject)=>{
  const req=request(url,{signal,agent:false,ca,rejectUnauthorized:true,headers:{'PRIVATE-TOKEN':token,Accept:'application/json'}},res=>{
   res.on('error',reject);
   if(res.statusCode!==200){
    reject(new GitError('GitLab HTTP '+res.statusCode+'. Check access, project and ref.'));res.destroy();return;
   }
   let bytes=0;const chunks:Buffer[]=[];
   res.on('data',(b:Buffer)=>{bytes+=b.length;if(bytes>4000000)res.destroy(new GitError('GitLab response too large.'));else chunks.push(b);});
   res.on('end',()=>{try{resolve({data:JSON.parse(Buffer.concat(chunks).toString()),next:res.headers['x-next-page']?.toString()});}catch{reject(new GitError('Invalid GitLab response.'));}});
  });
  req.on('error',reject);req.end();
 });
};
const project=z.object({id:z.number().int().positive(),path_with_namespace:z.string().min(1).max(512),web_url:z.string().max(1024),default_branch:z.string().nullable().optional()});
const sha=z.string().regex(/^[0-9a-f]{40,64}$/i);
export function gitClient(server:string,token:string,read:GitRead=httpsRead,signal=AbortSignal.timeout(180000)){
 const config=servers().find(s=>s.url===server);
 if(!config)throw new GitError('GitLab installation not enabled by administrator.');
 const {url,caFile}=config;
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
   const result:{path:string;id:string}[]=[];
   for(let page=1;page<=300;page++){
    const {data,next}=await get('projects/'+id+'/repository/tree',{recursive:'true',ref,per_page:'100',page:String(page),...(path?{path}:{})});
    const rows=z.array(z.object({path:z.string().min(1).max(1024),id:sha,type:z.string(),mode:z.string().optional()})).parse(data);
    result.push(...rows.filter(r=>r.type==='blob'&&r.mode!=='120000'));
    if(next===''||!rows.length||next===undefined&&rows.length<100)return result;
    if(next&&Number(next)!==page+1)throw new GitError('Invalid tree pagination.');
   }
   throw new GitError('More than 30,000 tree entries. Narrow the root directory.');
  },
  async blob(id:number,hash:string){
   const data=z.object({encoding:z.literal('base64'),content:z.string().max(3000000)}).parse((await get('projects/'+id+'/repository/blobs/'+sha.parse(hash))).data);
   return Buffer.from(data.content,'base64').toString('utf8');
  }
 };
}
