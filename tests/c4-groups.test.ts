import test from 'node:test';
import assert from 'node:assert/strict';
import {readWorkspace} from '../server/workspace-store.ts';
import {compileModel} from '../shared/model.ts';
import {groupsSchema,groupedView,frameKey,foldLinks,foldedParents,type Area} from '../shared/c4-groups.ts';
import {layoutCanvas} from '../shared/canvas-layout.ts';
import {prepareEdits} from '../shared/edit-model.ts';
import {layoutPath,readLayoutState} from '../shared/layout-state.ts';

const files=await readWorkspace('docs/demo'),model=compileModel(files);
const outer:Area={id:'area-0123456789abcdef',name:'Outer',description:'',tone:'sage',collapsed:true,nodes:[]};
const child:Area={...outer,id:'area-ffffffffffffffff',parent:outer.id,name:'Inner'};
for(const type of ['context','container','component','code']){
 test(type+' preserves nested group membership across save, arrange and collapse',async()=>{
  const view=model.views.find(v=>v.type===type)!;
  const groups=[outer,{...child,nodes:view.nodes.slice(0,2)}];
  const layout={groups,positions:{},size:{width:800,height:500},viewport:{x:0,y:0,zoom:1}};
  const result=prepareEdits(files,[{op:'layout.save',viewId:view.id,key:view.id,layout}]);
  assert.deepEqual(result.files.filter(f=>f.path!==layoutPath),files.filter(f=>f.path!==layoutPath));
  const saved=readLayoutState(result.files).layouts[view.id].groups!;
  assert.deepEqual(saved,groups);
  const scene=await layoutCanvas(model,groupedView(view,saved),new Set());
  assert.equal(scene.nodes.length,view.nodes.length);
  const parents=foldedParents([...scene.frames,...scene.nodes],new Set(groups.map(g=>frameKey(g.id))));
  for(const n of scene.nodes.filter(n=>groups[1].nodes.includes(n.entity.id))){
   assert.equal(n.parentId,frameKey(child.id));assert.equal(parents.get(n.id),frameKey(outer.id));
  }
  assert.equal(compileModel(result.files).errors.length,0);
 });
}
test('empty areas are allowed, cycles and duplicate membership are rejected',()=>{
 assert.ok(groupsSchema.safeParse([outer]).success);
 assert.ok(!groupsSchema.safeParse([{...outer,parent:child.id},child]).success);
 assert.ok(!groupsSchema.safeParse([{...outer,nodes:['x']},{...child,nodes:['x']}]).success);
});
test('folding keeps direction and parallel links outside groups and restores originals',()=>{
 const links=['ab','ax','bx','xa','xy','xy'].map(([source,target])=>({source,target}));
 const folded=foldLinks(links,new Map([['a','A'],['b','A']]));
 assert.deepEqual(folded.map(e=>[e.source,e.target,e.originals.length]),[['A','x',2],['x','A',1],['x','y',1],['x','y',1]]);
 assert.equal(foldLinks(links,new Map()).length,6);
});
test('ten L3 components fold to one area with no internal links or ownership changes',async()=>{
 const base=model.views.find(v=>v.id==='api-components')!;
 const prototype=model.entities.find(e=>e.id==='checkout')!;
 const extra=Array.from({length:10},(_,i)=>({...prototype,id:'card-'+i,name:'Card '+i,relationships:[]}));
 const members=extra.map(e=>e.id);
 const scope={...base,nodes:members,relationships:[]};
 const scene=await layoutCanvas({...model,entities:[...model.entities,...extra]},groupedView(scope,[{...outer,nodes:members}]),new Set());
 const hidden=foldedParents([...scene.frames,...scene.nodes],new Set([frameKey(outer.id)]));
 assert.equal(hidden.size,10);
 assert.ok(scene.nodes.every(n=>n.entity.parent==='api'&&n.parentId===frameKey(outer.id)));
 const links=members.map((source,i)=>({source,target:members[i+1]??'bank'}));
 assert.deepEqual(foldLinks(links,hidden).map(e=>[e.source,e.target]),[[frameKey(outer.id),'bank']]);
 assert.equal(foldLinks(links,new Map()).length,10);
});
test('group saves reject out-of-view members and non-C4 diagrams',()=>{
 for(const view of [model.views.find(v=>v.type==='dataflow')!,model.views.find(v=>v.type==='context')!]){
  const layout={groups:[{...outer,nodes:['missing']}],positions:{},size:{width:800,height:500},viewport:{x:0,y:0,zoom:1}};
  assert.throws(()=>prepareEdits(files,[{op:'layout.save',viewId:view.id,key:view.id,layout}]),/outside this view|C4 view/);
 }
});
