import test from 'node:test';
import assert from 'node:assert/strict';
import {readWorkspace} from '../server/workspace-store.ts';
import {scaffoldSpace} from '../shared/space-scaffold.ts';
import {prepareEdits} from '../shared/edit-model.ts';
import {compileModel,childView,relationsForView} from '../shared/model.ts';
import {componentScopes,typesForView,typeForEntity} from '../shared/element-types.ts';

const create = {op:'view.create',id:'HandlerCode',viewId:'Parts',scope:'handler',name:'Handler code',description:'Request processing'};
const item = {op:'entity.create',viewId:create.id,kind:'code',description:'Handles requests',technology:'Go'};
const link = {op:'relation.create',viewId:create.id,id:'calls',source:'function',target:'interface',label:'Invokes validation'};
for(const format of ['native','Structurizr']){
 test(format+' supports C4 creation, editing, reload and cascade deletion',async()=>{
  const files=format==='native'?await readWorkspace('docs/demo'):scaffoldSpace({name:'Test',description:'Requests'});
  const containers=compileModel(files).views.find(v=>v.type==='container')!;
  const base=prepareEdits(files,[
   {op:'entity.create',viewId:containers.id,id:'qaapi',kind:'container',name:'Test API',description:'Handles HTTP',technology:'Go'},
   {op:'view.create',viewId:containers.id,id:'Parts',scope:'qaapi',name:'API parts',description:'Serves requests'},
   {op:'entity.create',viewId:'Parts',id:'handler',kind:'component',name:'Handler',description:'Validates input',technology:'Go'}
  ]);
  assert.equal(componentScopes(base.model,4).find(s=>s.entity.id==='handler')?.parent.id,'Parts');
  const types=['class','interface','function','struct'];
  const added=prepareEdits(base.files,[create,...types.map(id=>({...item,id,elementType:id,name:'Test '+id})),link]);
  const model=compileModel(added.files);
  assert.deepEqual(model.errors,[]);
  const view=childView(model,'handler')!;
  assert.equal(view.source,'views/c4-code/handler/HandlerCode.md');
  assert.equal(view.parentView,'Parts');
  assert.deepEqual(view.nodes,types);
  assert.deepEqual(typesForView(view,!!model.importInfo).map(t=>t.id),['code',...types,'package','module','type','constant','channel','enum','goroutine']);
  for(const id of types)assert.equal(typeForEntity(model.entities.find(e=>e.id===id)!),id);
  for(const file of base.files.filter(f=>f.path.startsWith('architecture-')))assert.deepEqual(added.files.find(f=>f.path===file.path),file);
  assert.throws(()=>prepareEdits(added.files,[{...create,id:'Duplicate'}]),/already exists/);
  assert.throws(()=>prepareEdits(added.files,[{...link,id:'bad',source:'handler'}]),/endpoints/);
  assert.throws(()=>prepareEdits(added.files,[{op:'view.include',viewId:view.id,ids:['handler']}]),/Cannot include/);
  assert.throws(()=>prepareEdits(added.files,[{op:'entity.delete',viewId:view.id,id:'handler',cascade:true}]));
  const edited=prepareEdits(added.files,[
   {...item,id:'class',op:'entity.update',name:'Renamed',elementType:'struct'},
   {...link,op:'relation.update',source:'class',label:'Implements contract'}
  ]);
  assert.equal(relationsForView(edited.model,view)[0].label,'Implements contract');
  assert.equal(typeForEntity(edited.model.entities.find(e=>e.id==='class')!),'struct');
  const removed=prepareEdits(edited.files,[{op:'relation.delete',id:link.id,viewId:view.id},{op:'entity.delete',id:'class',viewId:view.id,cascade:false}]);
  assert(!removed.model.relations.some(r=>r.id===link.id));
  const result=prepareEdits(added.files,[{op:'entity.delete',viewId:'Parts',id:'handler',cascade:true}]);
  assert(!result.model.views.some(v=>v.id===view.id));
  assert(!result.model.entities.some(e=>e.parent==='handler'));
  assert(!result.files.some(f=>f.path===view.source));
  assert.deepEqual(compileModel(result.files).errors,[]);
 });
}
