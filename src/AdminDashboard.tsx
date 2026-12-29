import {ShieldPanel} from './ShieldPanel';
import {MailDebug} from './MailDebug';
import type {AnalyticsSettings} from '../shared/analytics';
import {LinkReceipt,MailHistory,type MailReceipt} from './MailHistory';
import type {MailSetup} from '../shared/mail';
import {useEffect,useState,type FormEvent,type ReactNode} from 'react';
import {kinds,initialPlans,quota,type Plan} from "../shared/plans";
import {ShieldCheck,ChartLine,Envelope, Cards,ArrowLeft,ArrowRight,Buildings,ChartBar,ClockCounterClockwise,FolderSimple,GearSix,MagnifyingGlass,Stack,Users} from '@phosphor-icons/react';
import {AdminRequestError,adminRequest} from './admin-client';
import type {AdminActivity,AdminOverview,AdminPage,AdminResource,AdminUser,AdminUserDetails,ResourceCounts} from '../shared/admin-directory';
import {registrationModes,type RegistrationMode,type RegistrationSettings} from '../shared/registration';
import {AuthenticatorSettings,type AuthenticatorSession} from './AuthenticatorSettings';

const tabs={overview:{label:'Overview',Icon:ChartBar},users:{label:'Users',Icon:Users},plans:{label:'Plans',Icon:Cards},resources:{label:'Resources',Icon:FolderSimple},activity:{label:'Activity',Icon:ClockCounterClockwise},mail:{label:'Mail',Icon:Envelope},analytics:{label:'Analytics',Icon:ChartLine},shield:{label:'Security',Icon:ShieldCheck},settings:{label:'Settings',Icon:GearSix}};
type Tab=keyof typeof tabs;
type Mutation=(endpoint:string,body:unknown)=>Promise<void>;
const dateFormat=new Intl.DateTimeFormat(undefined,{dateStyle:'medium'});
const timeFormat=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
const kindLabels={organization:'Organization',project:'Project',space:'Workspace'};
const resourceIcons={organization:Buildings,project:FolderSimple,space:Stack};
const actions:Record<string,string>={
 'admin.git.approve':'Approved a Git server','admin.git.revoke':'Revoked Git server approval',
 'admin.jira.save':'Updated Jira settings',
 'admin.analytics.save':'Updated analytics settings',
 'admin.mail.debug.start':'Enabled mail debugging for 15 minutes','admin.mail.debug.stop':'Stopped mail debugging',
 'admin.mail.save':'Saved SMTP settings','admin.mail.test':'Requested SMTP test',
 'admin.plan.create':'Created plan','admin.plan.edit':'Edited plan','admin.user.assign_plan':'Assigned plan',
 'account.sign_in':'Signed in','resource.create':'Created resource','workspace.import':'Imported workspace','workspace.save':'Saved workspace',
 'invitation.create':'Sent invitation','invitation.accept':'Accepted invitation','membership.revoke':'Revoked membership','share.create':'Created share link',
 'review.submitted':'Submitted change request','review.comment':'Commented on request','review.rebased':'Updated change request',
 'review.approved':'Approved change request','review.published':'Published change request','review.changes_requested':'Requested changes',
 'review.superseded':'Superseded change request','admin.user.rename':'Renamed account','admin.user.suspend':'Suspended account',
 'admin.user.restore':'Reactivated account','admin.user.revoke_sessions':'Revoked user sessions',
 'admin.user.resend_activation':'Resent account activation','admin.user.resend_invitation':'Resent resource invitation',
 'admin.user.approve':'Issued an account approval link','admin.registration.email':'Enabled email verification',
 'admin.registration.manual':'Enabled administrator approval','admin.registration.automatic':'Enabled automatic local registration',
 'admin.membership.change_role':'Changed member role','admin.membership.revoke':'Revoked member access',
 'admin.resource.edit':'Edited resource details','admin.resource.archive':'Archived resource','admin.resource.restore':'Restored resource',
};

function useAdminData<T>(endpoint:string,revision:number,onExpired:()=>Promise<void>):{data?:T;error?:string} {
 const [state,setState]=useState<{key:string;data?:T;error?:string}>({key:''});
 const key=endpoint+':'+revision;
 useEffect(()=>{
  let active=true;
  adminRequest<T>(endpoint).then(data=>{if(active)setState({key,data});}).catch(error=>{
   if(!active)return;
   if(error instanceof AdminRequestError&&error.status===401)void onExpired();
   setState({key,error:error instanceof Error?error.message:'The request failed.'});
  });
  return ()=>{active=false;};
 },[endpoint,key,onExpired]);
 return state.key===key?state:{};
}

