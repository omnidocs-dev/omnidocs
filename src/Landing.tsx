import {LandingTeams} from './LandingTeams';
import {Analytics} from './Analytics';
import {useEffect,useLayoutEffect,type CSSProperties,useRef,useState} from 'react';
import {Play,ShieldCheck,ArrowRight,ArrowLeft,Target,Graph,UsersThree,Code,Check,ArrowUp,ArrowsOut,User,Globe,HardDrives,Database,Queue,Cube,TreeStructure,Cloud,FlowArrow,Plus,X,CursorClick,List} from '@phosphor-icons/react';
import brand from './assets/brand/omnidocs-mark.svg';
import studio from '../docs/images/studio.webp';
import deployment from '../docs/images/deployment.webp';
import processView from '../docs/images/checkout-process.webp';
import {CheckoutExample,PaymentExample,FeatureGallery,TourPlayer,intro,type Tour} from './LandingExamples';
import sequence from '../docs/images/orbit-sequence.png';
import erd from '../docs/images/orbit-erd.png';
import wireframes from '../docs/images/orbit-wireframes.png';
import states from '../docs/images/orbit-states.png';
import pages from '../docs/images/orbit-pages.png';
import {ImpactExample} from './LandingImpact';
import timeMachine from "../wiki/images/time-machine.png";
import {ClockCounterClockwise,ArrowsLeftRight,Notebook,Path,FrameCorners} from '@phosphor-icons/react';
import './landing.css';

