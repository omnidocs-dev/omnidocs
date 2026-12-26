export function cloudGitHint(input:string){
 let url:URL;
 try{url=new URL(input);}catch{return '';}
 const host=url.hostname.replace(/\.$/,'').replace(/^www\./,'');
 const service=host==='github.com'||host==='api.github.com'?'GitHub.com':host==='gitlab.com'?'GitLab.com':'';
 if(!service)return '';
 const match=host==='github.com'&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname.match(/^\/([\w.-]+\/[\w.-]+)\/?$/);
 const repo=match&&match[1].replace(/\.git$/i,'');
 return service+' is already available in Project → Integrations. Connect to '+service+', then choose Assign repositories'+(repo?' and search for '+repo:'')+'.';
}