export function AdminDashboard({token,onExpired,sessionError,mfaEnabled,onEnrolled}:{token:string;onExpired:()=>Promise<void>;sessionError:string;
 mfaEnabled:boolean;onEnrolled:(session:AuthenticatorSession)=>void}) {
 const [tab,setTab]=useState<Tab>('overview'),[revision,setRevision]=useState(0);
 const [userId,setUserId]=useState<string|null>(null);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [receipt,setReceipt]=useState<MailReceipt>();
 const summary=useAdminData<AdminOverview>('overview',revision,onExpired);

 function navigate(next:Tab,id:string|null=null){
  setTab(next);setUserId(id);setNotice('');setError('');setReceipt(undefined);
 }
 async function mutate(endpoint:string,body:unknown){
  if(busy)return;
  setBusy(true);setNotice('');setError('');setReceipt(undefined);
  try{
   const result=await adminRequest<MailReceipt>(endpoint,body,token);
   if(result.activationUrl||result.invitationUrl)setReceipt(result);
   setNotice(endpoint==='mail/test'?'SMTP server accepted the test message.':result.reused!==undefined?(result.reused?'Existing link reused.':'New link created.'):result.queued?'Approval link created.':result.activationUrl?'Approval link created.':'Changes saved.');setRevision(value=>value+1);
  }catch(error){
   if(error instanceof AdminRequestError&&error.status===401)void onExpired();
   const message=error instanceof Error?error.message:'Unable to save changes.';
   setError(message);throw new Error(message);
  }finally{setBusy(false);}
 }
 const loadProps={revision,onExpired};
 return <div className="admin-layout">
  <nav aria-label="Administrator pages" className="admin-navigation">
   {(Object.keys(tabs) as Tab[]).map(id=>{const {label,Icon}=tabs[id];return <button type="button"
    key={id} aria-current={tab===id?'page':undefined} onClick={()=>navigate(id)}><Icon weight="duotone" size={23}/>{label}</button>;})}
  </nav>
  <main className="admin-dashboard">
   {(error||sessionError)&&<p role="alert" className="editor-error">{error||sessionError}</p>}
   {notice&&<p role="status" className="admin-feedback">{notice}</p>}
   {receipt&&<LinkReceipt receipt={receipt} onExpired={onExpired} onClose={()=>setReceipt(undefined)}/>}
   {tab==='shield'&&<ShieldPanel token={token} onExpired={onExpired}/>}
   {tab==='overview'&&<>
    <DashboardTitle title="Overview" description="Accounts, workspaces and recent activity"/>
    <DataFeedback state={summary}/>
    {summary.data&&<Overview data={summary.data} navigate={next=>navigate(next)}/>}
   </>}
   {tab==='users'&&(userId?<UserDetails key={userId} id={userId} {...loadProps} busy={busy} mutate={mutate}
    onBack={()=>navigate('users')}/>:<UserDirectory {...loadProps} onOpen={id=>navigate('users',id)}/>)}
   {tab==='plans'&&<PlanDirectory {...loadProps} busy={busy} mutate={mutate}/>}
   {tab==='resources'&&<ResourceDirectory {...loadProps} busy={busy} mutate={mutate} onOwner={id=>navigate('users',id)}/>}
   {tab==='activity'&&<ActivityDirectory {...loadProps}/>}
   {tab==='mail'&&<MailPanel token={token} {...loadProps} busy={busy} mutate={mutate}/>}
   {tab==='analytics'&&<AnalyticsPanel {...loadProps} busy={busy} mutate={mutate}/>}
   {tab==='settings'&&<>
    <GitServerReview {...loadProps} busy={busy} mutate={mutate}/>
    <RegistrationPanel {...loadProps} busy={busy} mutate={mutate}/>
    <section className="admin-list admin-management-card">
     <h2>Authenticator</h2>
     <AuthenticatorSettings token={token} enabled={mfaEnabled} onEnrolled={onEnrolled}/>
    </section>
   </>}
  </main>
 </div>;
}

const registrationOptions={
 email:{title:'Email verification',description:'Users open a link sent to their inbox and choose a password.'},
 manual:{title:'Administrator approval',description:'Approve pending accounts in Users. Activation links are emailed when delivery is configured.'},
 automatic:{title:'Automatic activation',description:'Users choose a password at sign-up and can sign in immediately. Available on localhost.'},
};
function RegistrationPanel({revision,onExpired,busy,mutate}:{revision:number;onExpired:()=>Promise<void>;busy:boolean;mutate:Mutation}){
 const state=useAdminData<RegistrationSettings>('registration',revision,onExpired);
 const zitadel=useAdminData<{issuer:string;clientId:string;enabled:boolean;callbackUrl:string;allowedNetworks:string}>('zitadel',revision,onExpired);
 const [selected,setSelected]=useState<RegistrationMode>();
 const active=selected??state.data?.mode;
 return <>
  <DashboardTitle title="Settings" description="Account registration and sign-in"/>
  <DataFeedback state={state}/>
  {state.data&&<form className="admin-list admin-management-card editor-form" onSubmit={event=>{
   event.preventDefault();void mutate('registration',{mode:active}).then(()=>setSelected(undefined)).catch(()=>{});
  }}>
   <h2>New accounts</h2>
   <div className="admin-registration-options">
    {registrationModes.map(mode=><label key={mode}>
     <input type="radio" name="registration-mode" checked={active===mode}
      disabled={busy||mode==='automatic'&&!state.data?.automaticAvailable||mode==='email'&&!state.data?.emailAvailable} onChange={()=>setSelected(mode)}/>
     <span><strong>{registrationOptions[mode].title}</strong><span>{mode==='email'&&!state.data?.emailAvailable?'Configure email delivery to enable this option.':registrationOptions[mode].description}</span></span>
    </label>)}
   </div>
   <button className="button primary" disabled={busy||active===state.data.mode}>Save settings</button>
  </form>}
  <section className="admin-list admin-management-card editor-form">
   <h2>ZITADEL SSO</h2>
   <DataFeedback state={zitadel}/>
   {zitadel.data&&<>
    <form className="editor-form" onSubmit={event=>{
     event.preventDefault();
     const fields=new FormData(event.currentTarget);
     void mutate('zitadel/config',{issuer:fields.get('issuer'),clientId:fields.get('clientId'),allowedNetworks:fields.get('allowedNetworks')}).catch(()=>{});
    }}>
     <label>Issuer URL<input name="issuer" type="url" required maxLength={2048} defaultValue={zitadel.data.issuer} placeholder="https://example.zitadel.cloud"/></label>
     <label>Client ID<input name="clientId" required maxLength={255} defaultValue={zitadel.data.clientId}/></label>
     <label>Allowed client IPs or CIDRs<textarea name="allowedNetworks" rows={3} maxLength={4096} defaultValue={zitadel.data.allowedNetworks.split(' ').join('\n')} placeholder={'192.0.2.10\n198.51.100.0/24'} spellCheck={false}/></label>
     <small>Enter one client IP or network per line. Matching users go straight to SSO on sign-in. Others see password login only. Leave blank to offer SSO to everyone.</small>
     <label>Redirect URI<input readOnly value={zitadel.data.callbackUrl} onFocus={event=>event.target.select()}/></label>
     {zitadel.data.enabled&&<p>Changing the issuer or Client ID disables SSO until you enable it again.</p>}
     <button className="button primary" disabled={busy}>Save ZITADEL settings</button>
    </form>
    <p>{zitadel.data.enabled?'Enabled':'Disabled'}</p>
    <button type="button" className="button secondary" disabled={busy||!zitadel.data.clientId}
     onClick={()=>void mutate('zitadel',{enabled:!zitadel.data!.enabled}).catch(()=>{})}>
     {zitadel.data.enabled?'Disable ZITADEL SSO':'Enable ZITADEL SSO'}
    </button>
   </>}
  </section>
 </>;
}

