// Fixed-size authenticated records allow streaming backups larger than a
// single GCM invocation. A final authenticated empty record detects truncation.
import {createCipheriv,createDecipheriv,randomBytes,hkdfSync} from 'node:crypto';
import {once} from 'node:events';
import {Buffer} from 'node:buffer';

const magic=Buffer.from('OMNIDOCS1'),limit=1024*1024;
const input=process.stdin[Symbol.asyncIterator]();
let chunk=Buffer.alloc(0);
async function read(size,partial=false){
 const parts=[];
 let total=0;
 while(total<size){
  if(!chunk.length){
   const next=await input.next();
   if(next.done){if(partial)break;throw Error('Incomplete backup');}
   chunk=next.value;
  }
  const n=Math.min(chunk.length,size-total);
  parts.push(chunk.subarray(0,n));chunk=chunk.subarray(n);total+=n;
 }
 return Buffer.concat(parts,total);
}
async function write(bytes){
 if(!process.stdout.write(bytes))await once(process.stdout,'drain');
}
async function run(){
 const mode=process.argv[2];
 if(!['seal','open'].includes(mode))throw Error();
 const encrypt=mode==='seal',key=await read(32);
 if(!encrypt&&!(await read(magic.length)).equals(magic))throw Error();
 const salt=encrypt?randomBytes(32):await read(32);
 const subkey=hkdfSync('sha256',key,salt,magic,32);
 if(encrypt)await write(Buffer.concat([magic,salt]));
 for(let i=0;;i++){
  const iv=Buffer.alloc(12);iv.writeBigUInt64BE(BigInt(i),4);
  if(encrypt){
   const plain=await read(limit,true),len=Buffer.alloc(4);
   len.writeUInt32BE(plain.length);
   const c=createCipheriv('aes-256-gcm',subkey,iv);
   c.setAAD(len);
   await write(Buffer.concat([len,c.update(plain),c.final(),c.getAuthTag()]));
   if(!plain.length)return;
  }else{
   const len=await read(4),size=len.readUInt32BE();
   if(size>limit)throw Error();
   const c=createDecipheriv('aes-256-gcm',subkey,iv);
   c.setAAD(len);
   const data=await read(size);
   c.setAuthTag(await read(16));
   const plain=Buffer.concat([c.update(data),c.final()]);
   if(!size){if((await read(1,true)).length)throw Error();return;}
   await write(plain);
  }
 }
}
run().catch(()=>{console.error('Backup authentication or streaming failed. Verify the key and archive.');process.exitCode=1;process.stdin.destroy();});
