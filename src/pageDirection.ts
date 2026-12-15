import {Extension} from '@tiptap/core';
import type {Node} from '@tiptap/pm/model';
import {Plugin} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';

const arabicLetter=/(?=\p{Letter})\p{Script=Arabic}/u;
export function pageDirection(text:string){
 if(!arabicLetter.test(text))return 'auto';
 // A leading identifier (even a long URL) should not determine the sentence direction.
 const words=text.match(/\S+/gu)??[];
 if(words.slice(0,2).some(word=>arabicLetter.test(word)))return 'rtl';
 const letters=text.match(/\p{Letter}/gu)??[];
 return letters.filter(letter=>arabicLetter.test(letter)).length*2>letters.length?'rtl':'auto';
}

export function directionDecorations(doc:Node){
 const decorations:Decoration[]=[];
 doc.descendants((node,pos)=>{
  if(!node.isTextblock)return;
  if(!node.type.spec.code){
   decorations.push(Decoration.node(pos,pos+node.nodeSize,{dir:pageDirection(node.textContent)}));
  }
  return false;
 });
 return DecorationSet.create(doc,decorations);
}

// Keep direction local to the view so typing never creates extra collaboration steps.
export const PageDirection=Extension.create({
 name:'pageDirection',
 addProseMirrorPlugins(){
  return [new Plugin<DecorationSet>({
   state:{
    init:(_,state)=>directionDecorations(state.doc),
    apply:(tr,previous)=>tr.docChanged?directionDecorations(tr.doc):previous,
   },
   props:{decorations(state){return this.getState(state);}},
  })];
 },
});
