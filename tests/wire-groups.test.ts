import test from 'node:test';
import assert from 'node:assert/strict';
import {arrange,fitGroups,hitLayer,makeGroup,resizeGroup,splitGroup} from '../shared/wire-groups.ts';
import {createBox,wireSchema} from '../shared/wireframe.ts';

test('nested groups move as units, drill down one level, and round-trip renamed',()=>{
 const f=createBox('Frame'),a=createBox('Text',f.id,20,30),b=createBox('Input',f.id,30,130),c=createBox('Button',f.id,40,230);
 const first=makeGroup([f,a,b,c],[a,b])!;
 first.g.text='Fields';
 const {next,g}=makeGroup(first.next,[first.g,c])!;
 const {boxes}=wireSchema.parse({version:1,style:'Sketch',boxes:next});
 const byId=(id:string)=>boxes.find(c=>c.id===id)!;
 assert.equal(hitLayer(boxes,byId(a.id)).id,g.id);
 assert.equal(hitLayer(boxes,byId(a.id),g.id).id,first.g.id);
 assert.equal(hitLayer(boxes,byId(a.id),first.g.id).id,a.id);
 byId(g.id).x+=60;
 const outer=splitGroup(boxes,byId(g.id));
 const flat=splitGroup(outer,outer.find(c=>c.id===first.g.id)!);
 assert.deepEqual(flat.slice(1).map(c=>[c.x,c.y]),[[80,30],[90,130],[100,230]]);
});
test('editing one child refits bounds without shifting siblings and resize scales contents',()=>{
 const f=createBox('Frame'),a=createBox('Input',f.id,20,30),b=createBox('Button',f.id,30,130);
 const {next,g}=makeGroup([f,a,b],[a,b])!;
 const fitted=fitGroups(next.map(c=>c.id===a.id?{...c,x:-15}:c));
 const group=fitted.find(c=>c.id===g.id)!;
 assert.equal(group.x,5);
 assert.equal(fitted.find(c=>c.id===b.id)!.x+group.x,30);
 const resized=resizeGroup(fitted,group,group.w*2,group.h*2);
 assert.equal(resized.find(c=>c.id===b.id)!.y,200);
 assert.equal(resized.find(c=>c.id===a.id)!.w,a.w*2);
});
test('distribute respects unequal sizes and the two outside edges',()=>{
 const f=createBox('Frame'),a=createBox('Input',f.id,20,0),b=createBox('Button',f.id,40,120),c=createBox('Text',f.id,80,300);
 const result=arrange([f,a,b,c],[b,c,a],'y','space');
 assert.equal(result[2].y-a.h,c.y-result[2].y-b.h);
 assert.equal(makeGroup([f,a],[f,a]),undefined);
});
