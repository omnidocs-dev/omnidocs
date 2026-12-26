import {PageDirection} from './pageDirection';
import {LiveIssue,InsertIssue} from './Jira';
import {LiveDiagram} from './LiveDiagram';
import {PageTemplates} from './PageTemplates';
import type {PageMember} from '../shared/pages';
import {useRef,useState} from 'react';
import {EditorContent,useEditor,type Editor,type JSONContent,Extension} from '@tiptap/react';
import {Plugin} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import type {Node} from '@tiptap/pm/model';
import Placeholder from '@tiptap/extension-placeholder';
import {ArrowCounterClockwise,ArrowClockwise,TextB,TextItalic,TextUnderline,TextStrikethrough,Highlighter,Code,CodeBlock,Quotes,ListBullets,ListNumbers,ListChecks,Table,LinkSimple,ImageSquare,Minus,TextHOne,TextHTwo,TextHThree,Paragraph} from '@phosphor-icons/react';
import {pageExtensions} from '../shared/page-schema';
import type {Anchor,PageComment} from '../shared/pages';

export type LinkOption={label:string;href:string;group:string};
export function locateQuote(doc:Node,anchor:Anchor){
 const {from,to,quote}=anchor;
 if(to<=doc.content.size&&doc.textBetween(from,to,'\n')===quote)return {from,to};
 // Only reattach a moved quote if there is a single unambiguous match.
 const matches:{from:number;to:number}[]=[];
 doc.descendants((node,pos)=>{
  if(!node.isTextblock)return;
  const text=node.textBetween(0,node.content.size,'','\ufffc');
  const index=text.indexOf(quote);
  if(index>=0){
   matches.push({from:pos+1+index,to:pos+1+index+quote.length});
   if(text.lastIndexOf(quote)!==index)matches.push({from:0,to:0});
  }
 });
 return matches.length===1&&matches[0].to?matches[0]:null;
}

function highlights(comments:PageComment[]){
 return Extension.create({name:'pageComments',addProseMirrorPlugins(){
  return [new Plugin({props:{decorations(state){
   const marks:Decoration[]=[];
   for(const c of comments){
    if(c.resolved||!c.anchor)continue;
    const match=locateQuote(state.doc,c.anchor);
    if(match)marks.push(Decoration.inline(match.from,match.to,{'data-thread':c.id,class:'pg-highlight'}));
   }
   return DecorationSet.create(state.doc,marks);
  }}})];
 }});
}

