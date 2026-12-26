import {z} from 'zod';

const identifier=z.string().regex(/^[\p{L}\p{N}_$-]{1,128}$/u);
const line=z.string().trim().min(1).max(4000).regex(/^[^\r\n\0]+$/);
export const tableSchema=z.object({
 name:identifier,schema:identifier.optional(),
 columns:z.array(z.object({name:identifier,definition:line})).min(1).max(512),
 constraints:z.array(line).max(512),
 references:z.array(z.object({column:identifier,target:identifier,schema:identifier.optional(),key:identifier})).max(512),
 source:z.object({path:line,line:z.number().int().positive(),adapter:identifier})
}).superRefine((table,ctx)=>{
 const columns=new Set(table.columns.map(c=>c.name));
 if(columns.size!==table.columns.length||table.references.some(r=>!columns.has(r.column)))
  ctx.addIssue({code:'custom',message:'Duplicate or missing column in '+table.name});
});
export type Table=z.infer<typeof tableSchema>;
export type Source={path:string;text:string};
export type Analysis={tables:Table[];warnings:string[]};
export interface Extractor {
 id:string;
 title:string;
 accepts:(path:string)=>boolean;
 extract:(files:Source[])=>Analysis;
}
export function qualified(t:{schema?:string;name:string}){
 return [t.schema,t.name].filter(Boolean).join('.');
}
