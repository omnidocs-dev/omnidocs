import {Step} from '@tiptap/pm/transform';
import type {Schema} from '@tiptap/pm/model';
import {z} from 'zod';
import type {SQL} from './database.ts';
import {fail} from './security.ts';

export const liveSchema=[
 'CREATE TABLE IF NOT EXISTS wiki_live (page TEXT PRIMARY KEY REFERENCES wiki_pages(id),seq INTEGER NOT NULL,content TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS wiki_steps (page TEXT NOT NULL REFERENCES wiki_pages(id),seq INTEGER NOT NULL,client TEXT NOT NULL,steps TEXT NOT NULL,PRIMARY KEY(page,seq))',
];
type Snapshot={seq:number;content:string};
export async function snapshot(sql:SQL,id:string){
 const [row]=await sql.all<Snapshot>('SELECT seq,content FROM wiki_live WHERE page=?',[id]);
 return row;
}
export async function updates(sql:SQL,id:string,from:number){
 const rows=await sql.all<{client:string;steps:string}>('SELECT client,steps FROM wiki_steps WHERE page=? AND seq>=? ORDER BY seq LIMIT 20',[id,from]);
 return rows.map(row=>({client:row.client,steps:JSON.parse(row.steps)}));
}
export async function acceptSteps(sql:SQL,id:string,input:unknown,schema:Schema,original:()=>Promise<unknown>,validate:(doc:unknown)=>string){
 const {client,steps,from}=z.object({client:z.string().uuid(),steps:z.array(z.record(z.string(),z.unknown())).min(1).max(500),from:z.number().int().nonnegative()}).parse(input);
 const current=await snapshot(sql,id);
 if(from>(current?.seq??0))fail(409,'Reload this shared draft.');
 if(from===(current?.seq??0)){
  let doc=schema.nodeFromJSON(current?JSON.parse(current.content):await original());
  const batch=[];
  try{
   for(const value of steps){
    const step=Step.fromJSON(schema,value);
    const result=step.apply(doc);
    if(!result.doc)throw Error();
    doc=result.doc;
    batch.push(step.toJSON());
   }
  }catch{fail(422,'Unable to merge these changes. Copy your edits before reloading.');}
  const content=validate(doc.toJSON());
  if(Buffer.byteLength(content)>1950000)fail(422,'Shared page exceeds the page size limit.');
  await sql.run('INSERT INTO wiki_live(page,seq,content) VALUES(?,?,?) ON CONFLICT(page) DO UPDATE SET seq=excluded.seq,content=excluded.content',[id,from+steps.length,content]);
  await sql.run('INSERT INTO wiki_steps(page,seq,client,steps) VALUES(?,?,?,?)',[id,from,client,JSON.stringify(batch)]);
 }
 return updates(sql,id,from);
}
