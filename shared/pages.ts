import type {JSONContent} from '@tiptap/core';

export type PageRole='owner'|'editor'|'commenter'|'viewer'|'none';
export type PagePolicy={inherit:boolean;rules:{email:string;role:Exclude<PageRole,'owner'>}[]};
export type PageItem={updated:number;id:string;parent:string|null;title:string;version:number;role:PageRole;refs:string[];archived:boolean;policy?:PagePolicy};
export type PageTree={pages:PageItem[];rootRole:PageRole};
export type PageVersion={pinned?:boolean;version:number;author:string;created:number;title:string};
export type Anchor={from:number;to:number;quote:string};
export type PageComment={id:string;author:string;created:number;version:number;body:string;resolved:number;anchor:Anchor|null;reply:string|null};
export type PageData={watching:boolean;content:JSONContent;versions:PageVersion[];comments:PageComment[]};
export const pageBase=(space:string)=>'#/space/'+space+'/pages';
export const pageUrl=(space:string,id:string)=>pageBase(space)+'/'+id;
export const operationUrl=(space:string,id:string,heading:string,index:number,row?:number)=>pageUrl(space,id)+'/operation/'+encodeURIComponent(heading)+'/'+index+(row===undefined?'':'/'+row);
export const modelUrl=(space:string,kind:'entity'|'view'|'relation',id:string)=>'#/space/'+space+'/'+kind+'/'+encodeURIComponent(id);
export const canWrite=(role:PageRole)=>role==='owner'||role==='editor';

export type PageMember={id:string;name:string};
export type PageDraft={revision:string;base:number;updated:number;content:JSONContent};
export type PageNotice={id:string;space:string;page:string;title:string;actor:string;kind:'code'|'review'|'due'|'changes'|'approved'|'mention'|'comment'|'update'|'reply';created:number;seen:number;thread:string|null};
export const draftKey=(page?:string,parent?:string|null)=>page??'new-'+(parent??'root');
