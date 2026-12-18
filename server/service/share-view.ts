import {compileModel,relationsForView,type Model,type SourceFile} from '../../shared/model.ts';
import {digest,fail} from './security.ts';

// Legacy clients hash the token verbatim. Domain separation prevents a
// downgraded server from treating a scoped link as an unrestricted link.
export function shareHash(token:string){
 return token.includes('.')?'view:'+digest(token):digest(token);
}
export function shareViews(files:SourceFile[]){
 return compileModel(files).views.filter(v=>v.type!=='bpmn').map(({id,name})=>({id,name}));
}
export function shareView(files:SourceFile[],id:string):Model{
 const model=compileModel(files),view=model.views.find(v=>v.id===id&&v.type!=='bpmn');
 if(!view||model.errors.length)fail(404,'Shared diagram unavailable.');
 const ids=new Map(view.nodes.map((n,i)=>[n,'node'+i]));
 const relations=relationsForView(model,view).filter(r=>ids.has(r.source)&&ids.has(r.target))
  .map((r,i)=>({id:'edge'+i,source:ids.get(r.source)!,target:ids.get(r.target)!,label:r.label,file:'',payload:[],properties:{}}));
 const entities=model.entities.filter(e=>ids.has(e.id)).map(e=>({
  id:ids.get(e.id)!,kind:e.kind,name:e.name,description:'',body:'',source:'',raw:'',
  tags:[],properties:{},code:[],relationships:[]
 }));
 return {project:{id:'shared',kind:'project',name:view.name,description:'',home:'diagram',repositories:[]},
  entities,relations,views:[{id:'diagram',kind:'view',type:view.type,name:view.name,direction:view.direction,
   description:'',nodes:[...ids.values()],relationships:relations.map(r=>r.id),bindings:{},boundaries:[],
   entryPoints:[],flows:[],source:'',raw:'',body:''}],errors:[],fileCount:0};
}
