import {qualified,tableSchema,type Extractor,type Source} from './domain.ts';
import {sql} from './adapters/sql.ts';
import {prisma} from './adapters/prisma.ts';

export const extractors:readonly Extractor[]=[sql,prisma];
export function analyze(adapter:Extractor,files:Source[]){
 if(!files.length||files.length>20||files.reduce((sum,f)=>sum+f.text.length,0)>1000000)
  throw Error('Select 1–20 files up to 1 MB in total.');
 const result=adapter.extract(files);
 const names=new Set<string>();
 const tables=result.tables.map(raw=>{
  const table=tableSchema.safeParse(raw);
  if(!table.success)throw Error('Check columns and identifiers in '+raw.source.path+' at line '+raw.source.line);
  const name=qualified(table.data);
  if(names.has(name))throw Error('Duplicate declaration for '+name+'. Select one source.');
  names.add(name);
  return table.data;
 });
 if(!tables.length)throw Error('No supported declarations found. Check the files and format.');
 return {tables,warnings:result.warnings};
}
