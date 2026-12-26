import {createHash} from 'node:crypto';
import {z} from 'zod';
import {tableMeta,dictionary,entryUrl,recordInput,type Entry} from '../../shared/engineering.ts';
import {sourceKey} from '../../shared/source-identity.ts';

const strings=z.array(z.string());
const stored=recordInput.safeExtend({
 tableMeta:tableMeta.optional(),id:z.uuid(),author:z.string(),updated:z.number(),versions:strings,
 names:strings.optional(),hashes:z.array(z.string().regex(/^[a-f0-9]{64}$/)).optional(),
 pageGuards:strings.optional(),snapshot:z.record(z.string(),z.string()).optional(),
 activity:z.array(z.object({at:z.number(),by:z.string(),status:z.string(),version:z.string()})).optional(),
 sync:z.object({checked:z.number(),failed:z.boolean()}).optional()
});
type Row=Record<string,string>;
function verify(entry:Entry,raw:unknown){
 const content=z.record(z.string(),z.string()).parse(raw);
 if(Object.keys(content).length!==entry.links.length)throw Error();
 entry.links.forEach((key,i)=>{
  if(!Object.hasOwn(content,key))throw Error();
  if(entry.hashes&&createHash('sha256').update(content[key]).digest('hex')!==entry.hashes[i])throw Error();
 });
}

// Keep only metadata in memory. Snapshot rows may each contain several MiB.
export function engineeringAudit(errors:string[],warnings:string[]){
 const records=new Map<string,Entry>(),expected=new Set<string>(),personal:Row[]=[];
 function read(table:string,row:Row){
  const key=entryUrl(row.space,row.id);
  if(table==='engineering_records'){
   const {snapshot,...e}=stored.parse(JSON.parse(row.payload));
   if(e.id!==row.id||e.revision!==Number(row.revision)||e.revision<1||
      [e.versions,e.names,e.hashes].some(a=>a&&a.length!==e.links.length))throw Error();
   if(e.kind==='release'){
    if(snapshot)verify(e,snapshot);
    else if(e.hashes){
     if(!e.pageGuards||!e.names)throw Error();
     expected.add(key);
    }
    else if(e.pageGuards)throw Error();
    else warnings.push('Legacy release without snapshot '+key);
   }else if(snapshot||e.hashes)throw Error();
   records.set(key,e);
  }
  if(table==='engineering_wire_versions'){
   const v=stored.parse(JSON.parse(row.payload));
   if(v.kind!=='wireframe'||v.id!==row.id||v.revision!==Number(row.revision)||records.get(key)?.kind!=='wireframe')throw Error();
  }
  if(table==='engineering_snapshots'){
   const e=records.get(key);
   if(!e||!expected.delete(key))throw Error();
   verify(e,JSON.parse(row.content));
  }
  if(table==='engineering_personal'){
   if(!/^(favorite|legacy|done(?::[a-f0-9-]{36})?)$/.test(row.action))throw Error();
   personal.push(row);
  }
 }
 function finish(sources:Set<string>){
  for(const key of expected)errors.push('Missing release snapshot '+key);
  const known=(url:string)=>records.has(url)||sources.has(sourceKey(url))||url.startsWith('https://');
  const pending=new Map<string,number>(),children=new Map<string,string[]>(),ready:string[]=[];
  for(const [key,e] of records){
   const prefix=key.split('/knowledge/work/')[0]+'/';
   if(e.kind==='table'){
    const tables=e.links.flatMap(l=>{const t=records.get(l);return t?.kind==='table'?[t]:[];});
    if(dictionary(e,tables).relations.some(r=>!r.target))warnings.push('Unresolved table reference '+key);
   }
   let count=0;
   for(const link of [...e.links,...e.pageGuards??[]]){
    if(!link.startsWith(prefix)&&!link.startsWith('https://'))errors.push('Invalid source scope '+key);
    else if(!known(link))warnings.push('Unresolved engineering source '+key);
    if(records.has(link)){
     count++;
     if(!children.has(link))children.set(link,[]);
     children.get(link)!.push(key);
    }
   }
   pending.set(key,count);
   if(!count)ready.push(key);
  }
  for(const key of ready)for(const child of children.get(key)??[]){
   const left=pending.get(child)!-1;
   pending.set(child,left);
   if(!left)ready.push(child);
  }
  if(ready.length!==records.size)errors.push('Cyclic engineering references');
  for(const row of personal){
   const path=records.get(entryUrl(row.space,row.action.slice(5)));
   if(!known(row.target)||row.action.startsWith('done:')&&(path?.kind!=='path'||!path.links.some(l=>sourceKey(l)===sourceKey(row.target))))
    warnings.push('Unresolved personal engineering source');
  }
 }
 return {read,finish};
}