const nodes=[
 {name:'Customer',type:'Person',Icon:User,detail:'Browses the catalog and places an order through the storefront.'},
 {name:'Web Storefront',type:'React · TypeScript',Icon:Globe,detail:'Sends the cart, customer ID and shipping address to the checkout API over HTTPS.'},
 {name:'Backend API',type:'Go · HTTP',Icon:HardDrives,detail:'Coordinates payment and inventory, saves the order and publishes an event.'},
 {name:'Commerce DB',type:'PostgreSQL 16',Icon:Database,detail:'Stores products, inventory and orders, including payment references and order status.'},
 {name:'Order events',type:'RabbitMQ',Icon:Queue,detail:'Delivers order events to the fulfillment worker over AMQP.'},
];
const views=[
 {title:'Architecture',Icon:TreeStructure,image:studio,alt:'Orbit Commerce container view with a workspace tree and linked code',copy:'Start with a C4 system map. Expand the backend into components and follow a handler to its source file.'},
 {title:'Deployment',Icon:Cloud,image:deployment,alt:'Production deployment diagram for the checkout data path',copy:'Follow a request through ingress, services and pods. See where the application runs and which storage it depends on.'},
 {title:'Business processes',Icon:FlowArrow,image:processView,alt:'Checkout BPMN diagram with tasks and decision points',copy:'Trace checkout in BPMN, from placing an order to accepting it. Jump from a task to the service that handles it.'},
 {title:'Sequence',Icon:ArrowsLeftRight,image:sequence,alt:'Payment authorization calls and replies between the storefront, checkout API and gateway',copy:'Pick participants from the workspace. Write on the arrows, reorder messages and add branches for retries or timeouts.'},
 {title:'ERD',Icon:Database,image:erd,alt:'Customers, orders and payments tables joined by foreign keys',copy:'Import SQL or edit columns on the canvas. Drag between columns to show exactly how a payment belongs to an order.'},
 {title:'State machines',Icon:Path,image:states,alt:'Order lifecycle with the Pay guard and simulation history',copy:'Follow an order from Draft to Paid or Cancelled. Change the inputs and see which events the current state allows.'},
 {title:'Wireframes',Icon:FrameCorners,image:wireframes,alt:'Checkout and receipt screens with the Pay button linked to a guarded transition and a nested screen tree in the sidebar',copy:'Select the Pay button to see its rules. Try a payment in the prototype, then follow the successful path to the receipt.'},
 {title:'Pages',Icon:Notebook,image:pages,alt:'A decision about payment retries in the Orbit Commerce page tree',copy:'Keep the reasoning behind a payment retry next to the services it affects. Edit a shared draft, discuss a passage and compare published versions.'},
 {title:'Time Machine',Icon:ClockCounterClockwise,image:timeMachine,alt:'Time Machine highlighting an added tracking column, a changed amount and a removed note in the ERD',copy:'Open Time Machine on a page or diagram. Play through saved versions and see what changed, who changed it and when.'},
] as const;
const featuredQuestions=[
 ['Do I need to write Markdown to get started?','You can create a space and add elements and connections directly on the canvas. If you already have documents, import a folder that follows the OmniDocs Markdown format.'],
 ['Can I use OmniDocs on my own machine?','Yes. Local Studio opens a folder of architecture documents on your machine. The hosted service adds team accounts, access controls and review history.'],
 ['Can I share diagrams outside my team?','Yes. Create a read-only link for a space. You can restrict it to specific email addresses, set an expiry or revoke the link. Shared diagrams do not grant access to workspace Pages.'],
 ['Can I test a wireframe without calling a live API?','Yes. In the team service, run a prototype with local form data and mock API responses. Try a failed payment, change the amount and check which state transition is allowed.'],
 ['What can I self-host?','Run the team service on your infrastructure with Docker, PostgreSQL and HTTPS. Personal mode uses SQLite. Local Studio works with Markdown folders and has a smaller feature set than the service.'],
];
const questions=[
 ...featuredQuestions,
 ['Can I bring an existing Structurizr model?','OmniDocs reads supported Structurizr JSON snapshots embedded in Markdown. Import the folder into a project to validate the documents before creating a space.'],
 ['Can I move a workspace between projects?','The space creator can export published architecture documents as an .omnidocs.json file. Import it into a project you own to start an independent copy. Pages, drafts, prior history and permissions stay in the original space.'],
 ['What can I see on a connection?','Select a connection in Studio to inspect its direction, protocol and documented payload. For example, the checkout request includes a cart ID and shipping address.'],
 ['What happens when I simulate a payment?','The simulator checks conditions against values you enter. It shows which transitions are available and records the steps in your session. It never charges a card, calls a payment API or publishes an event.'],
 ['Does impact analysis predict outages?','It follows the dependencies recorded in your model. Use the results to plan a review with the affected teams. Missing connections and runtime failures still need investigation.'],
 ['What does the optional AI assistant see?','When you send a question, OmniDocs sends it with up to six matching titles and excerpts you can access to the configured endpoint. You can inspect the supporting sources.'],
 ['How long does OmniDocs keep versions?','The organization owner’s plan sets the number of versions and how long they stay. Older revisions can expire at either limit. The current version, pinned versions and release snapshots remain available. Restoring an earlier version creates a new revision.'],
 ['Can each organization use its own SSO?','Yes. An organization can connect its own ZITADEL provider after the operator verifies its domain. Members can start with their work email or use a direct link. Owners can limit SSO to approved IP addresses.'],
 ['How is active time measured?','The team service estimates time from activity signals in a focused tab. Overlapping tabs count once per organization. Owners can filter reports by member for today or the last 7, 30 or 90 days.'],
];

function Sketches(){
 return <div aria-hidden="true" className="od-art">
  <svg viewBox="0 0 220 260" fill="none">
   <path d="M92 138C163 146 55 236 128 224C174 217 169 152 139 169C110 188 179 208 208 182" strokeDasharray="6 7"/>
   <path d="m193 181 16 1-6 15"/>
   <g transform="rotate(-13 80 94)">
    <path d="M39 48 101 46 128 76 129 149 39 150Z" fill="#ffc35f"/>
    <path d="M33 42Q59 40 95 41L122 70 123 143Q81 141 33 144Z" fill="#fffef9"/>
    <path d="M95 41 94 71 122 70" fill="#ffe2a0"/>
    <path d="M51 66h24M51 79l35-1"/>
    <text x="46" y="120" stroke="none" fill="currentColor" fontSize="32" fontWeight="800">.md</text>
   </g>
   <path d="m15 50-10-6m22-7-8-16m22 7 1-12"/>
  </svg>
  <svg viewBox="0 0 220 260" fill="none">
   <path d="M12 220C39 147 133 244 140 151" strokeDasharray="6 7"/>
   <g transform="rotate(10 132 93)">
    {[['#cbd9f2',60],['#c5e1d7',30],['#ffc35f',0]].map(([fill,y])=><g key={fill} transform={`translate(0 ${y})`}>
     <path d="M62 64 126 36 192 64 192 73 127 104 62 74Z" fill={String(fill)}/>
     <path d="M63 64 127 95 192 64M127 95v9"/>
    </g>)}
   </g>
   <path d="M43 32q0 17 15 18-15 2-16 18-1-16-16-18 15-1 17-18Z" fill="#ffc35f"/>
   <path d="m180 27 4-14m7 21 12-10m-3 22 13-2"/>
  </svg>
 </div>;
}

