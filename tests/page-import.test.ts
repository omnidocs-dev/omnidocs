import {test} from 'node:test';
import assert from 'node:assert/strict';
import {getSchema} from '@tiptap/core';
import {pageExtensions} from '../shared/page-schema.ts';
import {importSpec} from '../shared/reference.ts';
import {directionDecorations,pageDirection} from '../src/pageDirection.ts';

const schema=getSchema(pageExtensions());
function imported(spec:object){
 const {title,blocks}=importSpec(JSON.stringify(spec));
 const doc=schema.nodeFromJSON({type:'doc',content:[
  {type:'heading',attrs:{level:1},content:[{type:'text',text:title}]},...blocks,
 ]});
 doc.check();
 assert.equal(doc.child(1).attrs.category,'API reference');
 return doc;
}

test('Persian direction is independent per block and skips code',()=>{
 const doc=schema.nodeFromJSON({type:'doc',content:[
  {type:'heading',attrs:{level:1},content:[{type:'text',text:'Orders'}]},
  {type:'paragraph',content:[{type:'text',marks:[{type:'bold'}],text:'API'},{type:'text',text:' برای ثبت سفارش'}]},
  {type:'codeBlock',content:[{type:'text',text:'API برای تست'}]},
 ]});
 assert.deepEqual(directionDecorations(doc).find().map(d=>d.from),[0,doc.child(0).nodeSize]);
 assert.equal(pageDirection(doc.child(1).textContent),'rtl');
 assert.equal(pageDirection('https://example.com/long/path تست'),'rtl');
 assert.equal(pageDirection('API v2 برای دریافت فهرست سفارش‌ها'),'rtl');
 assert.equal(pageDirection('Read the word فارسی here'),'auto');
 assert.equal(pageDirection('Version ۱۲۳'),'auto');
});

test('Swagger JSON preserves body, response examples and recursive definitions once',()=>{
 const ref={$ref:'#/definitions/Order'};
 const doc=imported({swagger:'2.0',info:{title:'Orders'},host:'example.test',schemes:['https'],basePath:'/v1',
  paths:{'/orders':{post:{parameters:[{name:'order',in:'body',schema:ref}],responses:{201:{schema:ref,examples:{'application/json':{id:42}}}}}}},
  definitions:{Order:{type:'object',properties:{parent:ref}}}});
 assert.equal(doc.firstChild?.textContent,'Orders');
 assert.match(doc.textContent,/https:\/\/example.test\/v1/);
 assert.match(doc.textContent,/POST \/orders/);
 assert.match(doc.textContent,/"id": 42/);
 assert.equal(doc.textContent.match(/#\/definitions\/Order/g)?.length,4);
});

test('OpenAPI JSON includes servers, request, response and shared schemas as inert text',()=>{
 const doc=imported({openapi:'3.1.0',servers:[{url:'/api'}],paths:{'/items':{put:{
  requestBody:{required:true,content:{'application/json':{example:'<img src=x>'}}},
  responses:{200:{content:{'application/json':{schema:{$ref:'#/components/schemas/Item'}}}}}
 }}},components:{schemas:{Item:{type:'string',enum:['available']}}}});
 assert.match(doc.textContent,/Server · \/api.*Request · required.*application\/json.*<img src=x>/s);
 assert.match(doc.textContent,/Response 200.*Item.*available/s);
 assert.equal(doc.content.content.some(node=>node.type.name==='image'),false);
 assert.throws(()=>importSpec('{"swagger":"2.0","paths":{"/test":{"get":null}}}'));
});