function DashboardTitle({title,description}:{title:string;description?:string}) {
 return <div className="service-dashboard-title admin-heading"><div><h1 dir="auto">{title}</h1>{description&&<p>{description}</p>}</div></div>;
}
function DataFeedback({state}:{state:{data?:unknown;error?:string}}){
 if(state.error)return <p className="editor-error" role="alert">{state.error}</p>;
 if(!state.data)return <p className="admin-list-message" role="status">Loading…</p>;
 return null;
}

function Overview({data,navigate}:{data:AdminOverview;navigate:(tab:Tab)=>void}) {
 const {users,resources}=data;
 const statuses=[{name:'Verified',count:users.verified,tone:'verified'},{name:'Pending',count:users.pending,tone:'pending'},
  {name:'Suspended',count:users.suspended,tone:'suspended'}];
 return <>
  <div className="admin-overview">
   <section className="admin-list admin-account-overview">
    <div className="admin-overview-title"><Users size={24} weight="duotone"/><h2>Accounts</h2></div>
    <p className="admin-total"><strong>{users.total.toLocaleString()}</strong> registered</p>
    {users.total>0&&<div className="admin-account-bar" aria-hidden="true">{statuses.map(status=><span key={status.tone}
     data-tone={status.tone} style={{flexGrow:status.count}}/>)}</div>}
    <dl className="admin-status-legend">{statuses.map(status=><div key={status.tone}><dt><i data-tone={status.tone}/>{status.name}</dt><dd>{status.count.toLocaleString()}</dd></div>)}</dl>
    <button type="button" className="button secondary" onClick={()=>navigate('users')}>Manage users <ArrowRight size={17}/></button>
   </section>
   <section className="admin-list admin-resource-overview">
    <div className="admin-overview-title"><Buildings size={24} weight="duotone"/><h2>Workspace inventory</h2></div>
    <dl className="admin-inventory">{(Object.keys(resources) as (keyof ResourceCounts)[]).map(kind=>{
     const Icon=resourceIcons[kind];
     return <div key={kind} data-kind={kind}><dt><Icon size={22} weight="duotone"/>{kindLabels[kind]}s</dt><dd>{resources[kind].toLocaleString()}</dd></div>;
    })}</dl>
    <p className="admin-archive-count">{data.archived.toLocaleString()} directly archived</p>
    <button type="button" className="button secondary" onClick={()=>navigate('resources')}>Manage resources <ArrowRight size={17}/></button>
   </section>
  </div>
  <div className="admin-section-title"><h2>Recent activity</h2><button type="button" className="text-button" onClick={()=>navigate('activity')}>Open activity <ArrowRight size={16}/></button></div>
  <Activity events={data.activity.slice(0,6)}/>
 </>;
}

function Activity({events}:{events:AdminActivity[]}) {
 return <section className="admin-list" aria-label="Activity log">
  {events.length===0?<p className="admin-list-message">No recorded activity to show.</p>:
   <ol className="admin-activity">{events.map(event=><li key={event.id}>
    <span className="admin-event-icon" data-management={event.management}><ClockCounterClockwise size={18}/></span>
    <div><strong>{actions[event.action]??event.action}</strong>
     <span><bdi>{event.actor}</bdi>{event.target&&<> · <bdi>{event.target}</bdi></>}</span></div>
    <time dateTime={new Date(event.created_at).toISOString()}>{timeFormat.format(event.created_at)}</time>
   </li>)}</ol>}
 </section>;
}

function ActivityDirectory({revision,onExpired}:LoadProps) {
 const [filters,setFilters]=useState({source:'all',page:1});
 const state=useAdminData<AdminPage<AdminActivity>>(`activity?${new URLSearchParams({...filters,page:String(filters.page)})}`,revision,onExpired);
 return <>
  <DashboardTitle title="Activity" description="Workspace, account and administrator events"/>
  <div className="admin-toolbar admin-activity-filter"><label>Show
   <select value={filters.source} onChange={event=>setFilters({source:event.target.value,page:1})}>
    <option value="all">All activity</option><option value="users">User activity</option><option value="admin">Administrator actions</option>
   </select>
  </label></div>
  <DataFeedback state={state}/>
  {state.data&&<>
   <Activity events={state.data.items}/>
   <Pagination page={filters.page} total={state.data.total} pageSize={state.data.pageSize} onPage={page=>setFilters({...filters,page})}/>
  </>}
 </>;
}

