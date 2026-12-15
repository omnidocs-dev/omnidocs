import {useRef} from 'react';
import {categories,importSpec,reference} from '../shared/reference';
import type {Editor,JSONContent} from '@tiptap/core';

const templates=[
 {title:'Architecture decision',sections:['Context','Options considered','Decision','Consequences','Related services']},
 {title:'Service runbook',sections:['Owner and scope','Symptoms','Diagnosis','Recovery steps','Verification','Escalation']},
 {title:'API reference',sections:['Endpoint','Authentication','Request','Response','Error handling']},
 {title:'Incident review',sections:['Impact','Timeline','Root cause','What worked','Follow-up actions']},
 {title:'Meeting notes',sections:['Attendees','Agenda','Decisions','Action items']},
];
const heading=(text:string,level:number):JSONContent=>({type:'heading',attrs:{level},content:[{type:'text',text}]});
export function PageTemplates({editor,report}:{editor:Editor;report:(message:string)=>void}){
 const upload=useRef<HTMLInputElement>(null);
 const tag=editor.state.doc.maybeChild(1);
 const category=tag?.type.name==='reference'?tag.attrs.category:'';
 function classify(next:string){
  const pos=editor.state.doc.firstChild!.nodeSize;
  const range={from:pos,to:pos+(editor.state.doc.maybeChild(1)?.type.name==='reference'?1:0)};
  if(next)editor.commands.insertContentAt(range,reference(next));
  else editor.commands.deleteRange(range);
 }
 function insert(title:string,blocks:JSONContent[],kind?:string){
  if(editor.isDestroyed)return;
  const doc=editor.state.doc;
  const blank=doc.firstChild?.type.name==='heading'&&!doc.firstChild.content.size&&
   doc.childCount===(doc.maybeChild(1)?.type.name==='reference'?3:2)&&
   doc.lastChild?.type.name==='paragraph'&&!doc.lastChild.content.size;
  if(blank){
   editor.commands.setContent({type:'doc',content:[heading(title,1),...blocks]});
   editor.commands.focus('start');
  }else editor.chain().focus().insertContentAt(doc.content.size,blocks).run();
  if(kind)classify(kind);
 }
 return <>
 <select className="pg-template" aria-label="Document type and decision status" value={category} onChange={event=>classify(event.target.value)}>
  <option value="">Standard page</option>
  {categories.map(c=><option key={c} value={c}>{c==='API reference'?c:'ADR · '+c}</option>)}
 </select>
 <button onClick={()=>upload.current?.click()} title="Import JSON or YAML into a blank page or append to this page">Import Swagger / OpenAPI</button>
 <input hidden ref={upload} type="file" aria-label="Import Swagger or OpenAPI file" accept=".json,.yaml,.yml,application/json" onChange={async event=>{
  const file=event.target.files?.[0];event.target.value='';
  if(!file)return;
  if(file.size>500000)return report('Use an OpenAPI file under 500 KB.');
  try{
   const {title,blocks}=importSpec(await file.text());
   report('');
   insert(title,blocks.slice(1),'API reference');
  }catch{report('Cannot import this definition. Use OpenAPI 3 or Swagger 2 with 1–300 HTTP operations and no YAML aliases.');}
 }}/>
 <select className="pg-template" aria-label="Insert template" value="" onChange={event=>{
  const template=templates.find(t=>t.title===event.target.value);
  if(!template)return;
  const blocks=template.sections.flatMap(title=>[heading(title,2),/steps|actions|items/i.test(title)?
   {type:'taskList',content:[{type:'taskItem',content:[{type:'paragraph'}]}]}:{type:'paragraph'}]);
  insert(template.title,blocks,template.title==='Architecture decision'?'Proposed':template.title==='API reference'?template.title:undefined);
 }}>
  <option value="" disabled>Insert template…</option>
  {templates.map(t=><option key={t.title}>{t.title}</option>)}
 </select></>;
}
