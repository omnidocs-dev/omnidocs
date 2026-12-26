import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGo,goCommands} from '../shared/go-model.ts';
import {compileModel} from '../shared/model.ts';
import {prepareEdits} from '../shared/edit-model.ts';
import {scaffoldSpace} from '../shared/space-scaffold.ts';
import {readWorkspace} from '../server/workspace-store.ts';

const sample=[
 {name:'handler.go',text:`package order
func (h *Handler) Execute(cmd Command) error {
 // Send()
 return h.repo.Save(cmd)
}
func Send() {}
`},
 {name:'types.go',text:`package order
type (
 Command struct{ID int}
 Repository interface{Save(Command) error}
 Handler struct{repo Repository}
)`},
];
test('Go parsing respects declaration boundaries and receiver methods across files',()=>{
 const {symbols}=parseGo(sample);
 assert.deepEqual(symbols.map(s=>s.name),['Send','Command','Repository','Handler']);
 assert.deepEqual(symbols[3].methods,['Execute(cmd Command) error']);
 assert.deepEqual(symbols[3].fields,['repo Repository']);
 assert.deepEqual(symbols[2].methods,['Save(Command) error']);
 assert.deepEqual(symbols.map(s=>[...s.refs].filter(v=>symbols.some(d=>d.name===v))),[[],[],['Command'],['Repository','Command']]);
 assert.equal(symbols[3].parts[1].start,2);
});
test('Go input validation, aliases, generic receivers and channels',()=>{
 const parse=(text:string)=>parseGo([{name:'a.go',text}]);
 assert.throws(()=>parse('package a\ntype X struct{'),/syntax/);
 assert.throws(()=>parseGo([...sample,{name:'z.go',text:'package other'}]),/one Go package/);
 assert.throws(()=>parse('package a\nfunc (r *Missing) Run() {}'),/receiver/);
 assert.throws(()=>parse('package a\ntype X int\ntype X int'),/Duplicate/);
 const result=parse('package a\ntype ID = int\nconst X = 1\nvar q = make(chan ID)\ntype Set[T any] struct{v T}\nfunc(s Set[T]) Get() T {return s.v}');
 assert.deepEqual(result.symbols.map(s=>s.kind),['type','constant','channel','struct']);
 assert.deepEqual(result.symbols[3].methods,['Get() T']);
});
for(const native of [true,false])test((native?'Native':'Structurizr')+' Go import, privacy, reimport and legacy edits',async()=>{
 const files=native?await readWorkspace('docs/demo'):scaffoldSpace({name:'Test',description:'Go'});
 const viewId=compileModel(files).views.find(v=>v.type==='container')!.id;
 const base=prepareEdits(files,[
  {op:'entity.create',viewId,id:'ordersapi',kind:'container',name:'Orders',description:'API',technology:'Go'},
  {op:'view.create',viewId,id:'OrderParts',scope:'ordersapi',name:'Parts',description:'Components'},
  {op:'entity.create',viewId:'OrderParts',id:'orderfeature',kind:'component',name:'Order',description:'Feature',technology:'Go'},
  {op:'view.create',viewId:'OrderParts',id:'GoCode',scope:'orderfeature',name:'Order code',description:'Go'}
 ]);
 const parsed=parseGo(sample);let next=0;
 const commands=(source:boolean,existing=base.model.entities)=>goCommands(parsed,existing,'GoCode',()=> 'go'+(++next),{source,architecture:'Vertical Slice'});
 const safe=commands(false);
 assert.equal(safe.length,7);
 assert.ok(!JSON.stringify(safe).includes('return h.repo'));
 const saved=prepareEdits(base.files,commands(true));
 const loaded=compileModel(saved.files);
 assert.deepEqual(loaded.errors,[]);
 const handler=loaded.entities.find(e=>e.implementation&&e.name==='Handler')!;
 assert.match(handler.implementation!.snippet!,/return h.repo/);
 assert.deepEqual(commands(true,loaded.entities),[]);
 const changed=prepareEdits(saved.files,[{op:'entity.update',id:handler.id,viewId:'GoCode',kind:'code',name:'Changed',description:'New name',technology:'Go'}]);
 assert.deepEqual(changed.model.entities.find(e=>e.id===handler.id)?.implementation,handler.implementation);
});
