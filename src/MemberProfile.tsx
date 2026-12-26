import {useEffect,useState,type FormEvent} from 'react';
import {ArrowLeft,CheckCircle,LockKey,UserCircle} from '@phosphor-icons/react';
import {PasswordField} from './SignInFields';
import {pageRequest} from './page-client';

type Profile={name:string;email:string;joined:number;linked:boolean;hasPassword:boolean;canChangePassword:boolean};
type Props={csrf:string;onName:(name:string)=>void;onSession:(csrf:string)=>void};
export function MemberProfile({csrf,onName,onSession}:Props){
 const [profile,setProfile]=useState<Profile>(),[name,setName]=useState('');
 const [current,old]=useState(''),[next,change]=useState(''),[repeat,confirm]=useState('');
 const [busy,wait]=useState(false),[error,report]=useState(''),[notice,announce]=useState('');
 useEffect(()=>{
  let active=true;
  pageRequest<Profile>('/api/profile').then(p=>{if(active){setProfile(p);setName(p.name);}})
   .catch(err=>{if(active)report(err.message);});
  return ()=>{active=false;};
 },[]);
 async function save(event:FormEvent,security=false){
  event.preventDefault();
  if(!profile||busy)return;
  wait(true);report('');announce('');
  try{
   if(security){
    if(next!==repeat)throw Error('The new passwords do not match.');
    if(current===next)throw Error('Choose a different new password.');
    const result=await pageRequest<{csrf:string}>('/api/auth/change-password',csrf,{currentPassword:current,newPassword:next});
    onSession(result.csrf);old('');change('');confirm('');
    announce('Password changed. Your other sessions have been signed out.');
   }else{
    const updated=await pageRequest<Profile>('/api/profile',csrf,{name});
    setProfile(updated);setName(updated.name);onName(updated.name);
    announce('Display name saved.');
   }
  }catch(e){report(e instanceof Error?e.message:'Could not save your changes.');}
  finally{wait(false);}
 }
 return <main className="member-profile">
  <a href="#/"><ArrowLeft/>Dashboard</a>
  <h1>My profile</h1>
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {!profile&&!error&&<p>Loading profile…</p>}
  {profile&&<div className="profile-columns">
   <section>
    <h2><UserCircle weight="duotone"/>Account</h2>
    <form onSubmit={e=>void save(e)}>
     <label>Display name<input dir="auto" autoComplete="name" required maxLength={160} value={name} onChange={e=>setName(e.target.value)}/></label>
     <button className="button primary" disabled={busy||!name.trim()||name.trim()===profile.name}>Save name</button>
    </form>
    <dl><dt>Email <CheckCircle aria-label="Verified" weight="fill"/></dt><dd>{profile.email}</dd>
     <dt>Sign-in method</dt><dd>{profile.linked?(profile.hasPassword?'Password and ZITADEL SSO':'ZITADEL SSO'):'Email and password'}</dd>
     <dt>Member since</dt><dd>{new Date(profile.joined).toLocaleDateString(undefined,{dateStyle:'long'})}</dd>
    </dl>
   </section>
   <section>
    <h2><LockKey weight="duotone"/>{profile.canChangePassword?'Change password':'Sign-in security'}</h2>
    {profile.canChangePassword?<form onSubmit={e=>void save(e,true)}>
     <input type="hidden" autoComplete="username" value={profile.email}/>
     <PasswordField label="Current password" value={current} onChange={old}/>
     <PasswordField label="New password" minLength={12} isNew value={next} onChange={change}/>
     <small>Use 12 to 128 characters.</small>
     <PasswordField label="Confirm new password" minLength={12} isNew value={repeat} onChange={confirm}/>
     <p>Changing your password signs you out on other devices.</p>
     <button className="button primary" disabled={busy}>Change password</button>
    </form>:<p>{profile.hasPassword?'Sign in with your email and OmniDocs password to change your local password.':'Your organization manages your password through ZITADEL. Use your SSO account to change it.'}</p>}
   </section>
  </div>}
 </main>;
}
