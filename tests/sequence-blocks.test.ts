import test from 'node:test';
import assert from 'node:assert/strict';
import {messages,remapSequence,recordInput,sequenceError} from '../shared/engineering.ts';
import {scanFrames,unwrapFrame,wrapLines} from '../shared/sequence-blocks.ts';
import {fixture} from './service-fixture.ts';
import {modelUrl} from '../shared/pages.ts';

const lines=['alt پرداخت موفق','par Reserve','1 -> 2: Start','and Audit','2 ->> 1: Notify','end','else declined','loop retry','1 -> 1: Try again','end','end'];
test('nested guards, parallel paths and loops retain boundaries and participant identity',()=>{
 const text=lines.join('\n');
 assert.equal(sequenceError(text,2),undefined);
 const {frames,error}=scanFrames(lines);
 assert.equal(error,undefined);
 assert.deepEqual(frames.get(0)?.branches,[{start:0,end:6},{start:6,end:10}]);
 assert.deepEqual(frames.get(1)?.branches,[{start:1,end:3},{start:3,end:5}]);
 assert.deepEqual(unwrapFrame(lines,frames.get(0)!),[...lines.slice(1,6),...lines.slice(7,10)]);
 const moved=remapSequence(text,['a','b'],['b','a'])!;
 assert.equal(messages(moved)[2]?.from,2);
 assert.equal(remapSequence(moved,['b','a'],['a','b']),text);
 assert.throws(()=>wrapLines(lines,2,5,'opt','crosses and'));
 assert.equal(sequenceError(wrapLines(lines,1,6,'opt','enabled').join('\n'),2),undefined);
});
test('annotations and guarded fragments validate and reject incorrect separators',()=>{
 const complex=['group Checkout','note Retry twice','opt Ready','ref Session','timeout 5s','critical Transfer','1 -> 2: Pay','option failure','break Cancel','2 --> 1: Failed','end','end','end','end','end'];
 assert.equal(sequenceError(complex.join('\n'),2),undefined);
 for(const bad of ['and fail','alt ok\nand fail\nend','loop retry\nelse fail\nend','option retry','par ok\nelse fail\nend','end','opt\nend','critical lock','note']){
  assert.ok(sequenceError('1 -> 2: start\n'+bad,2),bad);
 }
 assert.equal(sequenceError('note Hello\nref Login',2),'Add a message');
});
test('save and reload nested sequence across engineering API',async t=>{
 const f=await fixture(t),owner=await f.user('seq@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const path='/api/spaces/'+space+'/engineering';
 const input=recordInput.parse({name:'Checkout',kind:'sequence',revision:0,links:[modelUrl(space,'entity','system.main'),modelUrl(space,'view','SystemContext')],fields:{Messages:lines.join('\n')}});
 const saved=await f.call('POST',path+'?returnId=1',input,owner);
 assert.equal(saved.status,200,JSON.stringify(saved.data));
 const board=await f.call('GET',path,undefined,owner);
 assert.equal(board.data.entries[0].fields.Messages,input.fields.Messages);
 assert.notEqual((await f.call('POST',path,{...input,fields:{Messages:'1 -> 2: bad\nelse no'}},owner)).status,200);
});