function SystemMap(){
 const [active,select]=useState<number|null>(null);
 return <section className="od-map" aria-label="Interactive example">
  <div className="od-bar"><Cube size={23} weight="duotone"/>Orbit Commerce <span>/</span> <small>Container view</small>
   <span className="od-hint"><CursorClick size={18}/> Select a node</span></div>
  <div className="od-graph">
   <svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">
    <defs><marker id="od-tip" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M1 1L7 4 1 7" fill="none" stroke="#514d46" strokeWidth="1.5"/></marker></defs>
    {['M182 150H274','M458 150H550','M734 150H770Q780 150 780 140V85Q780 75 790 75H818','M734 150H770Q780 150 780 160V215Q780 225 790 225H818'].map((d,i)=><path key={i} d={d} fill="none" stroke="#514d46" strokeWidth="2" markerEnd="url(#od-tip)"/>)}
   </svg>
   <span className="od-protocol">HTTPS</span><span className="od-protocol">REST</span>
   {nodes.map(({name,type,Icon},i)=><button type="button" className={'od-node od-n'+i} key={name} aria-pressed={active===i} onClick={()=>select(active===i?null:i)}>
    <Icon size={34} weight="duotone"/><strong>{name}</strong><small>{type}</small>
   </button>)}
  </div>
  <div className="od-detail" aria-live="polite">{active===null?<><FlowArrow size={20}/> Follow a checkout from the storefront to the database.</>:<><strong>{nodes[active].name}</strong>{nodes[active].detail}<button aria-label="Clear selection" onClick={()=>select(null)}><X size={18}/></button></>}</div>
 </section>;
}

