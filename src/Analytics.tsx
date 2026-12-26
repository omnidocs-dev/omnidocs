import {useEffect,useState} from 'react';
import type {PublicAnalytics} from '../shared/analytics';

const key='omnidocs.analytics';
let started=false;
export function analyticsStarted(){return started;}

function script(src:string){
 const element=document.createElement('script');
 element.async=true;
 element.referrerPolicy='no-referrer';
 element.src=src;
 document.head.appendChild(element);
}

type TrackerWindow=Window&{
 dataLayer?:IArguments[];
 clarity?:((...args:unknown[])=>void)&{q?:IArguments[]};
};

function start(config:PublicAnalytics){
 if(started||!['/','/index.html'].includes(location.pathname)||!/^#?\/?(landing)?$/.test(location.hash))return;
 started=true;
 const win=window as TrackerWindow;
 const url=location.origin+'/';
 if(config.google){
  function gtag(..._args:unknown[]){(win.dataLayer??=[]).push(arguments);}
  gtag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_personalization:'denied',ad_user_data:'denied'});
  gtag('js',new Date());
  gtag('config',config.google,{page_location:url,allow_google_signals:false,allow_ad_personalization_signals:false});
  script('https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(config.google));
 }
 if(config.clarity){
  win.clarity=function(){(win.clarity!.q??=[]).push(arguments);};
  win.clarity('consentv2',{analytics_Storage:'granted',ad_Storage:'denied'});
  script('https://www.clarity.ms/tag/'+encodeURIComponent(config.clarity));
 }
 if(config.matomo){
  const target=new URL('matomo.php',config.matomo.url);
  target.search=new URLSearchParams({idsite:config.matomo.siteId,rec:'1',url,action_name:'OmniDocs landing page',rand:String(Math.random())}).toString();
  const pixel=new Image();
  pixel.referrerPolicy='no-referrer';
  pixel.src=target.href;
 }
}

function preference(config:PublicAnalytics){
 try{
  const stored=JSON.parse(localStorage.getItem(key)??'null');
  if(stored?.providers===JSON.stringify(config)&&typeof stored.allowed==='boolean')return stored.allowed as boolean;
 }catch{/* Ask again when storage is unavailable. */}
}

export function Analytics(){
 const [config,setConfig]=useState<PublicAnalytics>(),[open,setOpen]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/analytics',{signal:controller.signal}).then(async response=>{
   if(!response.ok)return;
   const data:PublicAnalytics=await response.json();
   if(controller.signal.aborted||!Object.keys(data).length)return;
   setConfig(data);
   const allowed=preference(data);
   if(allowed)start(data);
   setOpen(allowed===undefined);
  }).catch(()=>{/* Tracking failures must not block the landing page. */});
  return ()=>controller.abort();
 },[]);
 if(!config)return null;
 function choose(allowed:boolean){
  if(!config)return;
  try{localStorage.setItem(key,JSON.stringify({providers:JSON.stringify(config),allowed}));}catch{/* Apply this choice for the current visit. */}
  setOpen(false);
  if(allowed)start(config);
  else if(started){
   (window as TrackerWindow).clarity?.('consentv2',{analytics_Storage:'denied',ad_Storage:'denied'});
   location.reload();
  }
 }
 const names=[config.google&&'Google Analytics',config.clarity&&'Microsoft Clarity',config.matomo&&'Matomo'].filter(Boolean).join(', ');
 return <>
  <button onClick={()=>setOpen(true)}>Analytics preferences</button>
  {open&&<aside className="od-consent" aria-label="Analytics preferences">
   <strong>Allow analytics on this page?</strong>
   <p>We use {names} to understand visits to this landing page.{config.clarity?' Clarity records interactions and creates heatmaps.':''} You can change your choice in the footer.</p>
   <div><button onClick={()=>choose(false)}>Decline</button><button onClick={()=>choose(true)}>Allow analytics</button></div>
  </aside>}
 </>;
}