function Toolbar({members,editor,links,report}:{members:PageMember[];editor:Editor;links:LinkOption[];report:(message:string)=>void}){
 const upload=useRef<HTMLInputElement>(null);
 const [picker,setPicker]=useState(false),[search,setSearch]=useState('');
 const [mention,setMention]=useState(false);
 const {$from}=editor.state.selection;
 const typed=$from.parent.textBetween(0,$from.parentOffset,'',' ').match(/(?:^|\s)@([^\s@]*)$/u)?.[1];
 function insertMember(member:PageMember){
  const chain=editor.chain().focus();
  if(typed!==undefined)chain.deleteRange({from:$from.pos-typed.length-1,to:$from.pos});
  chain.insertContent([{type:'mention',attrs:{id:member.id,label:member.name}},{type:'text',text:' '}]).run();
  setMention(false);
 }
 const run=()=>editor.chain().focus();
 const tools:[string,typeof TextB,()=>unknown,string?][]=[
  ['Undo',ArrowCounterClockwise,()=>run().undo().run()],['Redo',ArrowClockwise,()=>run().redo().run()],
  ['Paragraph',Paragraph,()=>run().setParagraph().run(),'paragraph'],
  ['Title',TextHOne,()=>run().setHeading({level:1}).run()],['Heading',TextHTwo,()=>run().toggleHeading({level:2}).run()],['Subheading',TextHThree,()=>run().toggleHeading({level:3}).run()],
  ['Bold',TextB,()=>run().toggleBold().run(),'bold'],['Italic',TextItalic,()=>run().toggleItalic().run(),'italic'],
  ['Underline',TextUnderline,()=>run().toggleUnderline().run(),'underline'],['Strike',TextStrikethrough,()=>run().toggleStrike().run(),'strike'],
  ['Highlight',Highlighter,()=>run().toggleHighlight().run(),'highlight'],['Inline code',Code,()=>run().toggleCode().run(),'code'],
  ['Code block',CodeBlock,()=>run().toggleCodeBlock().run(),'codeBlock'],['Quote',Quotes,()=>run().toggleBlockquote().run(),'blockquote'],
  ['Bullets',ListBullets,()=>run().toggleBulletList().run(),'bulletList'],['Numbered list',ListNumbers,()=>run().toggleOrderedList().run(),'orderedList'],
  ['Checklist',ListChecks,()=>run().toggleTaskList().run(),'taskList'],['Divider',Minus,()=>run().setHorizontalRule().run()],
  ['Insert table',Table,()=>run().insertTable({rows:3,cols:3,withHeaderRow:true}).run(),'table'],
  ['Image',ImageSquare,()=>upload.current?.click()],['Link to a page, C4 or URL',LinkSimple,()=>setPicker(!picker),'link'],
 ];
 function link(href:string,label:string){
  if(!/^(https?:\/\/|mailto:|#\/space\/)/i.test(href)||/[\s\\]/.test(href))return report('Choose a page or enter an HTTPS URL.');
  if(editor.state.selection.empty){
   const before=editor.state.selection.$from.nodeBefore?.text;
   run().insertContent([...(before&&!/\s$/.test(before)?[{type:'text',text:' '}]:[]),
    {type:'text',text:label,marks:[{type:'link',attrs:{href}}]}]).unsetLink().run();
  }
  else run().setLink({href}).run();
  setPicker(false);setSearch('');
 }
 return <div className="pg-tools">
  <div><InsertIssue editor={editor}/><PageTemplates editor={editor} report={report}/>
   <select className="pg-template" aria-label="Embed live diagram" value="" onChange={event=>{
    run().insertContent([{type:'diagram',attrs:{id:event.target.value}},{type:'paragraph'}]).run();
   }}>
    <option value="" disabled>Live diagram…</option>
    {links.filter(l=>l.group==='View').map(l=><option key={l.href} value={decodeURIComponent(l.href.split('/').at(-1)!)}>{l.label}</option>)}
   </select><button title="Mention a member" aria-label="Mention a member" aria-pressed={mention} onClick={()=>setMention(!mention)}>@</button>{tools.map(([title,Icon,action,mark])=><button key={title} title={title} aria-label={title} aria-pressed={mark?editor.isActive(mark):undefined} onMouseDown={e=>e.preventDefault()} onClick={action}><Icon size={19}/></button>)}</div>
  {(mention||typed!==undefined)&&<div className="pg-people">
   {!members.length&&<small>No other members have access here.</small>}
   {members.filter(m=>m.name.toLowerCase().includes(typed?.toLowerCase()??'')).map(m=><button key={m.id} onMouseDown={e=>e.preventDefault()} onClick={()=>insertMember(m)}>@{m.name}</button>)}
  </div>}
  <input hidden ref={upload} type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={event=>{
   const file=event.target.files?.[0];event.target.value='';
   if(!file)return;
   if(file.size>1000000)return report('Choose an image smaller than 1 MB.');
   const reader=new FileReader();
   reader.onload=()=>run().setImage({src:String(reader.result),alt:file.name}).run();
   reader.readAsDataURL(file);
  }}/>
  {editor.isActive('table')&&<div>
   <button onClick={()=>run().addRowAfter().run()}>+ Row</button><button onClick={()=>run().addColumnAfter().run()}>+ Column</button>
   <button onClick={()=>run().deleteRow().run()}>Remove row</button><button onClick={()=>run().deleteColumn().run()}>Remove column</button>
   <button onClick={()=>run().toggleHeaderRow().run()}>Header</button><button onClick={()=>run().deleteTable().run()}>Delete table</button>
  </div>}
  {picker&&<section className="pg-picker">
   <input autoFocus aria-label="Link destination" placeholder="Search pages, views and elements or paste a URL" value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setPicker(false);}}/>
   {editor.isActive('link')&&<button onClick={()=>{run().extendMarkRange('link').unsetLink().run();setPicker(false);}}>Remove link</button>}
   {/^(https?:\/\/|mailto:|#\/space\/)/i.test(search)&&<button onClick={()=>link(search.trim(),search.trim())}>Insert URL</button>}
   {links.filter(l=>(l.group+' '+l.label).toLowerCase().includes(search.toLowerCase())).map(l=><button key={l.href} onClick={()=>link(l.href,l.label)}><small>{l.group}</small> {l.label}</button>)}
  </section>}
 </div>;
}

export function PageEditor({focusEnd,members,content,editing,links,comments,onReady,onDirty,onSelect,onThread,report}:{
 focusEnd?:boolean;members:PageMember[];content:JSONContent;editing:boolean;links:LinkOption[];comments:PageComment[];
 onReady:(editor:Editor)=>void;onDirty:()=>void;onSelect:(anchor:Anchor|null)=>void;onThread:(id:string)=>void;report:(message:string)=>void;
}){
 const editor=useEditor({
  extensions:[PageDirection,...pageExtensions(LiveDiagram,LiveIssue),Placeholder.configure({placeholder:({node})=>node.type.name==='heading'?'Page title':'Start writing…'}),...editing?[]:[highlights(comments)]],
  content,editable:editing,shouldRerenderOnTransaction:editing,
  onCreate:({editor})=>{onReady(editor);if(editing)editor.commands.focus(focusEnd?'end':'start');},
  onUpdate:()=>{if(editing)onDirty();},
  onSelectionUpdate:({editor})=>{
   if(editing)return;
   const {from,to}=editor.state.selection,quote=editor.state.doc.textBetween(from,to,'\n');
   onSelect(quote?{from,to,quote}:null);
  },
  editorProps:{attributes:{dir:'ltr','aria-label':'Page content'},handleClick:(_view,_pos,event)=>{
   const el=event.target as HTMLElement;
   const anchor=el.closest('a');
   if(anchor){
    event.preventDefault();
    if(!editing){
     const href=anchor.getAttribute('href')??'';
     if(href.startsWith('#/space/'))location.hash=href;
     else if(/^(https?:\/\/|mailto:)/i.test(href))window.open(href,'_blank','noopener,noreferrer');
    }
    return true;
   }
   const id=el.closest<HTMLElement>('[data-thread]')?.dataset.thread;
   if(id){onThread(id);return true;}
   return false;
  }},
 });
 return <>
  {editing&&editor&&<Toolbar members={members} editor={editor} links={links} report={report}/>}
  <EditorContent editor={editor} className="pg-content"/>
 </>;
}
