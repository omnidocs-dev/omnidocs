import overview from './assets/tours/OmniDocs.mp4';
import clip1 from './assets/tours/01-C4-and-Deployment.mp4';
import clip2 from './assets/tours/02-Processes-and-Sequences.mp4';
import clip3 from './assets/tours/03-Connected-Wireframes.mp4';
import clip4 from './assets/tours/04-State-Machines.mp4';
import clip5 from './assets/tours/05-Collaborative-Pages.mp4';
import clip6 from './assets/tours/06-API-and-Event-Catalogs.mp4';
import clip7 from './assets/tours/07-Service-Catalog-and-Graph.mp4';
import clip8 from './assets/tours/08-GitHub-GitLab-and-Coverage.mp4';
import clip9 from './assets/tours/09-ERD-and-Data-Dictionary.mp4';
import clip10 from './assets/tours/10-Requirements-and-Jira.mp4';
import clip11 from './assets/tours/11-Teams-and-Ownership.mp4';
import clip12 from './assets/tours/12-Reviews-and-Releases.mp4';
import clip13 from './assets/tours/13-Guided-Onboarding.mp4';
import clip14 from './assets/tours/14-Infrastructure-and-Delivery.mp4';
import clip15 from './assets/tours/15-Access-and-Administration.mp4';
import clip16 from './assets/tours/16-Local-and-Self-Hosted.mp4';
import {guardResult} from '../shared/machine-variables';
import {Play,X,MagnifyingGlass,Plus,Users,Notebook,Graph,Cloud} from '@phosphor-icons/react';
import {useLayoutEffect,useRef,useState} from 'react';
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

const paymentGuard='amount >= total AND approved == true';
export function PaymentExample(){
 const [amount,setAmount]=useState(80),[approved,approve]=useState(true),[paid,pay]=useState(false);
 const total=100;
 const allowed=guardResult(paymentGuard,{amount,total,approved})===true;
 return <section id="od-states" aria-labelledby="od-states-title">
  <div className="od-wrap">
   <div className="od-flow-intro">
    <h2 id="od-states-title">Test the payment rule</h2>
    <p>Simulate Pay becomes available when the amount covers the $100 total and the gateway approves the payment.</p>
   </div>
   <div className="od-inspect">
    <div className="od-wire">
     <strong aria-current={!paid?'step':undefined}>Registered</strong>
     <span>Pay<svg viewBox="0 0 140 16" aria-hidden="true"><path d="M1 8Q62 5 137 8M128 1L137 8 128 15" fill="none" stroke="currentColor" strokeWidth="2.5"/></svg></span>
     <strong aria-current={paid?'step':undefined}>Paid</strong>
    </div>
    <div className="od-payment">
     <code>{paymentGuard}</code>
     <label>Amount <input type="range" min="0" max="150" step="5" disabled={paid} value={amount} aria-valuetext={'$'+amount} onChange={e=>setAmount(e.target.valueAsNumber)}/><b>${amount}</b></label>
     <label><input type="checkbox" checked={approved} disabled={paid} onChange={e=>approve(e.target.checked)}/> Payment approved</label>
     <div><button className="od-start" disabled={!allowed} onClick={()=>{
      if(paid){setAmount(80);approve(true);}
      pay(!paid);
     }}>{paid?'Reset':'Simulate Pay'}</button>
     <span role="status">{paid?'Order paid in simulation.':amount<total?'$'+(total-amount)+' short of the order total.':!approved?'Waiting for approval.':'Ready to pay.'}</span></div>
    </div>
   </div>
  </div>
 </section>;
}

