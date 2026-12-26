import {lazy,Suspense,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {LockSimple,X} from '@phosphor-icons/react';
import {RepoFileIcon,fileType} from './RepoFileIcon';
import {pageRequest} from './page-client';

const Editor=lazy(()=>import('./RepoEditor'));
export type PreviewTarget={id:string;sha:string;path:string;line?:number;end?:number};
export function RepoPreview({space,file,csrf,close}:{space:string;file:PreviewTarget;csrf?:string|null;close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const [data,set]=useState<{image?:string;text?:string;error?:string}>({});
 const {id,sha,path,line,end}=file;
 useEffect(()=>{
  const dialog=ref.current!;
  dialog.showModal();
  let active=true;
  async function load(){
   const token=csrf||(await pageRequest<{csrf:string}>('/api/auth/me')).csrf;
   if(!active)return;
   const result=await pageRequest<{image?:string;text?:string}>('/api/spaces/'+space+'/code-index/preview',token,{id,sha,path});
   if(active)set(result);
  }
  void load().catch(e=>{if(active)set({error:e.message});});
  return ()=>{active=false;dialog.close();};
 },[space,csrf,id,sha,path]);
 return createPortal(<dialog className="repo-preview" ref={ref} aria-label={'Preview '+path} onCancel={e=>{e.preventDefault();close();}}>
  <header><RepoFileIcon path={path}/><strong title={path} dir="ltr">{path}</strong>
   <LockSimple size={15}/>Read only
   <button onClick={close} aria-label="Close file preview"><X size={20}/></button>
  </header>
  {data.error?<p role="alert">{data.error}</p>:data.image?<img src={data.image} alt={path}/>:data.text!==undefined?
   <Suspense fallback={<p>Loading editor…</p>}><Editor path={path} text={data.text} line={line} end={end}/></Suspense>:<p role="status">Loading file…</p>}
  <footer><code>{sha.slice(0,12)}</code>{line&&<span>Line {line}{end&&end!==line?'–'+end:''}</span>}
   {data.text!==undefined&&<><span>Ctrl / ⌘ F · Find</span><span>{fileType(path).language} · UTF-8</span></>}
  </footer>
 </dialog>,document.body);
}
