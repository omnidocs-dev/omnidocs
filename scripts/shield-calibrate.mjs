import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir=mkdtempSync(join(tmpdir(),'shield-suite-')),capture=join(dir,'results');
const file='server/service/shield-calibration.json';
try{
 const tests=readdirSync('tests').filter(f=>f.endsWith('.test.ts')).sort().map(f=>'tests/'+f);
 const run=spawnSync(process.execPath,['--import','tsx','--import','./scripts/shield-observe.mjs','--test',...tests],
  {stdio:'inherit',env:{...process.env,SHIELD_CAPTURE:capture}});
 if(run.status!==0)throw run.error??Error('Test suite failed');
 const rows=readFileSync(capture,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 const paths=JSON.parse(readFileSync('docs/omnishield.openapi.json','utf8')).paths;
 const keys=Object.entries(paths).flatMap(([path,ops])=>Object.keys(ops).map(method=>method.toUpperCase()+' '+path.replace(/\{(\w+)\}/g,':$1'))).sort();
 const data={};
 for(const key of keys){
  const cases=rows.filter(r=>r.key===key);
  const successful=cases.filter(r=>r.label==='success');
  for(const row of cases){
   // The rollback test deliberately sends an unrecognized parameter in Enforce.
   if(row.input==='unknown query'&&key==='GET /api/mode'&&!row.output)continue;
   if(row.output||row.input)throw Error('Contract mismatch '+key+' '+(row.input||row.output));
  }
  const status=[...new Set(successful.filter(r=>r.output===''&&!r.input).map(r=>r.status))].sort();
  if(!status.length)throw Error('No matching success for '+key);
  data[key]={success:true,status,error:cases.some(r=>r.label==='error'&&r.output==='')};
 }
 const content=JSON.stringify(data,null,1)+'\n';
 if(process.argv.includes('--check')){
  if(readFileSync(file,'utf8')!==content)throw Error('Coverage changed. Review npm run shield:calibrate before committing.');
 }else writeFileSync(file,content);
 console.log('Verified',keys.length,'operations,',Object.values(data).filter(o=>o.error).length,'with 4xx responses.');
}finally{rmSync(dir,{recursive:true,force:true})}