const topics=['Architecture','Knowledge','Engineering','Teamwork','Platform'] as const;
type Feature={
 video:string;
 topic:typeof topics[number];title:string;copy:string;sketch:React.ReactNode;
 details:[string,string][];
};
const features:Feature[]=[
 {video:clip1,topic:'Architecture',title:'C4 and deployment',sketch:
  <div className="od-levels"><b><Stack/>Commerce Platform</b><b><HardDrives/>Backend API</b><b><TreeStructure/>Checkout</b><Cursor weight="fill"/></div>,
  copy:'Start at the system boundary and drill down to a handler. Switch to deployment to see where the service runs.',
  details:[
   ['Four C4 levels','Navigate system context, containers, components and code. Expand a service in place to keep its neighbors in view.'],
   ['Deployment diagrams','Map Kubernetes clusters, ingress, services, pods and storage. Connect infrastructure to the application model.'],
   ['Data flows','Select a connection to inspect its direction, protocol, payload and description.'],
   ['Canvas editing','Create elements and connections visually, adjust layout and inspect the underlying Markdown.']
  ]},
 {video:clip2,topic:'Architecture',title:'Processes and sequences',sketch:
  <div className="od-sequence"><b>Checkout API <ArrowRight/> Gateway</b><span>Authorize payment</span><span>Approval received</span></div>,
  copy:'Show the business steps in BPMN and the calls between services in a sequence diagram.',
  details:[
   ['BPMN 2.0','Draw events, gateways, pools and tasks. Bind a task to the application that performs it.'],
   ['Visual sequence editor','Choose workspace participants, draw calls, replies or events and reorder messages by dragging.'],
   ['Alternative paths','Group interactions into branches, loops, parallel sections, critical regions and timeouts. Edit the notation in Advanced.']
  ]},
 {video:clip3,topic:'Architecture',title:'Connected wireframes',sketch:
  <div className="od-state"><b>Checkout <ArrowRight/> Receipt</b><code>Amount · Orders.total</code><span><Check/> Pay → Paid</span></div>,
  copy:'Build a clickable flow from real workspace sources and try it with local test data.',
  details:[
   ['Pages and folders','Organize screens in nested folders. Open a page from the workspace sidebar or move it without breaking prototype links.'],
   ['Canvas and layers','Multi-select controls, group them and move them together. Double-click to edit one member. Align, distribute or lock layers.'],
   ['Layouts','Build mobile, tablet and desktop frames with reusable controls, rows, columns and grids. Preview right-to-left layouts.'],
   ['Linked sources','Bind a form to an API field, table column or event property. Trace a changed field back to the screens and controls that use it.'],
   ['Interactive prototypes','Validate inputs, open dialogs and simulate API success or failure. Connect buttons to state machine guards and test which actions are available.'],
   ['Version history','Restore a saved version as a draft, merge independent layer edits or save a separate copy when edits conflict.']
  ]},
 {video:clip4,topic:'Architecture',title:'State machines',sketch:
  <div className="od-state"><b>Registered <ArrowRight/> Paid</b><code>amount &gt;= total</code><span><Check/> Payment approved</span></div>,
  copy:'Draw a lifecycle, attach sources to states and events, then try different paths in the simulator.',
  details:[
   ['Transitions','Set initial and final states. Document actions, actors, timeouts and published events.'],
   ['Typed variables','Define local inputs or copy field definitions from ERD tables, API schemas and event payloads. Keep a link to the source.'],
   ['Guard builder','Compare numbers, strings, booleans and enums. Combine conditions with AND or OR, or edit the expression directly.'],
   ['Validation and simulation','Find unreachable states and conflicting transitions. Test values in a form or JSON and follow the event history.']
  ]},
 {video:clip5,topic:'Knowledge',title:'Collaborative Pages',sketch:<div className="od-note"><b><Notebook/>Payment retries</b><span>Decision · Accepted</span><code>@maya Review draft</code></div>,
  copy:'Write a decision next to the diagram it explains. Invite another editor into a shared draft and publish a version together.',
  details:[
   ['Rich text and templates','Start with a decision, meeting, incident, runbook or API template. Add tables, images, code blocks and checklists. Mix right-to-left (RTL) Persian and left-to-right English on the same page.'],
   ['Page tree and live diagrams','Nest pages, link a model element, embed a live view and follow incoming references.'],
   ['Drafts and discussion','Resume a private draft or edit together. Comment on a passage, mention teammates and resolve or reopen threads.'],
   ['Versions and permissions','Compare published versions and restore a copy. Set reader, commenter and editor access on a page or branch.']
  ]},
 {video:clip6,topic:'Knowledge',title:'API and event catalogs',sketch:<div className="od-note"><b><BracketsCurly/>POST /orders</b><code>201 Created</code><span><Queue/>OrderPlaced</span></div>,
  copy:'Follow an HTTP operation to its implementation and inspect the event that starts fulfillment.',
  details:[
   ['API reference','Import OpenAPI 3 or Swagger 2 from YAML or JSON into editable Pages. Browse operations and link individual endpoints to code.'],
   ['AsyncAPI','Import a channel and document its broker, producers, consumers, payload schema, retry policy and dead letter queue.'],
   ['Schema changes','Compare event versions for potential breaking changes such as a type change or a new required field.'],
   ['Decision records','Keep architecture decisions and their status alongside API references in the library.']
  ]},
 {video:clip7,topic:'Knowledge',title:'Service catalog and graph',sketch:<div className="od-note"><b><Graph/>Checkout API</b><span><Database/>Commerce DB</span><span><Users/>Checkout team</span></div>,
  copy:'Find a service by technology or owner. Explore the knowledge graph to see connected pages, teams and dependencies.',
  details:[
   ['Impact analysis','Follow direct and indirect callers by distance. Check for dependency cycles before changing a service.'],
   ['Documentation health','Find missing owners, absent page references, broken model links and pages last published more than 90 days ago.'],
   ['Workspace search','Use Ctrl or Cmd + K to find accessible workspaces and search visible pages and architecture elements.'],
   ['Optional AI assistant','Ask a question about search results and follow links back to the supporting sources. Requires a configured model endpoint.']
  ]},
 {video:clip8,topic:'Engineering',title:'GitHub, GitLab and code coverage',sketch:
  <div className="od-source"><b><Code/>Checkout handler</b><span><FileCode/>internal/http/checkout.go</span><code>Lines 20–84</code></div>,
  copy:'Assign GitHub and GitLab repositories to Spaces, map them to C4 scopes and see which packages and symbols still need documentation.',
  details:[
   ['Code intelligence','Index Go, JavaScript, TypeScript and Vue from assigned GitHub.com and self-managed GitLab repositories. Select branches, directories and exclusions.'],
   ['Go import','Preview types and functions from a Go package, then select the declarations to add to a C4 code view.'],
   ['Source links','Pin a file, line range or symbol to a revision. Open a GitLab or GitHub source link from the model.'],
   ['Change review','Compare indexed declarations against a baseline. Inspect repository changes, review mapping gaps and accept a new comparison point.'],
   ['Sync options','Refresh manually, on a schedule or from configured GitLab push webhooks.']
  ]},
 {video:clip9,topic:'Engineering',title:'ERD and data dictionary',sketch:
  <div className="od-note"><b><Database/>Payments</b><code>id · UUID · PK<br/>order_id → Orders.id<br/>amount · DECIMAL</code></div>,
  copy:'Import SQL or edit columns directly on tables. Connect foreign keys to show how payments relate to orders.',
  details:[
   ['Table editor','Name columns, set types and constraints, mark primary keys and record database, schema and classification.'],
   ['Relationships','Drag between columns, inspect related tables and resolve ambiguous references.'],
   ['Field reuse','Pick a column when defining a simulation variable and trace the variable back to its table.']
  ]},
 {video:clip10,topic:'Engineering',title:'Requirements and Jira',sketch:<div className="od-note"><b><LinkSimple/>SHOP-42</b><span>Payment retries</span><code>Test · passed</code></div>,
  copy:'Connect acceptance criteria to a Jira issue, the process it changes and the test that verifies it.',
  details:[
   ['Traceability matrix','Check requirements for missing BPMN, C4, API, implementation and test evidence. Keep failing results visible.'],
   ['Jira Server and Data Center','Embed read-only issue cards in Pages. Connected readers can refresh status, summary and assignee with their own credentials.'],
   ['CI evidence','Attach a test URL and result. Configure an optional read-only status source to refresh the recorded outcome.']
  ]},
 {video:clip11,topic:'Teamwork',title:'Teams and ownership',sketch:
  <div className="od-tree"><b><FolderOpen/>Orbit Commerce</b><span><FolderOpen/>Storefront</span><span><Stack/>Production</span></div>,
  copy:'Organize spaces inside projects and organizations. Assign the team responsible for a service, page or contract.',
  details:[
   ['Team directory','Maintain members, lead, contact and escalation links. Reuse an organization team or create one for a single workspace.'],
   ['My workspace','Find assigned reviews, favorite sources, watched pages, mentions and recent work across accessible spaces.'],
   ['Notifications','Watch a page for changes and comments. Space creators can receive a daily activity digest when their spaces change.']
  ]},
 {video:clip12,topic:'Teamwork',title:'Reviews and releases',sketch:
  <div className="od-review"><b><GitBranch/>Checkout API</b><span>−  HTTP</span><span>+ HTTPS / JSON</span><Check weight="bold"/></div>,
  copy:'Compare a proposed architecture change with the published map. Capture a release and explain what changed.',
  details:[
   ['Versioning and pinned versions','Compare revisions of pages, architecture, sequence diagrams, ERDs, wireframes and catalog records. Owners can pin a version to protect it from automatic cleanup.'],
   ['Restore a version','Publish a copy of an earlier revision. Architecture restores follow the space’s review policy.'],
   ['Architecture history','Preview a proposal, request changes and revisit earlier snapshots.'],
   ['Document lifecycle','Assign a reviewer, record approval or requested changes and schedule the next review for a page or operation.'],
   ['Release management','Freeze selected sources in a versioned bundle. Compare content across releases and download release notes.']
  ]},
 {video:clip13,topic:'Teamwork',title:'Guided onboarding',sketch:<div className="od-note"><b><Users/>Checkout team</b><span><Check/>Read the runbook</span><span><ArrowRight/>Trace a payment</span></div>,
  copy:'Turn the diagrams and pages your team already maintains into an ordered learning path.',
  details:[
   ['Learning paths','Pick workspace sources, arrange them in order and assign a path to individual learners.'],
   ['Progress','Continue from the next incomplete step. Space owners can review completion totals for each learner.']
  ]},
 {video:clip14,topic:'Platform',title:'Infrastructure and delivery',sketch:<div className="od-note"><b><Cloud/>Production</b><code>checkout · v2.4</code><span><Check/>Revision matches</span></div>,
  copy:'Compare the revision you expected with the one deployed. Open the dashboard and review earlier deployment snapshots.',
  details:[
   ['Deployment imports','Read Kubernetes Deployment, Argo CD Application or GitLab pipeline JSON into an environment record.'],
   ['Operational context','Record health and dashboard links. Import supported Prometheus results, Grafana dashboard versions and Sentry issue summaries.'],
   ['Refresh and webhooks','Configure selected sources for scheduled reads or webhook-triggered refreshes. Send page publication notices to an optional webhook.']
  ]},
 {video:clip15,topic:'Platform',title:'Access and administration',sketch:
  <div className="od-grants"><b><User/>Maya <PencilSimple/> Editor</b><b><User/>Leo <Eye/> Viewer</b><span><LinkSimple/>Read-only link</span></div>,
  copy:'Invite editors and viewers, inspect inherited permissions or share a read-only diagram link with an expiry date.',
  details:[
   ['Sharing','Limit a link to specific email addresses or revoke it. Page permissions are managed separately.'],
   ['Organization SSO','Connect ZITADEL for single sign-on. Route members by work email domain and allowed IP range.'],
   ['User activity reports','Organization owners can see online status, estimated active time, successful and failed sign-ins, and changes by member, project and space.'],
   ['Accounts and retention','Configure email verification or administrator approval. Set version history limits by plan and keep pinned versions.'],
   ['Service administration','Set resource limits, archive or restore resources, configure SMTP delivery and review recent mail attempts.']
  ]},
 {video:clip16,topic:'Platform',title:'Local and self-hosted',sketch:
  <div className="od-note"><b><FileMd/>api.md</b><code>id: api<br/>kind: container<br/>name: Backend API</code></div>,
  copy:'Open a Markdown folder in Local Studio, run a personal service with SQLite or host a team installation with Docker.',
  details:[
   ['Markdown and Structurizr','Open an architecture folder or import supported Structurizr JSON snapshots embedded in Markdown. Validate documents before creating a space.'],
   ['Compatibility checks','Review model counts, structural errors, broken references and import notes before editing an existing folder.'],
   ['Import and export','Space creators can export workspace documents or model JSON. Import a workspace into another project as an independent copy.'],
   ['Hosting options','Deploy the service with HTTPS and persistent storage. Configure PostgreSQL for a team installation or build a portable HTML snapshot for a demo.']
  ]},
];

