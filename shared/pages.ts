import type {JSONContent} from '@tiptap/core';

export type PageRole='owner'|'editor'|'commenter'|'viewer'|'none';
export type PagePolicy={inherit:boolean;rules:{email:string;role:Exclude<PageRole,'owner'>}[]};
export type PageItem={id:string;parent:string|null;title:string;version:number;role:PageRole;refs:string[];archived:boolean;policy?:PagePolicy};
export type PageTree={pages:PageItem[];rootRole:PageRole};
export type PageVersion={version:number;author:string;created:number;title:string};
export type Anchor={from:number;to:number;quote:string};
export type PageComment={id:string;author:string;created:number;version:number;body:string;resolved:number;anchor:Anchor|null;reply:string|null};
export type PageData={content:JSONContent;versions:PageVersion[];comments:PageComment[]};
export const pageBase=(space:string)=>'#/space/'+space+'/pages';
export const pageUrl=(space:string,id:string)=>pageBase(space)+'/'+id;
export const modelUrl=(space:string,kind:'entity'|'view',id:string)=>'#/space/'+space+'/'+kind+'/'+encodeURIComponent(id);
export const canWrite=(role:PageRole)=>role==='owner'||role==='editor';
