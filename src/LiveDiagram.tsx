import {createContext,useContext,useMemo} from 'react';
import {NodeViewWrapper,ReactNodeViewRenderer,type NodeViewProps} from '@tiptap/react';
import {DiagramCanvas} from './Canvas';
import {DiagramBlock} from '../shared/page-schema';
import type {Model} from '../shared/model';
import type {readLayoutState} from '../shared/layout-state';
import {modelUrl} from '../shared/pages';

export type LiveModel={model:Model;layout:ReturnType<typeof readLayoutState>;space:string};
export const ModelContext=createContext<LiveModel|null>(null);
function Diagram({node,editor,deleteNode}:NodeViewProps){
 const source=useContext(ModelContext);
 const view=source?.model.views.find(v=>v.id===node.attrs.id);
 const positions=useMemo(()=>new Map(Object.entries(source?.layout.layouts??{})),[source]);
 return <NodeViewWrapper className="pg-embed" contentEditable={false}>
  <div><strong>{view?.name??node.attrs.id}</strong>
   {source&&view&&<button type="button" onClick={()=>location.hash=modelUrl(source.space,'view',view.id)}>Open view ↗</button>}
   {editor.isEditable&&<button type="button" onClick={deleteNode}>Remove</button>}
  </div>
  {view&&source?<div className="pg-diagram">
   <DiagramCanvas key={view.id} readOnly model={source.model} view={view} positions={positions} connectionPorts={source.layout.connections}
    navigationRevision={0} selection={null} onLayoutSave={()=>{}} onEntity={()=>{}} onRelation={()=>{}}
    onNavigate={id=>location.hash=modelUrl(source.space,'view',id)}/>
  </div>:<p>{source?'View unavailable':'Loading diagram…'}</p>}
 </NodeViewWrapper>;
}
export const LiveDiagram=DiagramBlock.extend({addNodeView(){return ReactNodeViewRenderer(Diagram);}});