function SearchToolbar({value,onChange,onSearch,placeholder,children}:{value:string;onChange:(value:string)=>void;onSearch:()=>void;placeholder:string;children?:ReactNode}) {
 return <form className="admin-toolbar admin-search-toolbar" onSubmit={event=>{event.preventDefault();onSearch();}}>
  <label className="hub-search"><MagnifyingGlass size={19}/><input type="search" aria-label={placeholder} maxLength={160}
   placeholder={placeholder+'…'} value={value} onChange={event=>onChange(event.target.value)}/></label>
  {children}<button className="button secondary">Search</button>
 </form>;
}
function Pagination({page,total,pageSize,onPage}:{page:number;total:number;pageSize:number;onPage:(value:number)=>void}) {
 const pages=Math.max(1,Math.ceil(total/pageSize));
 return <nav className="admin-pagination" aria-label="Result pages">
  <span>{total.toLocaleString()} results</span>
  {pages>1&&<>
   <button className="icon-button" type="button" aria-label="Previous page" disabled={page<=1} onClick={()=>onPage(page-1)}><ArrowLeft size={18}/></button>
   <span>Page {page} of {pages}</span>
   <button className="icon-button" type="button" aria-label="Next page" disabled={page>=pages} onClick={()=>onPage(page+1)}><ArrowRight size={18}/></button>
  </>}
 </nav>;
}
function UserStatus({user}:{user:AdminUser}){
 return <span className="admin-status" data-verified={user.verified&&!user.suspended} data-suspended={user.suspended}>
  {user.suspended?'Suspended':user.platform_role==='admin'?'Administrator':user.verified?'Verified':'Pending'}
 </span>;
}
function ResourceStatus({resource}:{resource:AdminResource}){
 return <span className="admin-status" data-verified={!resource.archived&&!resource.blocked}>
  {resource.archived?'Archived':resource.blocked?'Parent archived':'Active'}
 </span>;
}

type LoadProps={revision:number;onExpired:()=>Promise<void>};
function UserDirectory({revision,onExpired,onOpen}:LoadProps&{onOpen:(id:string)=>void}) {
 const [query,setQuery]=useState(''),[filters,setFilters]=useState({q:'',page:1,status:'all'});
 const state=useAdminData<{users:AdminUser[];total:number;page:number;pageSize:number}>(`users?${new URLSearchParams({...filters,page:String(filters.page)})}`,revision,onExpired);
 return <>
  <DashboardTitle title="Users" description="Accounts, verification status and resource ownership"/>
  <section className="admin-list" aria-label="Registered users">
   <SearchToolbar value={query} onChange={setQuery} onSearch={()=>setFilters({...filters,q:query.trim(),page:1})} placeholder="Search by name or email">
    <select aria-label="Account status" value={filters.status} onChange={event=>setFilters({...filters,status:event.target.value,page:1})}>
     <option value="all">All statuses</option><option value="verified">Verified</option><option value="pending">Pending</option><option value="suspended">Suspended</option>
    </select>
   </SearchToolbar>
   <DataFeedback state={state}/>
   {state.data&&(state.data.users.length?<div className="admin-table-scroll"><table className="admin-table">
    <thead><tr><th scope="col">Account</th><th scope="col">Status</th><th scope="col">Organizations</th><th scope="col">Projects</th><th scope="col">Workspaces</th><th scope="col">Registered</th></tr></thead>
    <tbody>{state.data.users.map(user=><tr key={user.id}>
     <th scope="row"><button className="admin-row-link" type="button" dir="auto" onClick={()=>onOpen(user.id)}>{user.name}</button><small>{user.login_name??user.email}</small>{user.platform_role==='member'&&<small>{user.plan_name} plan</small>}</th>
     <td><UserStatus user={user}/></td><td>{user.owned.organization}</td><td>{user.owned.project}</td><td>{user.owned.space}</td><td>{dateFormat.format(user.created_at)}</td>
    </tr>)}</tbody>
   </table></div>:<p className="admin-list-message">No matching accounts.</p>)}
   {state.data&&<Pagination page={filters.page} total={state.data.total} pageSize={state.data.pageSize} onPage={page=>setFilters({...filters,page})}/>}
  </section>
 </>;
}

function UserDetails({id,revision,onExpired,busy,mutate,onBack}:LoadProps&{id:string;busy:boolean;mutate:Mutation;onBack:()=>void}) {
 const state=useAdminData<AdminUserDetails>(`users/${id}`,revision,onExpired);
 return <>
  <button type="button" className="text-button admin-back" onClick={onBack}><ArrowLeft size={17}/>Back to users</button>
  <DataFeedback state={state}/>
  {state.data&&<UserRecord key={state.data.user.name} data={state.data} busy={busy} mutate={mutate}/>}
  <MailHistory userId={id} revision={revision} onExpired={onExpired}/>
 </>;
}

