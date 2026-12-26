import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './service-fixture.ts';
import {positionCopies,createBox,cloneLayers,starterWire,subtree,usages,wireProblem} from '../shared/wireframe.ts';
import {recordInput} from '../shared/engineering.ts';

test('nested copies remap local destinations, preserve external targets and field usage',()=>{
 const w=starterWire(),screen=w.boxes[0],group=createBox('Container',screen.id),button=createBox('Button',group.id),next=createBox('Frame');
 button.events=[{on:'Click',do:'Hide',target:group.id},{on:'Click',do:'Navigate',target:next.id}];
 button.links=[{ref:0,path:'total'}];
 w.boxes.push(group,button,next);
 const copies=cloneLayers(subtree(w.boxes,[group.id]));
 assert.equal(copies[1].parent,copies[0].id);
 assert.equal(copies[1].events?.[0].target,copies[0].id);
 assert.equal(copies[1].events?.[1].target,next.id);
 assert.deepEqual(usages(w,0),['Screen → Button → total']);
 assert.equal(wireProblem(w,1),undefined);
 assert.ok(wireProblem(w,0));
 group.parent=group.id;
 assert.match(wireProblem(w,1)!,/nesting/);
});

test('reject invalid documents, dangling navigation, arbitrary expressions and invalid data',()=>{
 const wire=starterWire(),screen=wire.boxes[0],input={kind:'wireframe',revision:0,fields:{},links:[],name:'Demo',wire};
 const valid=()=>recordInput.safeParse(input).success;
 assert.equal(valid(),true);
 assert.equal(recordInput.safeParse({...input,kind:'machine'}).success,false);
 assert.equal(recordInput.safeParse({...input,wire:undefined}).success,false);
 screen.events=[{on:'Load',do:'Navigate',target:'missing'}];
 assert.equal(valid(),false);
 screen.events=[{on:'Load',do:'Back',condition:'alert(1)'}];
 assert.equal(valid(),false);
 screen.events=[{on:'Load',do:'Mock API',value:'[]'}];
 assert.equal(valid(),false);
});

test('wireframes persist, list, reject stale writes and restrict version access',async t=>{
 const f=await fixture(t),owner=await f.user('wire@example.com'),other=await f.user('outside@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const path='/api/spaces/'+space+'/engineering',wire=starterWire();
 wire.boxes[0].links=[{ref:0}];
 wire.folders=[{id:'a',name:'Orders'},{id:'b',name:'Payment',parent:'a'}];
 wire.boxes[0].folder='b';
 wire.boxes.push(createBox('Input',wire.boxes[0].id));
 const input={kind:'wireframe',revision:0,name:'پرداخت',wire,fields:{},links:['#/space/'+space+'/entity/system.main']};
 const save=(data:unknown)=>f.call('POST',path+'?returnId=1',data,owner);
 const created=await save(input),id=created.data.id;
 assert.ok(id,JSON.stringify(created.data));
 assert.deepEqual((await f.call('GET',path+'?view=diagrams',undefined,owner)).data,[{id,kind:'wireframe',name:input.name}]);
 const request=path+'?view=diagrams&outline=1';
 assert.deepEqual((await f.call('GET',request,undefined,owner)).data,[{id,kind:'wireframe',name:input.name,
  outline:{folders:wire.folders,pages:[{id:wire.boxes[0].id,text:'Screen',folder:'b'}]}}]);
 assert.ok((await f.call('GET',request,undefined,other)).status>=400);
 const edit={...input,id,revision:1,name:'Updated'};
 assert.equal((await save(edit)).data.id,id);
 assert.equal((await save(edit)).status,409);
 const versions=path+'/wireframes/'+id+'/versions';
 assert.ok((await f.call('GET',versions,undefined,other)).status>=400);
 assert.deepEqual((await f.call('GET',versions+'?since=2',undefined,owner)).data.versions,[]);
 assert.equal((await f.call('GET',versions+'?since=1',undefined,owner)).data.versions[0].revision,2);
 const rows=(await f.call('GET',versions,undefined,owner)).data.versions;
 assert.deepEqual(rows.map((v:{name:string})=>v.name),['Updated','پرداخت']);
 assert.equal(rows[1].wire.boxes[0].id,wire.boxes[0].id);
 assert.equal((await f.call('GET',versions+'?before=2',undefined,owner)).data.versions.length,1);
});

import {mergeWire} from '../shared/wire-merge.ts';
test('concurrent independent layer changes merge and same-layer conflicts stay separate',()=>{
 const wire=starterWire();
 wire.boxes.push(createBox('Input',wire.boxes[0].id));
 const base=recordInput.parse({kind:'wireframe',wire,name:'Order',links:[],fields:{},revision:1});
 const local=structuredClone(base),remote=structuredClone(base);
 remote.revision++;
 local.wire!.boxes[0].text='Local';
 remote.wire!.boxes[1].text='Remote';
 const merged=mergeWire(base,local,remote);
 assert.deepEqual(merged?.wire?.boxes.map(b=>b.text),['Local','Remote']);
 assert.equal(merged?.revision,2);
 remote.wire!.boxes[0].text='Conflicting';
 assert.equal(mergeWire(base,local,remote),undefined);
});

test('duplicates remain clickable without covering the original button',()=>{
 const s=createBox('Frame'),btn=createBox('Button',s.id,24,24);
 const layers=cloneLayers([btn]);
 positionCopies(layers,[s,btn]);
 assert.ok(layers[0].y>=btn.y+btn.h);
 assert.equal(layers[0].x,btn.x);
});

test('wireframes check transitions against the linked machine and capture release content',async t=>{
 const f=await fixture(t),owner=await f.user('checkout@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const path='/api/spaces/'+space+'/engineering';
 const save=(data:unknown)=>f.call('POST',path+'?returnId=1',data,owner);
 const {starter}=await import('../shared/machine.ts');
 const machine=starter(),m=await save({name:'Order',kind:'machine',revision:0,links:[],fields:{Definition:JSON.stringify(machine)}});
 const wire=starterWire(),url=(id:string)=>'#/space/'+space+'/knowledge/work/'+id;
 wire.machine=0;
 wire.boxes[0].events=[{on:'Submit',do:'Transition',target:'unknown'}];
 const input={kind:'wireframe',revision:0,name:'Checkout',wire,fields:{},links:[url(m.data.id)]};
 assert.equal((await save(input)).status,400);
 wire.boxes[0].events[0].target=machine.transitions[0].id;
 const doc=await save(input);
 assert.ok(doc.data.id,JSON.stringify(doc.data));
 const key=url(doc.data.id);
 const release=await save({name:'Checkout',kind:'release',revision:0,links:[key],fields:{Version:'1'}});
 assert.ok(release.data.id,JSON.stringify(release.data));
 const snapshot=await f.call('GET',path+'/releases/'+release.data.id,undefined,owner);
 assert.equal(JSON.parse(snapshot.data[key]).wire.boxes[0].id,wire.boxes[0].id);
});
