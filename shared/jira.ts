export type JiraSettings={enabled:boolean;site:string};
export type JiraAccount=JiraSettings&{name?:string};
export type JiraIssue={key:string;summary:string;status:string;assignee:string|null;type:string};
export const jiraKey=/^[A-Z][A-Z0-9_]{0,62}-[1-9][0-9]{0,14}$/;
export function jiraSite(raw:string){
 const url=URL.parse(raw);
 if(!url||url.protocol!=='https:'||url.username||url.password||/[?#\\\s]/.test(raw)||!/^\/[a-zA-Z0-9._~\/-]*$/.test(url.pathname))return '';
 return url.origin+url.pathname.replace(/\/+$/,'');
}
export function issueKey(value:string,site:string){
 const input=value.trim();
 const key=(input.startsWith(site+'/browse/')?input.slice(site.length+8).split(/[?#]/)[0]:input).toUpperCase();
 return jiraKey.test(key)?key:'';
}