function UserRecord({data,busy,mutate}:{data:AdminUserDetails;busy:boolean;mutate:Mutation}) {
 const {user,resources,memberships,activity,sessions}=data;
 const [name,setName]=useState(user.name);
 const endpoint=`users/${user.id}`;
 const run=(action:string,confirmText?:string)=>{
  if(!confirmText||window.confirm(confirmText))void mutate(endpoint,{action}).catch(()=>{});
 };
 const children=(parent:string|null)=>resources.filter(resource=>resource.parent_id===parent||
  parent===null&&resource.parent_id!==null&&!resources.some(item=>item.id===resource.parent_id));
 function tree(items:AdminResource[]){
  return <ul>{items.map(item=><li key={item.id}><div><strong dir="auto">{item.name}</strong><span>{kindLabels[item.kind]}</span><ResourceStatus resource={item}/></div>
   {children(item.id).length>0&&tree(children(item.id))}</li>)}</ul>;
 }
 return <>
  <DashboardTitle title={user.name} description={user.login_name??user.email}/>
  <div className="admin-user-columns">
   <section className="admin-list admin-management-card">
    <div className="admin-section-title"><h2>Manage account</h2><UserStatus user={user}/></div>
    <form className="editor-form" onSubmit={event=>{
     event.preventDefault();void mutate(endpoint,{action:'rename',name}).catch(()=>{});
    }}>
     <label>Display name<input required maxLength={160} value={name} onChange={event=>setName(event.target.value)}/></label>
     <button className="button secondary" disabled={busy||!name.trim()||name.trim()===user.name}>Save name</button>
    </form>
    {user.platform_role==='member'&&<PlanAssignment user={user} plans={data.plans} busy={busy} mutate={mutate}/>}
    <div className="admin-session-actions">
     {!user.verified&&!user.suspended&&data.canResend&&<button type="button" className="button primary" disabled={busy} onClick={()=>run('resend_activation')}>Resend activation link</button>}
     {!user.verified&&!user.suspended&&!data.canResend&&<button type="button" className="button primary" disabled={busy} onClick={()=>run('approve')}>Approve account</button>}
     <p>{sessions} active {sessions===1?'session':'sessions'}</p>
     <button type="button" className="button secondary" disabled={busy||sessions===0} onClick={()=>run('revoke_sessions','Sign this user out of all sessions?')}>Revoke sessions</button>
     {user.platform_role!=='admin'&&<button type="button" className="button secondary" disabled={busy} onClick={()=>user.suspended?run('restore'):run('suspend','Suspend this account and sign it out of all sessions?')}>
      {user.suspended?'Reactivate account':'Suspend account'}
     </button>}
    </div>
   </section>
   <section className="admin-list admin-management-card">
    <h2>Owned resources</h2>
    {resources.length?<div className="admin-owned-tree">{tree(children(null))}</div>:<p>This account owns no resources.</p>}
   </section>
  </div>
  {data.invitations.length>0&&<>
   <div className="admin-section-title"><h2>Pending invitations</h2></div>
   <div className="admin-table-scroll"><table className="admin-table">
    <thead><tr><th>Resource</th><th>Role</th><th>Expires</th><th>Action</th></tr></thead>
    <tbody>{data.invitations.map(invite=><tr key={invite.id}>
     <th scope="row">{invite.name}</th><td>{invite.role}</td>
     <td>{invite.expires<=Date.now()?'Expired':timeFormat.format(invite.expires)}</td>
     <td><button className="button secondary" disabled={busy||user.suspended||!data.emailAvailable}
      onClick={()=>void mutate(endpoint,{action:'resend_invitation',invitationId:invite.id}).catch(()=>{})}>Resend invite link</button></td>
    </tr>)}</tbody>
   </table></div>
  </>}
  <div className="admin-section-title"><h2>Shared access</h2></div>
  <section className="admin-list" aria-label="Shared access grants">
   {memberships.length?<div className="admin-table-scroll"><table className="admin-table">
    <thead><tr><th scope="col">Granted at</th><th scope="col">Role</th><th scope="col">Manage</th></tr></thead>
    <tbody>{memberships.map(membership=>{
     const target=`${endpoint}/memberships/${membership.id}`;
     return <tr key={membership.id}>
      <th scope="row"><span dir="auto">{membership.name}</span><small>{kindLabels[membership.kind]}{membership.archived?' · Archived':''}</small></th>
      <td><select aria-label={`Role for ${membership.name}`} value={membership.role} disabled={busy}
       onChange={event=>void mutate(target,{action:'change_role',role:event.target.value}).catch(()=>{})}>
       <option value="viewer">Viewer</option><option value="editor">Editor</option>
      </select></td>
      <td><button className="text-button" type="button" disabled={busy} onClick={()=>{
       if(window.confirm('Revoke this access grant? Independent grants will still apply.'))void mutate(target,{action:'revoke'}).catch(()=>{});
      }}>Revoke</button></td>
     </tr>;
    })}</tbody>
   </table></div>:<p className="admin-list-message">This account has no shared access grants.</p>}
  </section>
  <div className="admin-section-title"><h2>Account activity</h2></div>
  <Activity events={activity}/>
 </>;
}

