import {Node} from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {TableKit} from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';

const Mention=Node.create({
 name:'mention',inline:true,group:'inline',atom:true,
 addAttributes:()=>({id:{default:null},label:{default:''}}),
 parseHTML:()=>[{tag:'span[data-mention]',getAttrs:el=>({id:el.dataset.mention,label:el.textContent?.slice(1)})}],
 renderHTML:({node})=>['span',{'data-mention':node.attrs.id,class:'pg-mention'},'@'+node.attrs.label],
 renderText:({node})=>'@'+node.attrs.label,
});

export const DiagramBlock=Node.create({
 name:'diagram',group:'block',atom:true,draggable:true,
 addAttributes:()=>({id:{default:null}}),
 parseHTML:()=>[{tag:'div[data-diagram]',getAttrs:el=>({id:el.dataset.diagram})}],
 renderHTML:({node})=>['div',{'data-diagram':node.attrs.id},'Diagram · '+node.attrs.id],
});

export const JiraBlock=Node.create({
 name:'jiraIssue',group:'block',atom:true,draggable:true,
 addAttributes:()=>({site:{default:null},key:{default:null}}),
 renderHTML:({node})=>['div',{'data-jira-key':node.attrs.key},'Jira · '+node.attrs.key],
 renderText:({node})=>node.attrs.key,
});
export const pageExtensions=(diagram=DiagramBlock,jira=JiraBlock)=>[
 jira,
 Node.create({
  name:'reference',group:'block',atom:true,
  addAttributes:()=>({category:{default:'Proposed'}}),
  renderHTML:({node})=>['div',{class:'pg-reference'},(node.attrs.category==='API reference'?'':'ADR · ')+node.attrs.category],
  renderText:({node})=>node.attrs.category,
 }),
 diagram,
 Mention,
 StarterKit.configure({link:{openOnClick:false,HTMLAttributes:{target:null,rel:'noopener noreferrer'},defaultProtocol:'https'}}),
 TableKit,TaskList,TaskItem.configure({nested:true}),Highlight,Image.configure({allowBase64:true}),
];
