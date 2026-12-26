import {readFile,writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {connectDatabase,migrations} from './service/database.ts';
import {guardedUpgrade,inspectStorage} from './service/compatibility.ts';
import {apiOperations} from '../shared/reference.ts';

const [phase,root]=process.argv.slice(2);
if(!['convert','verify'].includes(phase)||!/^\/tmp\/omni-backup\.[a-zA-Z0-9]+$/.test(root))throw Error('Use migrate-backup');
const db=await connectDatabase('','postgres://compat@localhost/'+phase,root+'/.s.PGSQL.5432');
try{
 const inspect=()=>db.transaction(sql=>inspectStorage(sql,'postgres',root),'read');
 const report=await inspect();
 if(!report.hashes.users||report.errors.length)throw Error('Invalid source database');
 const manifest=root+'/manifest.json';
 if(phase==='convert'){
  const migrated=await guardedUpgrade(db,root);
  await writeFile(manifest,JSON.stringify(migrated));
 }else{
  if(!isDeepStrictEqual(report,JSON.parse(await readFile(manifest,'utf8')))||report.migration!==migrations.at(-1)?.id)
   throw Error('Restored database differs from converted database');
  const summary=await db.transaction(async sql=>{
   const docs=await sql.all<{content:string}>('SELECT v.content FROM wiki_versions v JOIN wiki_pages p ON p.id=v.page AND p.version=v.version');
   return docs.map(r=>JSON.parse(r.content)).filter(d=>d.content?.[1]?.attrs?.category==='API reference').map(d=>apiOperations(d,'').length);
  },'read');
  console.error(JSON.stringify({migration:report.migration,counts:report.counts,warnings:report.warnings.length,apiPages:summary.length,operations:summary.reduce((a,b)=>a+b,0)}));
 }
}finally{await db.close();}