function ResourceDirectory({revision,onExpired,busy,mutate,onOwner}:LoadProps&{busy:boolean;mutate:Mutation;onOwner:(id:string)=>void}) {
 const [query,setQuery]=useState(''),[filters,setFilters]=useState({q:'',page:1,kind:'all',status:'all'});
 const [editing,setEditing]=useState<AdminResource|null>(null);
 const state=useAdminData<AdminPage<AdminResource>>(`resources?${new URLSearchParams({...filters,page:String(filters.page)})}`,revision,onExpired);
 async function save(event:FormEvent){
  event.preventDefault();
  if(!editing)return;
  await mutate(`resources/${editing.id}`,{action:'edit',name:editing.name,description:editing.description});
  setEditing(null);
 }
 return <>
  <DashboardTitle title="Resources" description="Organizations, projects and workspaces across OmniDocs"/>
  <section className="admin-list" aria-label="Workspace inventory">
   <SearchToolbar value={query} onChange={setQuery} onSearch={()=>setFilters({...filters,q:query.trim(),page:1})} placeholder="Search resource or owner">
    <select aria-label="Resource kind" value={filters.kind} onChange={event=>setFilters({...filters,kind:event.target.value,page:1})}>
     <option value="all">All types</option><option value="organization">Organizations</option><option value="project">Projects</option><option value="space">Workspaces</option>
    </select>
    <select aria-label="Resource status" value={filters.status} onChange={event=>setFilters({...filters,status:event.target.value,page:1})}>
     <option value="all">All statuses</option><option value="active">Active</option><option value="archived">Archived</option>
    </select>
   </SearchToolbar>
   <DataFeedback state={state}/>
   {state.data&&(state.data.items.length?<div className="admin-table-scroll"><table className="admin-table">
    <thead><tr><th scope="col">Resource</th><th scope="col">Type</th><th scope="col">Owner</th><th scope="col">Status</th><th scope="col">Manage</th></tr></thead>
    <tbody>{state.data.items.map(resource=><tr key={resource.id}>
     <th scope="row"><span dir="auto">{resource.name}</span>{resource.parent_name&&<small dir="auto">{resource.parent_name}</small>}</th>
     <td>{kindLabels[resource.kind]}</td>
     <td><button type="button" className="admin-row-link" onClick={()=>onOwner(resource.owner_id)}>{resource.owner_name}</button><small>{resource.owner_email}</small></td>
     <td><ResourceStatus resource={resource}/></td>
     <td><div className="admin-resource-actions">
      <button type="button" className="text-button" disabled={busy} onClick={()=>setEditing(resource)}>Edit</button>
      {(resource.archived||!resource.blocked)&&<button type="button" className="text-button" disabled={busy} onClick={()=>{
       if(resource.archived||window.confirm('Archive this resource? Access to it and its descendants will be paused.')){
        void mutate(`resources/${resource.id}`,{action:resource.archived?'restore':'archive'}).catch(()=>{});
       }
      }}>{resource.archived?'Restore':'Archive'}</button>}
     </div></td>
    </tr>)}</tbody>
   </table></div>:<p className="admin-list-message">No matching resources.</p>)}
   {state.data&&<Pagination page={filters.page} total={state.data.total} pageSize={state.data.pageSize} onPage={page=>setFilters({...filters,page})}/>}
  </section>
  {editing&&<section className="admin-list admin-management-card admin-resource-edit">
   <h2>Edit {kindLabels[editing.kind].toLowerCase()} details</h2>
   <form className="editor-form" onSubmit={event=>void save(event).catch(()=>{})}>
    <label>Name<input autoFocus required maxLength={160} value={editing.name} onChange={event=>setEditing({...editing,name:event.target.value})}/></label>
    <label>Description<textarea required maxLength={2000} value={editing.description} onChange={event=>setEditing({...editing,description:event.target.value})}/></label>
    <div className="admin-resource-actions"><button className="button primary" disabled={busy}>Save details</button><button type="button" className="button secondary" disabled={busy} onClick={()=>setEditing(null)}>Cancel</button></div>
   </form>
  </section>}
 </>;
}

function PlanAssignment({user,plans,busy,mutate}:{user:AdminUser;plans:Plan[];busy:boolean;mutate:Mutation}){
 const [id,setId]=useState(user.plan_id);
 const selected=plans.find(plan=>plan.id===id)!;
 const {excess}=quota(selected,user.owned);
 return <form className="editor-form" onSubmit={event=>{
  event.preventDefault();
  void mutate(`users/${user.id}`,{action:'assign_plan',planId:id}).catch(()=>{});
 }}>
  <label>Account plan<select value={id} onChange={event=>setId(event.target.value)}>
   {plans.map(plan=><option key={plan.id} value={plan.id}>{plan.name}</option>)}
  </select></label>
  <p>{kinds.map(kind=>`${kindLabels[kind]}s ${user.owned[kind]}/${selected[kind]??'∞'}`).join(' · ')}</p>
  {excess&&<p role="status" className="hub-quota-note">Over the {kindLabels[excess].toLowerCase()} limit. Existing resources stay editable. Creation and imports will be blocked.</p>}
  <button className="button secondary" disabled={busy||id===user.plan_id}>Save plan</button>
 </form>;
}

function PlanDirectory({revision,onExpired,busy,mutate}:LoadProps&{busy:boolean;mutate:Mutation}){
 const state=useAdminData<Plan[]>('plans',revision,onExpired);
 const [editing,setEditing]=useState<Plan|'new'>();
 const plan=editing==='new'?undefined:editing;
 const builtIn=initialPlans.some(item=>item.id===plan?.id);
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const data=new FormData(event.currentTarget);
  const limits=Object.fromEntries(kinds.map(kind=>[kind,data.get(kind)===''?null:Number(data.get(kind))]));
  const history={versions:data.get('versions')===''?null:Number(data.get('versions')),days:data.get('days')===''?null:Number(data.get('days'))};
  if(plan&&(Number(history.versions??Infinity)<(plan.history?.versions??Infinity)||Number(history.days??Infinity)<(plan.history?.days??Infinity))&&!confirm('Lowering retention can permanently remove older unpinned versions. Continue?'))return;
  void mutate('plans',{id:plan?.id,name:data.get('name'),history,jira:data.has('jira'),...limits}).then(()=>setEditing(undefined)).catch(()=>{});
 }
 return <>
  <DashboardTitle title="Plans" description="New accounts start on Free. Assign plans from Users."/>
  <DataFeedback state={state}/>
  {editing?<form key={plan?.id??'new'} className="admin-list admin-management-card editor-form" onSubmit={submit}>
   <h2>{plan?'Edit plan':'New plan'}</h2>
   <label>Plan name<input autoFocus={!builtIn} required maxLength={48} name="name" readOnly={builtIn} defaultValue={plan?.name}/></label>
   <p>Leave a limit blank for unlimited access. Use 0 to prevent creation of that resource.</p>
   {kinds.map(kind=><label key={kind}>{kindLabels[kind]}s<input type="number" min="0" max="2147483647" step="1" name={kind}
    defaultValue={plan?plan[kind]??'':0} placeholder="Unlimited"/></label>)}
   <label>Versions per item<input name="versions" type="number" min="1" max="1000000" defaultValue={plan?.history?.versions??''} placeholder="Unlimited"/></label>
   <label>History retention in days<input name="days" type="number" min="1" max="36500" defaultValue={plan?.history?.days??''} placeholder="Unlimited"/></label>
   <p>Unpinned versions expire at either limit. The current version, releases and referenced history are protected. Blank means unlimited.</p>
   <label><input type="checkbox" name="jira"  defaultChecked={plan?.jira!==false}/> Allow Jira for organizations owned by members on this plan</label>
   {plan&&<p>Changes apply to all members on this plan. Lower limits keep existing resources editable and block new resources while usage exceeds a limit.</p>}
   <div className="editor-actions">
    <button type="button" className="button secondary" disabled={busy} onClick={()=>setEditing(undefined)}>Cancel</button>
    <button className="button primary" disabled={busy}>Save plan</button>
   </div>
  </form>:state.data&&<>
   <div className="admin-section-title"><h2>Account limits</h2><button className="button primary" onClick={()=>setEditing('new')}>New plan</button></div>
   <div className="admin-table-scroll"><table className="admin-table">
    <thead><tr><th>Plan</th>{kinds.map(kind=><th key={kind}>{kindLabels[kind]}s</th>)}<th>Versions</th><th>Days</th><th>Actions</th></tr></thead>
    <tbody>{state.data.map(item=><tr key={item.id}>
     <th scope="row">{item.name}</th>{kinds.map(kind=><td key={kind}>{item[kind]??'Unlimited'}</td>)}
     <td>{item.history?.versions??'Unlimited'}</td><td>{item.history?.days??'Unlimited'}</td>
     <td><button className="button secondary" aria-label={`Edit ${item.name}`} onClick={()=>setEditing(item)}>Edit</button></td>
    </tr>)}</tbody>
   </table></div>
  </>}
 </>;
}

