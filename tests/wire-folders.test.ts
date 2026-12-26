import test from 'node:test';
import assert from 'node:assert/strict';
import {createBox,removeFolder,screenName,starterWire,wireProblem,wireSchema} from '../shared/wireframe.ts';
import {mergeWire} from '../shared/wire-merge.ts';
import type {Input} from '../shared/engineering.ts';

test('folder membership is separate from layers and removing a folder keeps descendants and targets',()=>{
 const w=starterWire(),page=w.boxes[0],button=createBox('Button',page.id),receipt=createBox('Frame');
 assert.equal(wireProblem(w,0),undefined);
 w.folders=[{id:'a',name:'سفارش'},{id:'b',name:'Payment',parent:'a'},{id:'c',name:'Receipts',parent:'b'}];
 page.folder='b';receipt.folder='c';
 button.events=[{on:'Click',do:'Navigate',target:receipt.id}];
 w.boxes.push(button,receipt);
 const saved=wireSchema.parse(w);
 assert.equal(wireProblem(saved,0),undefined);
 assert.equal(screenName(saved,button),'سفارش / Payment / Screen');
 const next=removeFolder(saved,'b');
 assert.equal(screenName(next,next.boxes[2]),'سفارش / Receipts / Screen');
 assert.equal(next.boxes[0].folder,'a');
 assert.deepEqual(next.boxes[1].events,button.events);
 assert.equal(wireProblem(next,0),undefined);
});
test('reject invalid or cyclic folder trees and prevent attaching folders to controls',()=>{
 const w=starterWire();
 w.folders=[{id:'a',name:'A',parent:'b'},{id:'b',name:'B',parent:'a'}];
 assert.match(wireProblem(w,0)!,/itself/);
 w.folders.pop();
 assert.match(wireProblem(w,0)!,/Missing/);
 w.folders[0].parent=undefined;
 w.boxes.push({...createBox('Input',w.boxes[0].id),folder:'a'});
 assert.match(wireProblem(w,0)!,/Invalid screen/);
});
test('independent folder and layer edits merge and contradictory renames conflict',()=>{
 const base:Input={kind:'wireframe',wire:starterWire(),revision:1,fields:{},links:[],name:'Screens'};
 base.wire!.folders=[{id:'abc',name:'Old'}];
 const mine=structuredClone(base),peer=structuredClone(base);
 mine.wire!.boxes[0].text='My page';
 peer.wire!.folders![0].name='Updated';
 assert.equal(mergeWire(base,mine,peer)?.wire?.folders?.[0].name,'Updated');
 mine.wire!.folders![0].name='Local';
 assert.equal(mergeWire(base,mine,peer),undefined);
});
