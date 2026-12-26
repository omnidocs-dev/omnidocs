import {useEffect,useMemo,useRef,useState} from 'react';
import {ClockCounterClockwise,Play,Pause,SkipBack,SkipForward,X} from '@phosphor-icons/react';
import type {TimelineTarget} from "./TimelineButton";
import {keyOf,scopedMoments,previous,series,type Moment} from '../../shared/time-machine/timeline';
import {modules,type Kind} from '../../shared/engineering';
import {machine,type Snapshot} from './sources';
import {Changes,Preview} from './Preview';
import {Frame} from './Frame';
import {frameDelta} from './frame-delta';
import './timeline.css';

const kinds:Record<string,string>={table:'ERD',page:'Pages',architecture:'Architecture',proposal:'Proposals',git:'Git sync',sequence:'Sequences',machine:'State machines',wireframe:'Wireframes'};
const label=(k:string)=>kinds[k]??modules[k as Kind]?.[0]??k;
const stamp=(time:number)=>new Date(time).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
type Mode='Preview'|'Changes'|'Side by side';
export default function TimeMachine({space,initial,focus,view:targetView,title,close}:TimelineTarget & {close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 const api=useMemo(()=>machine(space),[space]);
 const [data,set]=useState<{events:Moment[];errors:string[]}>(),[filter,choose]=useState(focus||targetView?'@target':initial||'');
 const local=filter==='@target';
 const view=local?targetView:undefined;
 const [search,query]=useState(''),[selected,select]=useState(''),[playing,play]=useState(false),[speed,rate]=useState(1);
 const [mode,display]=useState<Mode>('Preview'),[anchor,mark]=useState('');
 type Loaded={key:string;event:string;delta?:ReturnType<typeof frameDelta>;from?:string;after?:Snapshot;before?:Snapshot;error?:string};
 const [loaded,show]=useState<Loaded>();
 const [exit,setExit]=useState<Loaded>();
 const list=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  let active=true;
  const dialog=ref.current!;dialog.showModal();
  api.list().then(result=>{
   if(!active)return;
   set(result);
  }).catch(()=>{if(active)set({events:[],errors:['Unable to load versions']});});
  return ()=>{active=false;dialog.close();};
 },[api]);
 const events=data?.events??[];
 const filtered=useMemo(()=>scopedMoments(events,local?initial:filter,local?focus:undefined).filter(e=>
  [e.title,e.author,e.label,e.detail,e.commit,label(e.kind)].join(' ').toLowerCase().includes(search.trim().toLowerCase())),[events,filter,search,focus,initial,local]);
 const i=selected?filtered.findIndex(e=>keyOf(e)===selected):-1;
 const index=i<0?filtered.length-1:i;
 const current=filtered[index];
 const history=local&&focus?scopedMoments(events,initial,focus):events;
 const related=current?history.filter(e=>series(e)===series(current)&&(e.at<current.at||e.at===current.at&&e.revision<current.revision&&current.kind!=='table')):[];
 const base=current?(related.find(e=>keyOf(e)===anchor)??previous(history,current)):undefined;
 const compare=mode!=='Preview'&&base;
 const prior=current&&!compare?previous(history,current):undefined;
 const key=current?JSON.stringify([filter,keyOf(current),compare?keyOf(compare):null]):'';
 const result=loaded?.key===key?loaded:undefined;
 function jump(n:number){play(false);select(keyOf(filtered[n]));}
 function reset(){play(false);select('');mark('');display('Preview');}
 useEffect(()=>{
  if(!current)return;
  list.current?.querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'});
  let active=true,finish:ReturnType<typeof setTimeout>|undefined;
  setExit(undefined);
  const event=keyOf(current);
  const timer=setTimeout(async()=>{
   try{
    const [after,before]=await Promise.all([api.read(current),compare?api.read(compare):prior?api.read(prior).catch(()=>undefined):undefined]);
    if(!active)return;
    const next:Loaded={key,event,after,before:compare?before:undefined};
    if(prior&&before){
     next.delta=frameDelta(before,after);
     next.from=prior.label+' · '+stamp(prior.at);
     if(loaded?.event===keyOf(prior)&&!loaded.before&&next.delta.cues.some(c=>c.tone==='removed')&&
       !matchMedia('(prefers-reduced-motion: reduce)').matches){
      setExit(next);
      finish=setTimeout(()=>{setExit(undefined);show(next);},650);
      return;
     }
    }
    show(next);
   }catch(e){if(active){show({key,event,error:e instanceof Error?e.message:'Snapshot unavailable'});play(false);}}
  },90);
  return ()=>{active=false;clearTimeout(timer);clearTimeout(finish);};
 },[api,key]);
 useEffect(()=>{
  if(!playing||!result?.after)return;
  if(index>=filtered.length-1){play(false);return;}
  const timer=setTimeout(()=>select(keyOf(filtered[index+1])),2000/speed);
  return ()=>clearTimeout(timer);
 },[index,playing,result,speed,filtered]);
 return <dialog className="tm-dialog studio" aria-label="Time Machine" ref={ref} onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>e.stopPropagation()}>
  <header><ClockCounterClockwise size={26}/><strong>Time Machine</strong>{local&&<bdi className="tm-scope">{title}</bdi>}<small>Read only</small>
   <button onClick={close}>Return to live <X size={17}/></button>
  </header>
  <div className="tm-body">
   <aside>
    <select aria-label="History section" value={filter} onChange={e=>{reset();choose(e.target.value);}}>
     {(focus||targetView)&&<option value="@target">This {targetView?'view':initial==='page'?'page':initial==='git'?'repository':'item'} · {title}</option>}
     <option value="">All workspace sections</option>
     {[...new Set([...events.map(e=>e.kind),...initial?[initial]:[]])].sort().map(k=><option key={k} value={k}>{label(k)}</option>)}
    </select>
    <input type="search" aria-label="Search timeline" placeholder="Title, author, commit…" value={search} onChange={e=>{reset();query(e.target.value);}}/>
    {data?.errors.map(e=><small key={e}>{e}</small>)}
    <div className="tm-events" ref={list}>
     {filtered.map((e,n)=><button key={keyOf(e)} aria-current={index===n} onClick={()=>jump(n)}>
      <small>{label(e.kind)} · {e.label} {e.pinned?'★':''}</small>
      <b dir="auto">{e.title}</b><time>{stamp(e.at)}</time>
     </button>).reverse()}
    </div>
   </aside>
   <section>
    {!current?<p role="status">{data?'No saved versions for this selection. Choose another section to explore history.':'Reading workspace history…'}</p>:<>
     <div className="tm-title"><div><b dir="auto">{current.title}</b>
      <small>{label(current.kind)} · {current.label} · {current.author} · {stamp(current.at)}</small></div>
      <div className="tm-tabs">{(['Preview','Changes','Side by side'] as const).map(m=>
       <button key={m} disabled={m!=='Preview'&&!base} aria-pressed={(base?mode:'Preview')===m} onClick={()=>{play(false);display(m);}}>{m}</button>)}</div>
     </div>
     {compare&&<label className="tm-compare">Compare from
      <select aria-label="Comparison version" value={keyOf(compare)} onChange={e=>{play(false);mark(e.target.value);}}>
       {related.map(e=><option key={keyOf(e)} value={keyOf(e)}>{e.label} · {e.title} · {stamp(e.at)}</option>)}
      </select> to {current.label}</label>}
     <div className="tm-stage" aria-busy={!result}>
      {!result&&loaded?.after?<Frame key={loaded.key} space={space} data={loaded.after} view={view} delta={exit?.delta??loaded.delta} from={loaded.from} leaving={!!exit}/>:
      result?.error?<p role="alert">{result.error}</p>:!result?.after?<p role="status">Loading snapshot…</p>:
       !result.before?<Frame key={result.key} space={space} data={result.after} view={view} delta={result.delta} from={result.from}/>:mode==='Changes'?<Changes before={result.before} after={result.after}/>:<>
        {result.before&&<Preview space={space} data={result.before} view={view}/>}
        <Preview space={space} data={result.after} view={view}/>
       </>}
     </div>
    </>}
   </section>
  </div>
  {current&&<footer>
   <button disabled={!index} aria-label="Previous event" onClick={()=>jump(index-1)}><SkipBack/></button>
   <button disabled={filtered.length<2} aria-label={playing?'Pause timeline':'Play timeline'} onClick={()=>{
    if(!playing&&index===filtered.length-1)select(keyOf(filtered[0]));play(!playing);
   }}>{playing?<Pause weight="fill"/>:<Play weight="fill"/>}</button>
   <button disabled={index===filtered.length-1} aria-label="Next event" onClick={()=>jump(index+1)}><SkipForward/></button>
   <select aria-label="Playback speed" value={speed} onChange={e=>rate(Number(e.target.value))}>{[0.5,1,2,4].map(v=><option value={v} key={v}>{v}×</option>)}</select>
   <div className="tm-track"><input aria-label="Timeline" type="range" min="0" max={Math.max(1,filtered.length-1)} value={index} disabled={filtered.length<2}
    aria-valuetext={current.title+' '+stamp(current.at)} onChange={e=>jump(Number(e.target.value))}/>
    <div><time>{stamp(filtered[0].at)}</time><strong>{index+1} / {filtered.length}</strong><time>{stamp(filtered.at(-1)!.at)}</time></div>
   </div>
  </footer>}
 </dialog>;
}
