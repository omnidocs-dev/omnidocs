import {useEffect,useRef,useState} from 'react';
import {AdminRequestError,adminRequest} from './admin-client';
import type {MailDelivery} from '../shared/mail';

export type MailReceipt={
 mailId?:string;activationUrl?:string;invitationUrl?:string;expires?:number;queued?:boolean;reused?:boolean;
};
const labels:Record<MailDelivery['state'],string>={
 queued:'Queued',sending:'Sending',retry:'Failed · retry scheduled',smtp:'Accepted by SMTP',
 webhook:'Accepted by webhook',local:'Saved locally',expired:'Expired before sending',
 cancelled:'Removed from queue',failed:'Failed',
};
const date=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'medium'});

function DeliveryStatus({item}:{item:MailDelivery}){
 return <span className="mail-status" data-state={item.state}>
  <strong>{labels[item.state]}</strong>
  {item.nextAttempt&&<small>Next attempt {date.format(item.nextAttempt)}</small>}
  {item.messageId&&<small>Message ID {item.messageId}</small>}
 </span>;
}

export function MailHistory({mailId,userId,revision,onExpired}:{mailId?:string;userId?:string;revision:number;onExpired:()=>Promise<void>}){
 const [rows,setRows]=useState<MailDelivery[]>(),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let active=true,timer:number|undefined;
  const endpoint='mail/history'+(mailId?'?id='+mailId:userId?'?userId='+userId:'');
  async function load(){
   try{
    const data=await adminRequest<MailDelivery[]>(endpoint);
    if(!active)return;
    setError('');setRows(data);
    const pending=data.some(row=>['queued','sending','retry'].includes(row.state));
    if(pending||!mailId)timer=window.setTimeout(load,pending?3000:15000);
   }catch(err){
    if(!active)return;
    if(err instanceof AdminRequestError&&err.status===401)void onExpired();
    setError('Could not refresh mail status.');
   }
  }
  void load();
  return ()=>{active=false;window.clearTimeout(timer);};
 },[mailId,userId,revision,refresh,onExpired]);
 const button=<button className="text-button" type="button" onClick={()=>setRefresh(value=>value+1)}>Refresh status</button>;
 if(mailId)return <div role="status">{error||(!rows?'Checking delivery…':rows[0]?<DeliveryStatus item={rows[0]}/>:'No record available.')} {button}</div>;
 return <section className="mail-history">
  <div className="admin-section-title"><h2>Recent emails</h2>{button}</div>
  <p>Last 50 messages in 30 days. Server acceptance does not confirm inbox delivery.</p>
  {error&&<p role="alert">{error}</p>}
  {rows?.length?<div className="admin-table-scroll"><table className="admin-table">
   <thead><tr><th>Message</th><th>Status</th><th>Attempts</th><th>Updated</th></tr></thead>
   <tbody>{rows.map(item=><tr key={item.id}>
    <th scope="row">{item.subject}<small>{item.recipient}</small></th>
    <td><DeliveryStatus item={item}/></td><td>{item.attempts}</td><td>{date.format(item.updated)}</td>
   </tr>)}</tbody>
  </table></div>:<p>{rows?'No recent messages.':'Loading…'}</p>}
 </section>;
}

export function LinkReceipt({receipt,onExpired,onClose}:{receipt:MailReceipt;onExpired:()=>Promise<void>;onClose:()=>void}){
 const url=receipt.activationUrl??receipt.invitationUrl!;
 const field=useRef<HTMLInputElement>(null);
 const [feedback,setFeedback]=useState('');
 useEffect(()=>{field.current?.scrollIntoView({block:'center'});},[]);
 async function copy(){
  try{await navigator.clipboard.writeText(url);setFeedback('Copied.');}
  catch{field.current?.select();setFeedback('Link selected. Copy it using your keyboard.');}
 }
 return <section className="admin-list admin-management-card editor-form">
  <label>{receipt.activationUrl?'One-time activation link':'Invitation link'}
   <input ref={field} readOnly value={url} onFocus={event=>event.target.select()}/>
  </label>
  <div className="editor-actions">
   <button className="button secondary" onClick={()=>void copy()}>Copy link</button>
   <button className="text-button" onClick={onClose}>Dismiss</button>
   <span role="status">{feedback}</span>
  </div>
  <p>Share only with the intended recipient. {receipt.expires&&<>Expires {date.format(receipt.expires)}.</>}</p>
  {receipt.mailId?<MailHistory mailId={receipt.mailId} revision={0} onExpired={onExpired}/>:<p>Mail delivery is off. Share the link privately.</p>}
 </section>;
}
