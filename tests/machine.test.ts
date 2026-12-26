import test from 'node:test';
import assert from 'node:assert/strict';
import {checkMachine,choices,guardResult,starter} from '../shared/machine.ts';
import {fixture} from './service-fixture.ts';

test('state machine validation distinguishes broken definitions from unfinished paths',()=>{
 const m=starter();
 assert.deepEqual(checkMachine(m,0),{errors:[],warnings:[]});
 m.states.push({id:'idle',name:'Idle',x:10,y:15});
 assert.equal(checkMachine(m,0).warnings.length,3);
 m.transitions.push({...m.transitions[0],id:'dup'});
 assert.match(checkMachine(m,0).errors.join(),/Conflicting/);
 m.initial='missing';
 m.states[0].final=true;
 m.states[0].refs=[2];
 m.transitions[0].to='missing';
 const errors=checkMachine(m,1).errors.join();
 for(const pattern of [/initial/,/final/,/source/,/endpoint/])assert.match(errors,pattern);
});

test('simulation blocks missing values, failed guards and ambiguous events',()=>{
 const m=starter();
 m.transitions[0].guard='amount >= total';
 const run=(amount:number)=>choices(m,'start',{amount,total:10})[0];
 assert.equal(run(9).step,undefined);
 assert.equal(run(10).step?.to,'end');
 assert.deepEqual(choices(m,'end',{}),[]);
 assert.equal(choices(m,'start',{})[0].reason,'Missing input');
 m.transitions.push({...m.transitions[0],id:'retry',to:'start',guard:'amount <= 10'});
 assert.equal(run(9).step?.to,'start');
 assert.equal(run(10).reason,'Ambiguous event');
 assert.equal(run(10).step,undefined);
 assert.equal(guardResult('status == "paid"',{status:'paid'}),true);
 assert.equal(guardResult('ok != false',{ok:true}),true);
 assert.equal(guardResult('x > 1',{x:'2'}),'Expected numbers');
 assert.equal(guardResult('x == process.exit()',{x:1}),'Invalid guard');
 assert.equal(guardResult('x == constructor',{x:1}),'Missing input');
});

test('state machines round trip through engineering and appear in the sidebar',async t=>{
 const f=await fixture(t);
 const owner=await f.user('machine@example.com'),org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const path='/api/spaces/'+space+'/engineering';
 const m=starter();
 m.states[0].refs=[0];
 const input={kind:'machine',revision:0,name:'Orders',fields:{Definition:JSON.stringify(m)},links:['#/space/'+space+'/entity/system.main']};
 const save=(data:unknown)=>f.call('POST',path+'?returnId=1',data,owner);
 const created=await save(input);
 assert.ok(created.data.id,JSON.stringify(created.data));
 const list=await f.call('GET',path+'?view=diagrams',undefined,owner);
 assert.deepEqual(list.data,[{id:created.data.id,kind:'machine',name:'Orders'}]);
 const board=await f.call('GET',path,undefined,owner);
 assert.deepEqual(board.data.entries[0].fields,input.fields);
 assert.equal((await save({...input,id:created.data.id})).status,409);
 for(const Definition of ['{}','invalid',JSON.stringify({...m,initial:'missing'})]){
  const result=await save({...input,fields:{Definition}});
  assert.ok(result.status>=400&&result.status<500);
 }
});