function MailPanel({revision,onExpired,busy,mutate,token}:LoadProps&{token:string;busy:boolean;mutate:Mutation}){
 const state=useAdminData<MailSetup>('mail',revision,onExpired);
 const settings=state.data?.settings;
 const [dirty,setDirty]=useState(false);
 const [passwordRequired,setPasswordRequired]=useState(false);
 const [saveError,setSaveError]=useState('');
 const [recipient,setRecipient]=useState('');
 function trackChanges(form:HTMLFormElement){
  const fields=new FormData(form);
  const username=String(fields.get('username')).trim();
  const tlsNameChanged=String(fields.get('tlsServerName')).trim().toLowerCase()!==(settings?.tlsServerName??'');
  setSaveError('');
  setPasswordRequired(!!username&&(tlsNameChanged||!state.data?.hasPassword||!settings||
   username!==settings.username||String(fields.get('host')).trim()!==settings.host||
   Number(fields.get('port'))!==settings.port||fields.get('security')!==settings.security));
  if(!settings)return;
  setDirty(tlsNameChanged||!!fields.get('password')||Object.entries(settings).some(([name,value])=>
   fields.get(name)!==(name==='enabled'?(value?'yes':'no'):String(value))));
 }
 function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const fields=new FormData(event.currentTarget);
  void mutate('mail',{...Object.fromEntries(fields),port:Number(fields.get('port')),enabled:fields.get('enabled')==='yes'}).then(()=>{
   setDirty(false);setPasswordRequired(false);setSaveError('');
  }).catch(error=>setSaveError(error.message));
 }
 return <>
  <DashboardTitle title="Mail setup" description="Save your SMTP settings, send a test, then enable delivery."/>
  <MailDebug token={token} onExpired={onExpired}/>
  <MailHistory revision={revision} onExpired={onExpired}/>
  <DataFeedback state={state}/>
  {state.data&&<>
   <div className="admin-user-columns">
    <section className="admin-list admin-management-card">
     <form className="editor-form" onSubmit={save} onChange={event=>trackChanges(event.currentTarget)} autoComplete="off">
      <h2>SMTP server</h2>
      <label>Host<input required name="host" autoComplete="off" placeholder="smtp.example.com" defaultValue={settings?.host}/></label>
      <label>Port<input required name="port" type="number" min="1" max="65535" defaultValue={settings?.port??587}/></label>
      <label>Encryption<select name="security" defaultValue={settings?.security??'starttls'}>
       <option value="starttls">STARTTLS (usually 587)</option><option value="tls">TLS (usually 465)</option>
      </select></label>
      <label>TLS Server Name (SNI)<input name="tlsServerName" autoComplete="off" maxLength={253} aria-describedby="smtp-sni-help" placeholder="mail.example.com" defaultValue={settings?.tlsServerName}/></label>
      <p id="smtp-sni-help">Optional. When Host is an IP address, enter the DNS name on the mail server certificate. Leave blank to use Host. Changing this name requires re-entering any saved password.</p>
      <label>Username<input name="username" autoComplete="off" defaultValue={settings?.username} placeholder="Optional for a trusted relay"/></label>
      <label>Password<input name="password" type="password" autoComplete="new-password" required={passwordRequired}
       aria-describedby={passwordRequired?'smtp-password-help':undefined}
       placeholder={state.data.hasPassword&&!passwordRequired?'Leave blank to keep saved password':'SMTP password or app password'}/></label>
      {passwordRequired&&<p id="smtp-password-help" role="status">Enter the SMTP password to save this username and server configuration.</p>}
      <label>Sender name<input name="sender" required defaultValue={settings?.sender??'OmniDocs'}/></label>
      <label>Sender email<input name="from" type="email" autoComplete="off" required defaultValue={settings?.from} placeholder="notifications@example.com"/></label>
      <label>Delivery<select name="enabled" defaultValue={settings?.enabled?'yes':'no'}>
       <option value="no">SMTP off · {state.data.fallback}</option><option value="yes">Use SMTP</option>
      </select></label>
      {saveError&&<p role="alert" className="editor-error">Mail settings were not saved. {saveError}</p>}
      <button className="button primary" disabled={busy}>Save mail settings</button>
     </form>
    </section>
    <section className="admin-list admin-management-card">
     <form className="editor-form" onSubmit={event=>{
      event.preventDefault();
      if(!dirty)void mutate('mail/test',{to:recipient}).catch(()=>{});
     }}>
      <h2>Test delivery</h2>
      <p>Active delivery method <strong>{settings?.enabled?'SMTP':state.data.fallback}</strong></p>
      {settings?.username&&<p>Saved SMTP username <strong>{settings.username}</strong></p>}
      {settings&&<p>Saved SMTP sender <strong>{settings.sender} &lt;{settings.from}&gt;</strong></p>}
      <p>The test uses the last saved SMTP settings, even when SMTP is off. Choose email verification under Settings to send registration links automatically.</p>
      {dirty&&<p role="status">Save mail settings before sending a test with your changes.</p>}
      <label>Test recipient<input name="to" type="email" autoComplete="off" required value={recipient} onChange={event=>setRecipient(event.target.value)} placeholder="you@example.com"/></label>
      <button className="button secondary" disabled={busy||!settings||dirty}>Send test email</button>
     </form>
     <h2>Default messages</h2>
     <p>Examples use a sample workspace and placeholder links.</p>
     {state.data.previews.map(item=><details key={item.event} className="mail-preview">
      <summary>{item.event}</summary>
      <strong>{item.subject}</strong><p>{item.text}</p>
     </details>)}
    </section>
   </div>
  </>}
 </>;
}