const useCases = [
 {
  slug:'cto', role:'CTO', Icon:Graph, color:'#c5e1d7', demo:ImpactExample,
  question:'What could break if we change this API?',
  summary:'Use impact analysis to find the teams that need to review a change before release.',
  what:'Identify which apps depend on the checkout API.',
  when:'Run this check before removing a field from the checkout response.',
  how:'In Impact analysis, select “Change the checkout response” and review the direct callers.',
  decision:'Ask the web and mobile teams to check their confirmation screens before removing the field. The map only shows dependencies your team has recorded.',
  path:['Checkout API','Web storefront','Mobile app'], tools:[
   {title:'Architecture',copy:'Find the API and its callers in the C4 model. Check for consumers missing from the impact analysis.'},
   {title:'Deployment',copy:'Locate the services behind the public endpoint and identify where the release would run.'},
   {title:'Pages',copy:'Record the decision and link the affected views so reviewers can check the same evidence.'}
  ]
 },
 {
  slug:'product-owner',role:'Product Owner',Icon:Target,color:'#ffdf9e',demo:PaymentExample,
  question:'When should a customer be able to pay?',
  summary:'Turn an acceptance criterion into a rule the whole team can try before development.',
  what:'Define when a customer can pay for a $100 order.',
  when:'Test the rule before the team builds the checkout screen.',
  how:'Try $80 and $100, toggle “Payment approved” and check when “Simulate Pay” becomes available.',
  decision:'Agree on three acceptance tests. An incomplete amount stays unpaid. A full amount without approval stays unpaid. A full, approved payment can move to Paid.',
  path:['Order total','Approval','Pay enabled'],tools:[
   {title:'State machines',copy:'Model the Pay transition with both conditions so a missing approval blocks it.'},
   {title:'Wireframes',copy:'Link the Pay button to the rule and test the receipt screen with a mock response.'},
   {title:'Business processes',copy:'Walk through the checkout process with support and agree on the next step for a declined payment.'}
  ]
 },
 {
  slug:'engineering-manager',role:'Engineering Manager',Icon:UsersThree,color:'#cbd9f2',demo:LandingTeams,
  question:'Who changed the retry policy?',
  summary:'Compare published versions and find the author before your team acts on conflicting instructions.',
  what:'Find out who changed the number of payment retries and what they published.',
  when:'Check the policy when support expects one retry and engineering expects two.',
  how:'Open Time Machine on the retry policy page. Choose Side by side to compare v11 and v12 and check who published each version.',
  decision:'Version 12 says to retry twice. Confirm that decision with Maya before updating the runbook. Restoring version 11 creates a new revision and keeps the history.',
  path:['One retry','Two retries','Review with Maya'],tools:[
   {title:'Time Machine',copy:'Replay the policy edits. Green marks additions, red marks removals and amber highlights edited diagram elements.'},
   {title:'Pages',copy:'Keep the policy and reviewer comments together. Pin the version that goes with the release.'},
   {title:'Sequence',copy:'Compare the approved retry count with the payment sequence and flag any mismatch for engineering.'}
  ]
 },
 {
  slug:'architect',role:'Software Architect',Icon:TreeStructure,color:'#f7cabb',demo:CheckoutExample,
  question:'Which payment data crosses each boundary?',
  summary:'Follow a request through a data flow and check the payload at each handoff.',
  what:'Trace which payment details reach the gateway, database and order event.',
  when:'Review the data flow before approving a change to the payment contract.',
  how:'Look for the payment token in “Authorize payment”, “Save order” and “Publish event”.',
  decision:'The example sends a payment token to the gateway and stores a payment reference with the order. Check that the event schema excludes the token before approving the contract.',
  path:['Payment token','Gateway','Reference'],tools:[
   {title:'Sequence',copy:'Identify the caller and gateway and check the order of the authorization and persistence steps.'},
   {title:'ERD',copy:'Inspect the order table and its payment reference. Compare the fields with the API contract.'},
   {title:'Deployment',copy:'Check which runtime services can reach the database and which connect to the external provider.'}
  ]
 },
 {
  slug:'developer',role:'Developer',Icon:Code,color:'#dfd2f3',demo:SystemMap,
  question:'Where do I start on my first ticket?',
  summary:'Use a system map and linked code to trace a feature from the screen to the service that owns it.',
  what:'Find the service that publishes the order event after checkout.',
  when:'Start here when your first ticket reports missing order confirmations.',
  how:'Select Web Storefront, Backend API and Order events on the map to see what each one does.',
  decision:'Start by checking whether the backend published the order event. If it did, follow the consumer link and check the receipt service with its owner.',
  path:['Storefront','Backend API','Order events'],tools:[
   {title:'Architecture',copy:'Open the backend component and follow its linked handler to the source file.'},
   {title:'Sequence',copy:'Find where the checkout request finishes and which steps run after payment.'},
   {title:'Pages',copy:'Read the service runbook and document the missing link you wish you had on day one.'}
  ]
 }
] satisfies Array<{
 slug:string;role:string;Icon:typeof Graph;color:string;demo:()=>React.JSX.Element;
 question:string;summary:string;what:string;when:string;how:string;decision:string;path:string[];
 tools:{title:typeof views[number]['title'];copy:string}[];
}>;
type UseCase=typeof useCases[number];
const home='#/landing';
const caseUrl=(item:UseCase)=>home+'/use-cases/'+item.slug;
function RolePicker({selected,choose}:{selected:UseCase;choose:(item:UseCase)=>void}){
 return <section tabIndex={-1} id="od-roles" className="od-roles" aria-labelledby="od-role-title">
  <h2 id="od-role-title">Explore use cases by role</h2>
  <div className="od-role-list">
   {useCases.map(item=><button key={item.slug} style={{'--wash':item.color} as CSSProperties}
    aria-pressed={item===selected} aria-controls="od-brief" onClick={()=>choose(item)}>
    <item.Icon size={34} weight="duotone"/>{item.role}<Check size={14} weight="bold"/>
   </button>)}
  </div>
  <div id="od-brief" style={{'--wash':selected.color} as CSSProperties}>
   <div aria-live="polite" aria-atomic="true">
    <h3>{selected.question}</h3>
    <p>{selected.summary}</p>
   </div>
   <a className="od-start" href={caseUrl(selected)}>Explore use case <ArrowRight weight="bold"/></a>
   <div className={'od-path '+(selected.slug==='cto'?'fork':'')} key={selected.slug} aria-hidden="true">
    {selected.slug==='cto'&&<svg viewBox="0 0 100 100" preserveAspectRatio="none">
     <path d="M0 50H31Q44 50 44 37V13Q44 4 57 4H95M31 50Q44 50 44 63V87Q44 96 57 96H95M84 0L96 4L84 9M84 91L96 96L84 100"/>
    </svg>}
    {selected.path.map((label,i)=><span key={label}>{i===0?<selected.Icon size={24}/>:null}{label}</span>)}
   </div>
  </div>
 </section>;
}
function Studio({item}:{item?:UseCase}){
 const [view,setView]=useState(0);
 const dialog=useRef<HTMLDialogElement>(null);
 const gallery=item?item.tools.map(tool=>({...views.find(v=>v.title===tool.title)!,copy:tool.copy})):views;
 const current=gallery[view];
 const example=useCases.find(c=>c.tools.some(tool=>tool.title===current.title))!;
 return (
   <section id="od-product" className="od-wrap od-product">
    <div><h2>{item?'Tools for this use case':'Inside the Studio'}</h2>
    {gallery.map(({title,Icon},i)=><button key={title} aria-pressed={view===i} onClick={()=>setView(i)}>
     <Icon size={25} weight="duotone"/>{title}<ArrowRight size={20}/>
    </button>)}</div>
    <figure>
     <button className="od-shot" aria-label={'Enlarge '+current.title+' screenshot'} onClick={()=>dialog.current?.showModal()}>
      {gallery.map(({image,alt},i)=><img key={image} loading="lazy" src={image} alt={alt} aria-hidden={i!==view}/>)}
      <ArrowsOut size={40}/>
     </button>
     <figcaption className="od-view-copy" aria-live="polite" aria-atomic="true">
      {gallery.map(({title,copy},i)=><span key={title} aria-hidden={i!==view}>{copy}</span>)}
      {!item&&<a href={caseUrl(example)}>{example.role} use case <ArrowRight/></a>}
     </figcaption>
    </figure>
    <dialog ref={dialog} aria-label={current.title} onClick={()=>dialog.current?.close()}><button autoFocus aria-label="Close preview"><X size={24}/></button><img src={current.image} alt={current.alt}/></dialog>
   </section>

 );
}
function CasePage({item}:{item:UseCase}){
 const Demo=item.demo;
 return <>
  <section className="od-case-head od-intro">
   <div className="od-wrap">
    <a href={home+'/roles/'+item.slug}><ArrowLeft/>Use cases</a>
    <div><item.Icon size={34} weight="duotone" style={{background:item.color}}/>{item.role}</div>
    <h1>{item.question}</h1>
    <p><strong>Orbit Commerce</strong> · Sample workspace</p>
    <dl className="od-case-guide" style={{'--wash':item.color} as CSSProperties}>
     <div><dt>What</dt><dd>{item.what}</dd></div>
     <div><dt>When</dt><dd>{item.when}</dd></div>
     <div><dt>How</dt><dd>{item.how}</dd></div>
    </dl>
   </div>
  </section>
  <div className={'od-example od-'+item.slug}><Demo/></div>
  <aside className="od-takeaway od-wrap"><h2>Next decision</h2><p>{item.decision}</p></aside>
  <Studio item={item}/>
  <div className="od-more od-wrap">
   <a href={home+'/roles/'+item.slug}><ArrowLeft/>Choose another role</a>
   <a href={home+'/features'}>All features <ArrowRight/></a>
  </div>
 </>;
}

