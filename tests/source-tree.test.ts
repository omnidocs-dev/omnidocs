import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceTree,visibleTree} from '../shared/source-tree.ts';
import {rulesSchema,type RepoReport} from '../shared/code-index.ts';
import {coverage} from '../shared/code-coverage.ts';
import {compileModel} from '../shared/model.ts';
import {genericWorkspace} from './fixtures/projects.ts';

function sample(id:string,count:number){
 const files=Object.fromEntries(Array.from({length:count},(_,i)=>{
  const path='src/group'+(i%40)+'/file'+i+'.ts';
  return [path,{sha:'abc',symbols:Array.from({length:5},(_,k)=>({
   name:'action'+k,key:path+'#'+k,kind:'function',path,line:k+1,end:k+1,signature:'',refs:[],hash:'abc',private:false
  }))}];
 }));
 const repo:RepoReport={id,project:{id:1,path:'app',url:'https://git.test/team/app',branch:'main'},ref:id,rules:rulesSchema.parse({}),changes:0,hook:false,status:'ready',last:1,history:[],current:{at:1,sha:'abc',files:{...files,'empty.ts':{sha:'abc',symbols:[]}}}};
 return coverage(compileModel(genericWorkspace('demo','Demo',['Reader','Order','Store'],'VM')),repo,'s');
}
test('repository tree keeps empty files, independent revisions and matching ancestors',()=>{
 const reports=[sample('main',1),sample('dev',1)];
 const rows=reports.flatMap(r=>r.rows);
 const roots=sourceTree(reports,rows,'','',true);
 assert.equal(roots.length,2);
 assert.equal(roots[0].files,2);
 assert.equal(roots[0].children[0].label,'src');
 assert.equal(roots[0].children[1].label,'empty.ts');
 const filtered=sourceTree(reports,rows.slice(0,1),'','action0',false);
 assert.deepEqual(visibleTree(filtered,()=>true).map(n=>n.item.label),['app · main','src','group0','file0.ts','action0']);
 assert.equal(sourceTree(reports,[],'','empty',true)[0].files,1);
});
test('large trees collapse without listing nested symbols',()=>{
 const report=sample('main',4000);
 const roots=sourceTree([report],report.rows,'','',true);
 assert.equal(roots[0].symbols,20000);
 assert.equal(roots[0].eligible,20000);
 assert.equal(visibleTree(roots,n=>n.kind==='repo').length,3);
 assert.equal(visibleTree(roots,()=>true).length,24043);
});

test('path-only entries keep their directories, pinned links and search without changing coverage',()=>{
 const report=sample('main',1);
 report.repo.current!.pathsOnly=['api/main.py','docs/setup guide.md'];
 const roots=sourceTree([report],report.rows,'','',true);
 assert.equal(roots[0].files,4);
 assert.equal(roots[0].symbols,5);
 const hits=visibleTree(sourceTree([report],[],'','guide',true),()=>true);
 assert.deepEqual(hits.map(n=>n.item.label),['app · main','docs','setup guide.md']);
 assert.equal(hits[2].item.pathOnly,true);
 assert.deepEqual(hits[2].item.preview,{id:'main',sha:'abc',path:'docs/setup guide.md'});
 assert.deepEqual(sourceTree([report],[],'','',false),[]);
 assert.deepEqual(sourceTree([report],[],'other-scope','',true),[]);
});