function AnalyticsPanel({revision,onExpired,busy,mutate}:LoadProps&{busy:boolean;mutate:Mutation}){
 const state=useAdminData<AnalyticsSettings>('analytics',revision,onExpired);
 return <>
  <DashboardTitle title="Analytics" description="Measure visits to the public landing page. Sign-in, admin, shared links and private workspaces are excluded."/>
  <DataFeedback state={state}/>
  {state.data&&<AnalyticsForm settings={state.data} busy={busy} mutate={mutate}/>}
 </>;
}

function AnalyticsForm({settings,busy,mutate}:{settings:AnalyticsSettings;busy:boolean;mutate:Mutation}){
 const [value,setValue]=useState(settings);
 const {clarity,google,matomo}=value;
 const providers=[
  {key:'clarity',title:'Microsoft Clarity',description:'Session recordings and heatmaps',fields:<label>Project ID
   <input required={clarity.enabled} placeholder="abc123xyz4" value={clarity.projectId} onChange={e=>setValue({...value,clarity:{...clarity,projectId:e.target.value}})}/>
  </label>},
  {key:'google',title:'Google Analytics 4',description:'Page views and visitor statistics',fields:<label>Measurement ID
   <input required={google.enabled} placeholder="G-XXXXXXXXXX" value={google.measurementId} onChange={e=>setValue({...value,google:{...google,measurementId:e.target.value}})}/>
  </label>},
  {key:'matomo',title:'Matomo',description:'Page views via the tracking API',fields:<>
   <label>Matomo URL<input type="url" required={matomo.enabled} placeholder="https://stats.example.com/" value={matomo.url} onChange={e=>setValue({...value,matomo:{...matomo,url:e.target.value}})}/></label>
   <label>Site ID<input inputMode="numeric" required={matomo.enabled} placeholder="1" value={matomo.siteId} onChange={e=>setValue({...value,matomo:{...matomo,siteId:e.target.value}})}/></label>
  </>},
 ] as const;
 return <form className="admin-analytics" onSubmit={e=>{e.preventDefault();void mutate('analytics',value).catch(()=>{});}}>
  {providers.map(({key,title,description,fields})=><section className="admin-list admin-management-card" key={key}>
   <div><h2>{title}</h2><p>{description}</p>
    <label><input type="checkbox" checked={value[key].enabled} aria-label={'Enable '+title} onChange={e=>setValue({...value,[key]:{...value[key],enabled:e.target.checked}})}/> {value[key].enabled?'Enabled':'Disabled'}</label>
   </div>
   <div className="editor-form">{fields}</div>
  </section>)}
  <p>Tracking starts after visitor consent. Enter public IDs only. Changes apply on the next page load.</p>
  <button className="button primary" disabled={busy}>{busy?'Saving…':'Save analytics settings'}</button>
 </form>;
}

function GitServerReview({revision,onExpired,busy,mutate}:LoadProps&{busy:boolean;mutate:Mutation}){
 const state=useAdminData<{scope:string;organization:string;id:string;server:string;provider:string;name:string;status:string}[]>('git-servers',revision,onExpired);
 return <section className="admin-list admin-management-card">
  <h2>Self-hosted Git servers</h2>
  <DataFeedback state={state}/>
  {state.data?.length===0&&<p>No servers registered by organizations.</p>}
  {state.data?.map(item=>{
   const approve=item.status==='pending';
   return <article key={item.id} className="editor-form">
    <strong>{item.organization} · {item.name}</strong>
    <small>Organization ID · {item.scope}</small>
    <code dir="ltr" style={{overflowWrap:'anywhere'}}>{item.server}</code>
    <span>{item.provider==='github'?'GitHub Enterprise Server':'GitLab'} · {item.status}</span>
    {approve||item.status==='approved'?<button className="button secondary" disabled={busy} onClick={()=>{
     if(confirm(approve?'Verify ownership and network access before allowing '+item.organization+' to send Git credentials to '+item.server+'. Approve this server?':'Pause new connections and sync for '+item.server+' in '+item.organization+'? Existing indexes will remain.'))
      void mutate('git-servers',{scope:item.scope,id:item.id,server:item.server,provider:item.provider,approve}).catch(()=>{});
    }}>{approve?'Approve server':'Revoke approval'}</button>:<small>Managed by deployment configuration</small>}
   </article>;
  })}
 </section>;
}
