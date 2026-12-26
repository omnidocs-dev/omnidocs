import {useState} from 'react';
import {ArrowRight,Buildings,ClockCounterClockwise,PushPin,ShieldCheck,UsersThree,ArrowCounterClockwise,Check} from '@phosphor-icons/react';

const topics=[
 {title:'Version history & pins',Icon:ClockCounterClockwise,copy:'Compare published versions of a page, diagram or catalog item. Owners can pin important versions to keep them when older revisions expire.'},
 {title:'Organization SSO',Icon:ShieldCheck,copy:'Connect each organization to ZITADEL. A verified email domain and an allowed IP address guide members to the right sign-in page.'},
 {title:'Member activity reports',Icon:UsersThree,copy:'Organization owners can see who’s online, estimate active time and trace changes to a project, space and version. Reports include successful and failed sign-ins.'},
];
const people=[
 {name:'Maya Chen',online:true,time:'2h 18m',changes:6,success:2,failed:0,method:'SSO',item:'Payment retries · v12',action:'Published a page'},
 {name:'Leo Park',online:false,time:'48m',changes:3,success:1,failed:1,method:'Password',item:'Order lifecycle · v5',action:'Edited a state machine'},
];
const initial=[
 {id:12,author:'Maya',text:'Retry twice before showing an error.'},
 {id:11,author:'Leo',text:'Retry once before showing an error.'},
 {id:10,author:'Maya',text:'Show an error immediately.'},
];
export function LandingTeams(){
 const [topic,choose]=useState(0),[member,pick]=useState(0),[office,network]=useState(true);
 const [pinned,pin]=useState([11]),[selected,select]=useState(11),[restored,restore]=useState(false);
 const person=people[member],source=initial.find(v=>v.id===selected)!;
 const versions=restored?[{...source,id:13,author:'You'},...initial]:initial;
 return <section id="od-teams" aria-labelledby="od-teams-title"><div className="od-wrap">
  <div>
   <h2 id="od-teams-title">Who changed checkout?</h2>
   <p>Follow a change from sign-in to publication in the OmniDocs team service.</p>
   <div className="od-steps" role="group" aria-label="Team features">{topics.map(({title,Icon},i)=>
    <button key={title} aria-pressed={i===topic} onClick={()=>choose(i)}><Icon size={23} weight="duotone"/>{title}<ArrowRight size={19}/></button>)}</div>
  </div>
  <div className="od-inspect">
   <div className="od-bar"><Buildings size={22} weight="duotone"/>Orbit Commerce<small>Interactive demo</small></div>
   <div className="od-team-demo">
    {topic===0?<><h3>Payment retries</h3>
     <div className="od-revisions">{versions.map(v=>{
      const kept=pinned.includes(v.id);
      return <div key={v.id} className={kept?'kept':''}>
       <strong>v{v.id}</strong>
       <div><b>{v.author}{v.id===versions[0].id?' · Current':''}</b><p>{v.text}</p></div>
       <button aria-pressed={kept} aria-label={(kept?'Unpin':'Pin')+' version '+v.id} onClick={()=>pin(kept?pinned.filter(n=>n!==v.id):[...pinned,v.id])}>
        <PushPin weight={kept?'fill':'regular'} size={18}/>{kept?'Pinned':'Pin'}</button>
      </div>;
     })}</div>
     <div className="od-team-options">{restored?<><span role="status"><Check weight="bold"/> Restored v{selected} as v13</span>
      <button onClick={()=>{restore(false);select(11);pin([11]);}}>Reset demo</button></>:<>
      <select aria-label="Version to restore" value={selected} onChange={e=>select(Number(e.target.value))}>{initial.slice(1).map(v=><option key={v.id} value={v.id}>v{v.id} · {v.author}</option>)}</select>
      <button onClick={()=>restore(true)}><ArrowCounterClockwise size={18}/>Restore as v13</button></>}</div>
    </>:topic===1?<><h3>Sign in to Orbit Commerce</h3>
     <p>maya@orbit.example</p>
     <div className="od-team-options" role="group" aria-label="Example network">
      <button aria-pressed={office} onClick={()=>network(true)}>Office network</button>
      <button aria-pressed={!office} onClick={()=>network(false)}>Outside the office</button>
     </div>
     <div className="od-team-result" role="status"><b>{office?'Continue with ZITADEL SSO':'Continue with a password'}</b>
      <p>{office?'The domain and IP match one organization. After sign-in, OmniDocs checks Maya’s verified email and membership.':'This IP is outside the organization’s allowed range. Maya can still use a password if she has one.'}</p>
     </div>
    </>:<><h3>Activity today</h3>
     <div className="od-team-options" role="group" aria-label="Example member">{people.map((p,i)=><button key={p.name} aria-pressed={member===i} onClick={()=>pick(i)}>{p.name}</button>)}</div>
     <div aria-live="polite">
      <div className="od-team-stats"><span><b>{person.online?'Online':'Offline'}</b>Status</span><span><b>{person.time}</b>Active time</span><span><b>{person.changes}</b>Changes</span></div>
      <p>{person.method} sign-ins · {person.success} successful · {person.failed} failed</p>
      <div className="od-team-result"><small>Storefront / Checkout</small><b>{person.item}</b><p>{person.action}</p></div>
     </div>
    </>}
   </div>
   <p className="od-team-note">{topics[topic].copy}</p>
  </div>
 </div></section>;
}
