import {useEffect,useRef,useState} from 'react';
import {ArrowRight,ArrowDown,ArrowUp,ArrowsOut,User,Globe,HardDrives,Database,Queue,Cube,TreeStructure,Cloud,FlowArrow,Files,GitBranch,UsersThree,Plus,X,CursorClick,List} from '@phosphor-icons/react';
import brand from './assets/brand/omnidocs-mark.svg';
import studio from '../docs/images/studio.webp';
import deployment from '../docs/images/deployment.webp';
import processView from '../docs/images/checkout-process.webp';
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
];
const features=[
 {title:'Write in Markdown',Icon:Files,copy:'Keep descriptions, relationships and code references in plain text. Open a folder or import a Structurizr snapshot embedded in Markdown.'},
 {title:'Review each change',Icon:GitBranch,copy:'Edit elements on the canvas, compare a draft with the published version and review the history of your space.'},
 {title:'Share a workspace',Icon:UsersThree,copy:'Invite viewers and editors to a space or share a read-only link. Revoke access when the review is over.'},
];
const questions=[
 ['Do I need to write Markdown to get started?','You can create a space and add elements and connections directly on the canvas. If you already have documents, import a folder that follows the OmniDocs Markdown format.'],
 ['Can I use OmniDocs on my own machine?','Yes. Local Studio opens a folder of architecture documents on your machine. The hosted service adds team accounts, access controls and review history.'],
 ['What can I see on a connection?','Select a connection in Studio to inspect its direction, protocol and documented payload. For example, the checkout request includes a cart ID and shipping address.'],
 ['Can I share diagrams outside my team?','Yes. Create a read-only link for a space. You can restrict it to specific email addresses, set an expiry or revoke the link.'],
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

export default function Landing({local=false}:{local?:boolean}){
 const [view,setView]=useState(0),[menu,setMenu]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),page=useRef<HTMLDivElement>(null);
 const current=views[view];
 useEffect(()=>{
  const previous=document.title;
  document.title='OmniDocs — Visual software architecture';
  return ()=>{document.title=previous;};
 },[]);
 function jump(id:string){
  setMenu(false);
  page.current?.querySelector<HTMLElement>('#od-'+id)?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
 }
 const logo=<button className="od-logo" onClick={()=>jump('top')}><img src={brand} width="38" height="38" alt=""/>omnidocs.</button>;
 const start=<a className="od-start" href={local?'#/':'#/register'}>{local?'Open Studio':'Get started'} <ArrowRight weight="bold" size={18}/></a>;
 return <div className="od-home" ref={page}>
  <header id="od-top"><div className="od-wrap">{logo}
   <nav aria-label="Main" className={menu?'open':''}>
    <button onClick={()=>jump('product')}>Product</button><button onClick={()=>jump('features')}>Features</button><button onClick={()=>jump('faq')}>FAQ</button>
   </nav>
   <div className="od-actions">{!local&&<a href="#/login">Sign in</a>}{start}
    <button className="od-menu" aria-label="Toggle navigation" aria-expanded={menu} onClick={()=>setMenu(!menu)}>{menu?<X size={22}/>:<List size={22}/>}</button>
   </div>
  </div></header>
  <main>
   <div className="od-intro"><div className="od-wrap">
    <div className="od-hero"><Sketches/>
     <h1>Software architecture,<br/><span>beautifully mapped.</span></h1>
     <p>Turn Markdown into interactive diagrams. Explore services, trace data flows and share your system with your team.</p>
     <div className="od-actions">{start}<button className="od-tour" onClick={()=>jump('product')}>Explore the product <ArrowDown size={18} weight="bold"/></button></div>
    </div>
    <SystemMap/>
   </div></div>
   <section id="od-product" className="od-wrap od-product">
    <div><h2>One system. <br/>Three perspectives.</h2>
    {views.map(({title,Icon,copy},i)=><button key={title} aria-pressed={view===i} onClick={()=>setView(i)}>
     <Icon size={25} weight="duotone"/>{title}<ArrowRight size={20}/>{view===i&&<span>{copy}</span>}
    </button>)}</div>
    <button className="od-shot" aria-label={'Enlarge '+current.title+' screenshot'} onClick={()=>dialog.current?.showModal()}>
     <img loading="lazy" src={current.image} alt={current.alt}/><ArrowsOut size={40}/>
    </button>
    <dialog ref={dialog} aria-label={current.title} onClick={()=>dialog.current?.close()}><button autoFocus aria-label="Close preview"><X size={24}/></button><img src={current.image} alt={current.alt}/></dialog>
   </section>
   <section id="od-features"><div className="od-wrap">
    <h2>From first draft to team review.</h2>
    <div>{features.map(({title,copy,Icon})=><article key={title}><Icon weight="duotone" size={48}/><h3>{title}</h3><p>{copy}</p></article>)}</div>
   </div></section>
   <section id="od-faq" className="od-wrap"><h2>Common questions</h2>
    <div>{questions.map(([q,a])=><details key={q}><summary>{q}<Plus size={20}/></summary><p>{a}</p></details>)}</div>
   </section>
   <section className="od-end"><h2>Map your architecture.</h2>{start}</section>
  </main>
  <footer className="od-wrap">{logo}<button onClick={()=>jump('top')}>Back to top <ArrowUp/></button></footer>
 </div>;
}
