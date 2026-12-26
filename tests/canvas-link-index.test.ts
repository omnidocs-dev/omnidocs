import test from 'node:test';
import assert from 'node:assert/strict';
import {indexCanvasLinks} from '../src/canvas-link-index.ts';
import {modelUrl,pageUrl,operationUrl,type PageItem} from '../shared/pages.ts';

const target=modelUrl('work','entity','orders/api');
const page:PageItem={id:'one',title:'sample',role:'viewer',version:2,refs:[target],parent:null,updated:1,archived:false};

test('linked documents are unique, accessible, live and scoped to the exact entity',()=>{
 const index=indexCanvasLinks('work',[
  {...page,refs:[target,target]},
  {...page,id:'deleted',archived:true},
  {...page,id:'restricted',role:'none'},
  {...page,id:'view',refs:[modelUrl('work','view','orders/api')]},
  {...page,id:'other',refs:[modelUrl('other','entity','orders/api')]}
 ],[]);
 assert.deepEqual(index.entity('orders/api')?.map(p=>p.href),[pageUrl('work','one')]);
 assert.equal(index.entity('orders'),undefined);
 assert.equal(index.entity('sample'),undefined);
 assert.equal(index.byTarget.get(modelUrl('work','view','orders/api'))?.[0].id,'view');
});
test('count an API reference once, only link its matching operations at the current revision',()=>{
 const api={id:'api',category:'API reference',version:2,operations:[
  {heading:'GET /orders',index:0,row:1,refs:[target,target]},
  {heading:'POST /orders',index:0,row:2,refs:[modelUrl('work','entity','elsewhere')]}
 ]};
 const pages=[page,{...page,id:api.id,title:'Orders API'}];
 const docs=indexCanvasLinks('work',pages,[api]).entity('orders/api')!;
 assert.deepEqual(docs.map(d=>d.api),[false,true]);
 assert.deepEqual(docs[1].operations.map(op=>op.href),[operationUrl('work','api','GET /orders',0,1)]);
 assert.deepEqual(indexCanvasLinks('work',pages,[{...api,version:1}]).entity('orders/api')![1].operations,[]);
});
