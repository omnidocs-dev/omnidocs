import {fixture} from '../tests/service-fixture.ts';
import {writeFile} from 'node:fs/promises';
let close!:()=>Promise<void>;
const f=await fixture({after:fn=>{close=fn}});
try{
 const contract=f.shield.contracts();
 await writeFile('docs/omnishield.openapi.json',JSON.stringify(contract,null,1)+'\n');
 console.log('Recorded',f.shield.report().routes.length,'operations');
}finally{await close()}
