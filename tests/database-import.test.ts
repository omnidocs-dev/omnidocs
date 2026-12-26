import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze} from '../shared/database/analyze.ts';
import {sql} from '../shared/database/adapters/sql.ts';
import {prisma} from '../shared/database/adapters/prisma.ts';
import {plan} from '../shared/database/plan.ts';
import {dictionary,type Entry} from '../shared/engineering.ts';
import {fixture} from './service-fixture.ts';

const source={path:'db/schema.sql',text:`-- dependency appears later
CREATE TABLE shop.orders (
 id bigint PRIMARY KEY, code varchar(40) DEFAULT 'a,b;--(x)',
 account_id int, region int, amount numeric(12,2),
 CONSTRAINT account_fk FOREIGN KEY(account_id, region) REFERENCES shop.accounts(id, region)
);
CREATE TABLE shop."accounts" (id int, region int, PRIMARY KEY (id,region));
ALTER TABLE shop.orders DROP COLUMN code;`};
test('SQL tokens preserve quoted values, composite keys, line numbers and unsupported operations',()=>{
 const {tables,warnings}=analyze(sql,[source]);
 assert.equal(warnings.length,1);
 assert.equal(tables[0].source.line,2);
 assert.equal(tables[0].columns[1].definition,"varchar(40) DEFAULT 'a,b;--(x)'");
 assert.equal(tables[0].references.length,2);
 const {steps}=plan({tables,database:'shop'});
 assert.deepEqual(steps.map(t=>t.name),['accounts','orders']);
 assert.deepEqual(steps[1].targets,['shop.accounts']);
 assert.throws(()=>analyze(sql,[source,source]),/Duplicate/);
 assert.throws(()=>analyze(sql,[{...source,text:'CREATE TABLE x (a int'}]));
 assert.throws(()=>analyze(sql,[{...source,text:'CREATE TABLE x (a int,a uuid)'}]));
 assert.throws(()=>analyze(sql,[{...source,text:'x'.repeat(1000001)}]));
});
test('Prisma physical names, multi-file relations and partial selections',()=>{
 const {tables}=analyze(prisma,[{path:'order.prisma',text:`model Order {
  id Int @id
  userId Int @map("user_id")
  user User @relation(fields: [userId], references: [id])
 }`},{path:'user.prisma',text:`model User {
  id Int @id @map("uid")
  orders Order[]
  @@map("users")
 }`}]);
 assert.equal(tables[1].columns.length,1);
 assert.equal(plan({tables,database:''}).steps[1].fields['Foreign keys'],'user_id → users.uid');
 assert.equal(plan({tables:tables.slice(0,1),database:''}).warnings.length,1);
});
test('circular dependencies preserve textual keys without introducing a catalog cycle',()=>{
 const {tables}=analyze(sql,[{path:'cycle.sql',text:'CREATE TABLE a(id int REFERENCES b(id)); CREATE TABLE b(id int REFERENCES a(id));'}]);
 const result=plan({tables,database:''});
 assert.match(result.warnings[0],/cyclic/);
 assert.deepEqual(result.steps.map(s=>s.targets),[[],['b']]);
});
test('ERD imports enforce permissions, roll back failures and bind real column IDs',async t=>{
 const f=await fixture(t),owner=await f.user('a@example.com'),viewer=await f.user('v@example.com');
 const org=await f.create(owner,'organization'),project=await f.create(owner,'project',org),space=await f.create(owner,'space',project);
 const invite=await f.call('POST','/api/resources/'+space+'/invitations',{email:'v@example.com',role:'viewer'},owner);
 await f.call('POST','/api/invitations/'+invite.data.id+'/accept',{},viewer);
 const url='/api/spaces/'+space+'/engineering';
 const {tables}=analyze(sql,[source]);
 const payload={importTables:{tables,database:'store'}};
 const read=async()=>((await f.call('GET',url,undefined,owner)).data.entries as Entry[]).filter(t=>t.kind==='table');
 assert.equal((await f.call('POST',url,payload,viewer)).status,403);
 const invalid=structuredClone(payload);
 invalid.importTables.tables[0].constraints=Array(10).fill('x'.repeat(3900));
 assert.ok((await f.call('POST',url,invalid,owner)).status>=400);
 assert.equal((await read()).length,0);
 const response=await f.call('POST',url,payload,owner);
 assert.equal(response.status,200,JSON.stringify(response.data));
 const entries=await read();
 assert.equal(entries.length,2);
 const orders=entries.find(e=>e.name==='orders')!,account=entries.find(e=>e.name==='accounts')!;
 assert.equal(orders.links.length,1);
 assert.equal(orders.tableMeta?.refs.length,2);
 assert.deepEqual(dictionary(orders,[account]).relations.map(r=>r.target),[account.id,account.id]);
 assert.equal((await f.call('POST',url,payload,owner)).status,409);
 assert.equal((await read()).length,2);
});
