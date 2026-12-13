import {useState} from 'react';
import {ArrowRight,Globe,HardDrives,CreditCard,Database,Queue,FileMd,Code,GitBranch,Check,LinkSimple,FolderOpen,Cursor,TreeStructure,Stack,BracketsCurly,FileCode,User,Eye,PencilSimple} from '@phosphor-icons/react';

const steps=[
 {action:'Submit cart',from:'Web Storefront',Source:Globe,to:'Backend API',Target:HardDrives,protocol:'HTTPS / JSON',
  fields:['cartId','customerId','shippingAddress','idempotencyKey'],description:'The storefront sends the cart and delivery address to the checkout API.'},
 {action:'Authorize payment',from:'Backend API',Source:HardDrives,to:'Payment Gateway',Target:CreditCard,protocol:'HTTPS / JSON',
  fields:['orderId','amount','currency','paymentToken'],description:'The API requests payment authorization using a token from the payment provider.'},
 {action:'Save order',from:'Backend API',Source:HardDrives,to:'Commerce DB',Target:Database,protocol:'PostgreSQL / TLS',
  fields:['orderId','status','totalAmount','paymentReference'],description:'A database transaction stores the order and its payment status together.'},
 {action:'Publish event',from:'Backend API',Source:HardDrives,to:'Order Events',Target:Queue,protocol:'AMQP / TLS',
  fields:['eventId','orderId','eventType','occurredAt'],description:'After the order is committed, a dispatcher publishes an event for fulfillment.'},
];

export function CheckoutExample(){
 const [step,choose]=useState(0);
 const {Source,Target,from,to,protocol,fields,description}=steps[step];
 return <section id="od-flow" aria-labelledby="od-flow-title">
  <div className="od-wrap">
   <div className="od-flow-intro">
    <h2 id="od-flow-title">Trace a checkout, step by step.</h2>
    <p>Pick a step in Orbit Commerce to see which services talk to each other and what data crosses the connection.</p>
    <div className="od-steps">{steps.map(({action},i)=><button key={action} aria-pressed={i===step} onClick={()=>choose(i)}>
     <span>{i+1}</span>{action}<ArrowRight size={20}/>
    </button>)}</div>
   </div>
   <div className="od-inspect" aria-live="polite">
    <div className="od-wire">
     <strong><Source size={34} weight="duotone"/>{from}</strong>
     <span>{protocol}<svg viewBox="0 0 140 16" aria-hidden="true"><path d="M1 8Q62 5 137 8M128 1L137 8 128 15" fill="none" stroke="currentColor" strokeWidth="2.5"/></svg></span>
     <strong><Target size={34} weight="duotone"/>{to}</strong>
    </div>
    <div className="od-fields">
     <h3><BracketsCurly size={22}/>Documented payload</h3>
     <p>{description}</p>
     <ul>{fields.map(field=><li key={field}><code>{field}</code></li>)}</ul>
    </div>
   </div>
  </div>
 </section>;
}

const features=[
 {title:'Start with Markdown',copy:'Open a local folder or import Markdown into a hosted project. Define elements, connections and ownership in the same files as your notes.',
  sketch:<div className="od-note"><b><FileMd/>api.md</b><code>id: api<br/>kind: container<br/>name: Backend API</code></div>},
 {title:'Zoom through C4 levels',copy:'Move from system context to containers, components and code. Expand a service in place to keep its neighbors in sight.',
  sketch:<div className="od-levels"><b><Stack/>Commerce Platform</b><b><HardDrives/>Backend API</b><b><TreeStructure/>Checkout</b><Cursor weight="fill"/></div>},
 {title:'Find the source file',copy:'Link a component to its repository, directory, file or symbol. Save a line range to show exactly where a request enters the code.',
  sketch:<div className="od-source"><b><Code/>Checkout handler</b><span><FileCode/>internal/http/checkout.go</span><code>Lines 20–84</code></div>},
 {title:'Organize team spaces',copy:'Group spaces into projects and organizations. Keep separate diagrams, documents and versions for each workspace.',
  sketch:<div className="od-tree"><b><FolderOpen/>Orbit Commerce</b><span><FolderOpen/>Storefront</span><span><Stack/>Production</span></div>},
 {title:'Review before publishing',copy:'Compare proposed edits with the published map. Preview both versions, request changes and revisit earlier snapshots in History.',
  sketch:<div className="od-review"><b><GitBranch/>Checkout API</b><span>−  HTTP</span><span>+ HTTPS / JSON</span><Check weight="bold"/></div>},
 {title:'Choose who has access',copy:'Invite viewers or editors, or send a read-only link. Restrict a link to specific emails, set an expiry and revoke it when the review ends.',
  sketch:<div className="od-grants"><b><User/>Maya <PencilSimple/> Editor</b><b><User/>Leo <Eye/> Viewer</b><span><LinkSimple/>Read-only link</span></div>},
];

export function FeatureGallery(){
 return <section id="od-features" aria-labelledby="od-gallery-title"><div className="od-wrap">
  <h2 id="od-gallery-title">From first draft to team review.</h2>
  <div className="od-gallery">{features.map(({title,copy,sketch})=><article key={title}>
   <div className="od-sketch" aria-hidden="true">{sketch}</div><h3>{title}</h3><p>{copy}</p>
  </article>)}</div>
 </div></section>;
}
