import StarterKit from '@tiptap/starter-kit';
import {TableKit} from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';

export const pageExtensions=()=>[
 StarterKit.configure({link:{openOnClick:false,HTMLAttributes:{target:null,rel:'noopener noreferrer'},defaultProtocol:'https'}}),
 TableKit,TaskList,TaskItem.configure({nested:true}),Highlight,Image.configure({allowBase64:true}),
];
