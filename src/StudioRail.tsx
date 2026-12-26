import {BookOpen,Books,Files,Graph,Kanban,MagnifyingGlass,Question,Stack} from '@phosphor-icons/react';
import brand from './assets/brand/omnidocs-mark.svg';

export type StudioTool='architecture'|'pages'|'catalog'|'work'|'files'|'search'|'help';
type Props={
 active?:StudioTool;
 workspace:boolean;
 locked?:boolean;
 expanded?:'architecture'|'pages';
 select:(tool:StudioTool)=>void;
};

export function StudioRail({active,workspace,locked,expanded,select}:Props){
 function tool(id:StudioTool,Icon:typeof Stack,title:string,label=title){
  const panel=id==='architecture'||id==='pages';
  return <button type="button" className={'rail-button'+(active===id?' active':'')}
   aria-label={label} title={title} aria-expanded={panel?expanded===id:undefined}
   aria-current={active===id?'true':undefined} disabled={locked&&(id==='catalog'||id==='work')}
   onClick={()=>select(id)}><Icon size={23}/></button>;
 }
 return <nav className="rail" aria-label="Studio tools">
  {tool('architecture',Stack,'Architecture explorer','Show architecture explorer')}
  {workspace&&<>
   {tool('pages',BookOpen,'Pages')}
   {tool('catalog',Graph,'Catalog & knowledge graph')}
   {tool('work',Kanban,'My workspace & engineering')}
   <span className="rail-divider"  aria-hidden="true"/>
  </>}
  {tool('files',Files,'Markdown files','Browse Markdown files')}
  {tool('search',MagnifyingGlass,'Search model')}
  <div className="rail-bottom">
   {typeof location!=='undefined'&&location.protocol!=='file:'&&<button type="button" className="rail-button" title="Handbook (F1)" aria-label="Open handbook" onClick={()=>window.dispatchEvent(new Event('omnidocs:handbook'))}><Books size={23}/></button>}
   {tool('help',Question,'Studio guide','Open studio guide')}
   <span className="avatar" aria-label="OmniDocs"><img src={brand} alt="" width="28" height="28"/></span>
  </div>
 </nav>;
}
