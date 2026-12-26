import {readSecretFiles} from './service/secret-files.ts';
readSecretFiles(process.env);
import {connectDatabase,serviceDatabaseURL} from './service/database.ts';
import {guardedUpgrade} from './service/compatibility.ts';

const url=serviceDatabaseURL(process.env);
const root=process.env.OMNIDOCS_SERVICE_DATA;
if(!url||!root)throw Error('Use checked Compose update with a PostgreSQL database and mounted storage.');
const db=await connectDatabase('',url);
try{
 const {migration,counts,warnings}=await guardedUpgrade(db,root);
 console.log(JSON.stringify({migration,counts,warnings}));
}catch(error){
 const message=(error as Error).message;
 console.error(message.startsWith('Upgrade ')?message:'Migration failed. Check the backup and database before retrying.');
 process.exitCode=message.startsWith('Upgrade blocked:')||message.startsWith('Upgrade rolled back:')?42:1;
}finally{await db.close();}
