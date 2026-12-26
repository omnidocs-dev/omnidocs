import {readSecretFiles} from './service/secret-files.ts';
readSecretFiles(process.env);
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {connectDatabase,serviceDatabaseURL,type SQL} from './service/database.ts';
import {inspectStorage} from './service/compatibility.ts';

async function run(){
 const root=path.resolve(process.env.OMNIDOCS_SERVICE_DATA||'.service-data');
 const url=serviceDatabaseURL(process.env);
 if(url){
  const db=await connectDatabase('',url);
  try{return await db.transaction(sql=>inspectStorage(sql,'postgres',root),'read');}
  finally{await db.close();}
 }
 // Do not call connectDatabase for SQLite: normal startup enables WAL and creates missing files.
 const db=new DatabaseSync(path.join(root,'metadata.sqlite'),{readOnly:true});
 try{
  db.exec('PRAGMA query_only=ON; BEGIN');
  const sql:SQL={all:async(text,args=[])=>db.prepare(text).all(...args as (string|number)[]) as never,
   run:async()=>{throw Error('Read only');}};
  return await inspectStorage(sql,'sqlite',root);
 }finally{db.close();}
}
try{
 const report=await run();
 if(!Object.keys(report.hashes).length)report.errors.push('No OmniDocs storage found. Check the selected database.');
 const args=process.argv.slice(2);
 if(args.length){
  if(args.length!==2||args[0]!=='--compare')throw Error('Invalid arguments');
  const before=JSON.parse(await readFile(args[1],'utf8'));
  if(before.errors.length||!isDeepStrictEqual(before.hashes,report.hashes)||!isDeepStrictEqual(before.warnings,report.warnings))
   report.errors.push('Stored data or compatibility findings differ from the baseline.');
 }
 console.log(JSON.stringify(report,null,2));
 if(report.errors.length)process.exitCode=1;
}catch(error){
 console.error('Compatibility check failed. Verify the database, schema, data directory and comparison file.',(error as NodeJS.ErrnoException).code??'');
 process.exitCode=1;
}
