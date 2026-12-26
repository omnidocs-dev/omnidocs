import {useEffect,useRef} from 'react';
import {editor} from 'monaco-editor/esm/vs/editor/editor.api';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import 'monaco-editor/esm/vs/editor/contrib/find/browser/findController.js';
import 'monaco-editor/esm/vs/editor/contrib/folding/browser/folding.js';
import 'monaco-editor/esm/vs/editor/contrib/bracketMatching/browser/bracketMatching.js';
import 'monaco-editor/esm/vs/editor/contrib/clipboard/browser/clipboard.js';
import 'monaco-editor/esm/vs/basic-languages/monaco.contribution.js';
import 'monaco-editor/esm/vs/language/json/monaco.contribution.js';
import JsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import {fileType} from './RepoFileIcon';

Object.assign(self,{MonacoEnvironment:{getWorker:(_:string,label:string)=>label==='json'?new JsonWorker():new EditorWorker()}});
export default function RepoEditor({path,text,line,end}:{path:string;text:string;line?:number;end?:number}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const model=editor.createModel(text,fileType(path).language);
  const instance=editor.create(ref.current!,{model,ariaLabel:path,theme:'vs-dark',readOnly:true,domReadOnly:true,
   automaticLayout:true,links:false,minimap:{enabled:false},scrollBeyondLastLine:false,wordWrap:'on',
   fontSize:14,lineHeight:22,padding:{top:12,bottom:12},renderWhitespace:'selection',contextmenu:false});
  if(line){
   const last=Math.min(end??line,model.getLineCount());
   instance.setPosition({lineNumber:line,column:1});
   instance.createDecorationsCollection([{range:{startLineNumber:line,endLineNumber:last,startColumn:1,endColumn:1},options:{isWholeLine:true,className:'repo-source-range'}}]);
   instance.revealLineInCenter(line);
  }
  instance.focus();
  return ()=>{instance.dispose();model.dispose();};
 },[path,text,line,end]);
 return <div ref={ref} className="repo-editor"/>;
}
