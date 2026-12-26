import test from 'node:test';
import assert from 'node:assert/strict';
import {guardProblem,simulationInput,uses,type Variable} from '../shared/machine-variables.ts';
import {readMachine,starter,guardResult,checkMachine} from '../shared/machine.ts';
import {tableFields,eventFields,apiFields} from '../shared/machine-sources.ts';
import {importSpec} from '../shared/reference.ts';
const vars:Variable[]=[
 {name:'paid',type:'Boolean',required:false,default:false},
 {name:'amount',type:'Number',required:true},
 {name:'limit',type:'Integer',required:false,default:100},
 {name:'status',type:'Enum',options:['ok','A AND B'],required:false}
];
test('typed variables validate guard operands, defaults and required data',()=>{
 assert.match(simulationInput(vars,'{}').error!,/amount/);
 assert.equal(simulationInput(vars,'{"amount":4}').data?.paid,false);
 assert.match(simulationInput(vars,'{"amount":0,"limit":2.5}').error!,/Integer/);
 assert.match(guardProblem('amount >= missing',vars)!,/Undefined/);
 assert.match(guardProblem('paid > false',vars)!,/equality/);
 assert.match(guardProblem('status == "other"',vars)!,/Incompatible/);
 assert.match(guardProblem('amount == paid',vars)!,/Incompatible/);
 assert.equal(guardProblem('amount >= limit AND paid == true OR status == "A AND B"',vars),undefined);
 assert.ok(uses('amount >= limit','limit'));
 assert.ok(!uses('status == "limit"','limit'));
});
test('guard parser respects precedence and JSON strings without running code',()=>{
 const g='status == "A AND B" OR amount >= limit AND paid == true';
 assert.equal(guardResult(g,{status:'A AND B',paid:false}),true);
 assert.equal(guardResult(g,{status:'ok',amount:100,limit:100,paid:false}),false);
 assert.equal(guardResult(g,{status:'ok',amount:101,limit:100,paid:true}),true);
 assert.equal(guardResult('x > 0 AND '),'Invalid guard');
 assert.equal(guardResult('x == process.exit()'),'Invalid guard');
});
test('old diagrams infer variables and explicit definitions reject unknown names',()=>{
 const m=starter();
 m.transitions[0].guard='amount >= 100';
 assert.match(checkMachine(m,0).errors.join(),/Undefined/);
 delete m.variables;
 const old=readMachine(JSON.stringify(m))!;
 assert.deepEqual(old.variables,[{name:'amount',type:'Number',required:false}]);
 assert.deepEqual(checkMachine(old,0).errors,[]);
 old.variables![0].source={index:1,path:'total'};
 assert.match(checkMachine(old,1).errors.join(),/source/);
});
test('table, AsyncAPI and OpenAPI fields retain type and operation scope',()=>{
 assert.equal(tableFields('id BIGINT PK\namount NUMERIC(10,2) NOT NULL')[1].variable.type,'Number');
 const schema={type:'object',properties:{status:{type:'string',enum:['paid','pending']},total:{type:'number',default:3}},required:['total']};
 const event=eventFields(JSON.stringify({channel:{publish:{message:{$ref:'#/components/messages/A'}}},messages:{A:{payload:{$ref:'#/components/schemas/B'}}},schemas:{B:schema}}));
 assert.equal(event[0].variable.type,'Enum');
 assert.equal(event[1].variable.required,true);
 const {blocks}=importSpec(JSON.stringify({openapi:'3.0.0',paths:{'/order':{post:{requestBody:{content:{'application/json':{schema:{$ref:'#/components/schemas/Order'}}}}},get:{}}},components:{schemas:{Order:schema}}}));
 assert.equal(apiFields({content:blocks},'s','POST /order')[1].variable.default,3);
 assert.deepEqual(apiFields({content:blocks},'s','GET /order'),[]);
});
