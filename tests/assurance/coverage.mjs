import {appendFileSync,readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

const summary=JSON.parse(readFileSync('output/assurance/coverage-summary.json','utf8'));
const expected=['vite.config.ts'];
for(const dir of ['server','shared','src','scripts']){
  for(const name of readdirSync(dir,{recursive:true})){
    if(/\.(tsx?|mjs|js)$/.test(name)&&!name.endsWith('.d.ts'))expected.push(dir+'/'+name);
  }
}
const missing=expected.filter(file=>!summary[resolve(file)]);
assert.deepEqual(missing,[],'Coverage omitted files: '+missing.join(', '));
const rows=['### Node line coverage','','| Scope | Files | Covered | Lines | Rate | Floor |','|---|---:|---:|---:|---:|---:|'];
const floors={'server/':92,'shared/':96,'src/':0,'scripts/':0,'server/service/security.ts':100,'server/service/connections.ts':100,'server/service/app.ts':97,'server/service/secret-storage.ts':95,'server/service/zitadel.ts':89};
for(const [scope,floor] of Object.entries(floors)){
  const files=expected.filter(f=>scope.endsWith('/')?f.startsWith(scope):f===scope);
  const lines=files.map(f=>summary[resolve(f)].lines);
  const sum=key=>lines.reduce((n,x)=>n+x[key],0);
  const covered=sum('covered'),total=sum('total');
  assert(total>0,scope);
  rows.push(`| ${scope} | ${files.length} | ${covered} | ${total} | ${(100*covered/total).toFixed(2)}% | ${floor?floor+'%':'report only'} |`);
  if(100*covered<floor*total){console.error('Coverage below floor:',scope);process.exitCode=1;}
}
console.log(rows.join('\n'));
if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,rows.join('\n')+'\n');