export default function Landing({local=false}:{local?:boolean}){
 const [hash,setHash]=useState(location.hash);
 const [selected,choose]=useState(useCases[0]);
 const [tour,watch]=useState<Tour>();
 const [menu,setMenu]=useState(false);
 const page=useRef<HTMLDivElement>(null);
 const [,section,slug]=hash.replace(/^#\/?/,'').split('/');
 const role=useCases.find(item=>item.slug===slug);
 const item=section==='use-cases'?role:undefined;
 const features=section==='features';
 const faq=section==='faq';
 const target=section==='roles'||section==='studio'?section:'top';
 const title=item?item.role+' use case':features?'All features':faq?'Common questions':'Connected engineering documentation';
 useEffect(()=>{
  const change=()=>{setHash(location.hash);setMenu(false);watch(undefined);};
  window.addEventListener('hashchange',change);
  return ()=>window.removeEventListener('hashchange',change);
 },[]);
 function jump(id:string){
  if(id!=='top'&&hash!==home+'/'+id)return;
  setMenu(false);
  page.current?.querySelector<HTMLElement>('#od-'+id)?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
 }
 useLayoutEffect(()=>{
  const previous=document.title;
  document.title=title+' — OmniDocs';
  if(role)choose(role);
  const el=page.current?.querySelector<HTMLElement>('#od-'+target);
  if(section)page.current?.querySelector<HTMLElement>(target==='top'?'main':'#od-'+target)?.focus({preventScroll:true});
  el?.scrollIntoView({behavior:'instant'});
  return ()=>{document.title=previous;};
 },[hash,role,target,title]);
 const logo=<a className="od-logo" href={home} onClick={()=>jump('top')}><img src={brand} width="38" height="38" alt=""/>omnidocs.</a>;
 const start=<a className="od-start" href={local?'#/':'#/register'}>{local?'Open Studio':'Get started'} <ArrowRight weight="bold" size={18}/></a>;
 return <div className="od-home" ref={page}>
  <header id="od-top"><div className="od-wrap">{logo}
   <nav aria-label="Main" className={menu?'open':''} onClick={()=>setMenu(false)}>
    <a href={home+'/roles'} onClick={()=>jump('roles')}>Use cases</a>
    <a href={home+'/studio'} onClick={()=>jump('studio')}>Studio</a>
    <a href={home+'/features'} aria-current={features?'page':undefined}>All features</a>
    <a href={home+'/faq'} aria-current={faq?'page':undefined}>FAQ</a>
    {start}
   </nav>
   <div className="od-actions">{!local&&<a href="#/login">Sign in</a>}{start}
    <button className="od-menu" aria-label="Toggle navigation" aria-expanded={menu} onClick={()=>setMenu(!menu)}>{menu?<X size={22}/>:<List size={22}/>}</button>
   </div>
  </div></header>
  <main tabIndex={-1}>
   {item?<CasePage key={item.slug} item={item}/>:features?<FeatureGallery watch={watch}/>:faq?null:<>
    <div className="od-intro"><div className="od-wrap">
     <div className="od-hero"><Sketches/>
      <h1>Shared understanding.<br/><span>Better software.</span></h1>
      <p>Connect architecture, documentation, and code so everyone on your team can see how a change affects their work.</p>
      <div className="od-watch">
       <button className="od-start" aria-haspopup="dialog" onClick={()=>watch(intro)}><Play weight="fill" size={18}/>Watch overview <small>1:00</small></button>
       <a href={home+'/features'}>16 feature videos <ArrowRight size={18}/></a>
      </div>
     </div>
     <RolePicker selected={selected} choose={choose}/>
    </div></div>
    <div id="od-studio" tabIndex={-1}><Studio/></div>
    <section className="od-shield od-wrap" aria-labelledby="shield-title">
     <ShieldCheck size={52} weight="duotone"/>
     <div><h2 id="shield-title">Built-in protection for your workspace</h2>
      <p>OmniShield checks incoming requests and screens API responses for sensitive fields. Administrators can review traffic patterns and approve policies without storing document text in the learning history.</p></div>
     <a href="/wiki/#operations">Security guide <ArrowRight size={18}/></a>
    </section>
    <div className="od-more od-wrap"><a href={home+'/features'}>Explore all features <ArrowRight/></a></div>
   </>}
   {!item&&!features&&<section id="od-faq" className="od-wrap">
    <div>{faq?<h1>Common questions</h1>:<h2>Common questions</h2>}</div>
    <div>
     {(faq?questions:featuredQuestions).map(([q,a])=><details key={q}><summary>{q}<Plus size={20}/></summary><p>{a}</p></details>)}
     {!faq&&<a href={home+'/faq'}>View all questions <ArrowRight/></a>}
    </div>
   </section>}
   <section className="od-end"><h2>Start with one service.</h2><p>Map its dependencies, link its docs and invite the people who maintain it.</p>{start}</section>
  </main>
  {tour&&<TourPlayer tour={tour} watch={watch} close={()=>watch(undefined)}/>}
  <footer className="od-wrap">{logo}{!local&&<Analytics/>}<button onClick={()=>jump('top')}>Back to top <ArrowUp/></button></footer>
 </div>;
}
