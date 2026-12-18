export type GitTarget={url:string;ref?:string;kind?:'file'|'directory';path?:string;start?:number;end?:number;merge?:string};
export const inlineGitLab='gitlab-inline';
export function parseGitLab(input:string):GitTarget{
 const raw=input.trim();
 const url=URL.parse(raw);
 if(!url||url.protocol!=='https:'||url.username||url.password||url.search||/[\x00-\x20\\]/.test(raw)||raw.includes('?'))
  throw Error('Use an HTTPS GitLab web URL without credentials or query parameters.');
 if(/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(raw))throw Error('Remove relative path segments.');
 const [base,action,...extra]=url.pathname.replace(/\/+$/,'').split('/-/');
 const project=base.replace(/\.git$/i,'');
 if(extra.length||project.split('/').length<3||project.slice(1).split('/').some(v=>!v||/%(?:2f|5c|00)/i.test(v)))throw Error('Include the group and project, for example /platform/orders.');
 const target:GitTarget={url:url.origin+project};
 if(!action&&!url.hash)return target;
 const [type,rawRef,...parts]=(action??'').split('/');
 if(!rawRef)throw Error('Paste a project, file, directory, commit or merge request URL.');
 if(type==='merge_requests'&&/^\d+$/.test(rawRef)&&!parts.length&&!url.hash)return {...target,merge:target.url+'/-/'+action};
 const ref=decodeURIComponent(rawRef);
 if(type==='commit'&&!parts.length&&!url.hash)return {...target,ref};
 if(!['blob','tree'].includes(type)||type==='blob'&&!parts.length)throw Error('Unsupported GitLab page. Use the project or file URL.');
 const range=url.hash.match(/^#L([1-9]\d*)(?:-L?([1-9]\d*))?$/);
 if(url.hash&&(!range||type!=='blob'))throw Error('Use a line anchor like #L12-28.');
 const path=parts.map(decodeURIComponent).join('/')||'.';
 return {...target,ref,path,kind:type==='tree'?'directory':'file',start:range?Number(range[1]):undefined,end:range?.[2]?Number(range[2]):undefined};
}
export function projectProblem(value:string){
 try{
  const target=parseGitLab(value);
  if(target.ref||target.merge)return 'Use the project root here. Paste a full GitLab link to fill the target fields.';
 }catch(e){return (e as Error).message;}
}
export function targetProblem(path:string,ref:string,start?:number,end?:number,directory=false){
 if(!ref.trim()||/[\x00-\x20\\?#]/.test(ref)||ref.split('/').some(v=>!v||v==='.'||v==='..'))return 'Enter a branch, tag or commit without spaces or relative segments.';
 if(!(directory&&path==='.')&&(!path.trim()||/[\x00-\x1f\\]/.test(path)||path.split('/').some(v=>!v||v==='.'||v==='..')))return 'Use a project-relative path like internal/orders/handler.go.';
 if(start!==undefined&&(!Number.isSafeInteger(start)||start<1)||end!==undefined&&(!start||!Number.isSafeInteger(end)||end<start))return 'Check the start and end line numbers.';
}