export const intro={title:'OmniDocs overview',video:overview};
export type Tour=typeof intro;
const tours=[intro,...features];

export function TourPlayer({tour,watch,close}:{tour:Tour;watch:(tour:Tour)=>void;close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const active=useRef<HTMLButtonElement>(null);
 const [failed,setFailed]=useState(false);
 useLayoutEffect(()=>{
  const el=dialog.current!;
  el.showModal();
  return ()=>el.close();
 },[]);
 useLayoutEffect(()=>{
  setFailed(false);
  active.current?.scrollIntoView({block:'nearest'});
 },[tour.video]);
 return <dialog ref={dialog} className="od-player" aria-labelledby="od-playing"
  onClose={()=>{if(!dialog.current?.open)close()}}
  onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
  <div className="od-player-head">
   <strong id="od-playing" aria-live="polite">{tour.title}</strong>
   <button autoFocus aria-label="Close video" onClick={()=>dialog.current?.close()}><X size={20}/></button>
  </div>
  <div className="od-screen">
   {failed?<p>Video unavailable. <button onClick={()=>setFailed(false)}>Try again</button></p>:
    <video key={tour.video} src={tour.video} aria-label={tour.title} controls playsInline autoPlay onError={()=>setFailed(true)}/>}
  </div>
  <div className="od-playlist" role="group" aria-label="Video playlist">
   {tours.map((item,i)=>{
    const current=item.video===tour.video;
    return <button key={item.video} ref={current?active:null} aria-current={current?'true':undefined}
     onClick={()=>{
      if(!current){watch(item);return}
      const video=dialog.current?.querySelector('video');
      if(video){video.currentTime=0;void video.play().catch(()=>{})}
      else setFailed(false);
     }}>
     {current?<Play weight="fill" size={16}/>:<span>{String(i).padStart(2,'0')}</span>}
     {item.title}<small>{i?'0:12':'1:00'}</small>
    </button>
   })}
  </div>
 </dialog>;
}

export function FeatureGallery({watch}:{watch:(tour:Tour)=>void}){
 const [topic,filter]=useState<string>('All'),[query,search]=useState('');
 const terms=query.trim().toLowerCase().split(/\s+/);
 const matches=features.filter(f=>{
  const text=[f.title,f.topic,f.copy,...f.details.flat()].join(' ').toLowerCase();
  return terms.every(t=>text.includes(t));
 });
 const shown=matches.filter(f=>topic==='All'||topic===f.topic);
 return <section id="od-features" aria-labelledby="od-gallery-title"><div className="od-wrap">
  <h1 id="od-gallery-title">Explore every feature</h1>
  <p className="od-catalog-note">Browse the team service by topic. Local Studio focuses on Markdown and architecture diagrams. Some integrations need administrator setup.</p>
  <div className="od-find">
   <div role="group" aria-label="Feature topics">{['All',...topics].map(t=>
    <button key={t} aria-pressed={topic===t} onClick={()=>filter(t)}>{t}</button>)}</div>
   <label><MagnifyingGlass size={18}/><input aria-label="Search features" type="search" value={query} placeholder="Search features…" onChange={e=>{search(e.target.value);filter('All');}}/></label>
  </div>
  <div role="status" className="od-found">{shown.length} of {features.length} feature groups
   {(query||topic!=='All')&&<button onClick={()=>{search('');filter('All');}}>Clear filters</button>}</div>
  {!shown.length&&<p>No matches. Try “API”, “GitLab” or “onboarding”.</p>}
  <div className="od-gallery">{shown.map(({title,video,copy,sketch,details,topic})=><article key={title}>
   <div className="od-sketch">{sketch}
    <button className="od-preview" aria-label={'Watch '+title+' video'} aria-haspopup="dialog" onClick={()=>watch({title,video})}>
     <span><Play weight="fill"/>0:12</span>
    </button>
   </div><h3>{title}</h3><p>{copy}</p>
   <details key={query} open={query.trim()?true:undefined}>
    <summary>{topic} · {details.length} features <Plus size={17}/></summary>
    <dl>{details.map(([name,body])=><div key={name}><dt>{name}</dt><dd>{body}</dd></div>)}</dl>
   </details>
  </article>)}</div>
 </div></section>;
}
