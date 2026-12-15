import type {SQL} from './database.ts';
import {queueMail} from './mail.ts';
import {pageUrl} from '../../shared/pages.ts';

const day=86_400_000;
const tehranOffset=210*60_000; // Iran uses UTC+03:30 year-round since 2023.
const dateFormat=new Intl.DateTimeFormat('fa-IR',{dateStyle:'long',timeZone:'Asia/Tehran'});
const timeFormat=new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Tehran'});
const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const labels:Record<string,string>={
 architecture:'معماری',layout:'چیدمان نمودار',created:'صفحه جدید',edited:'ویرایش صفحه',discussion:'نظر جدید',
 'page.move':'جابه‌جایی صفحه','page.policy':'دسترسی صفحه','page.archive':'بایگانی صفحه','page.restore':'بازیابی صفحه',
 'invitation.create':'دعوت عضو','invitation.accept':'پذیرش دعوت','membership.revoke':'لغو عضویت',
 'share.create':'ساخت لینک اشتراک','share.revoke':'لغو لینک اشتراک',
 submitted:'درخواست بررسی',changes_requested:'درخواست اصلاح',approved:'تأیید تغییرات',comment:'نظر روی تغییرات',rebased:'به‌روزرسانی درخواست',
};
type Change={email:string;space:string;name:string;page:string|null;kind:string;title:string;actor:string;at:number|string};

// Only published versions and activity metadata belong in mail. Never include draft or comment bodies.
const activity=`
 WITH activity(space,page,kind,title,actor,at) AS (
  SELECT space_id,NULL,CASE WHEN presentation=1 THEN 'layout' ELSE 'architecture' END,title,author,created_at
   FROM space_versions WHERE author_id IS NOT NULL
  UNION ALL SELECT p.space_id,p.id,CASE WHEN v.version=1 THEN 'created' ELSE 'edited' END,v.title,v.author,v.created
   FROM wiki_versions v JOIN wiki_pages p ON p.id=v.page
  UNION ALL SELECT p.space_id,p.id,'discussion',p.title,c.author,c.created
   FROM wiki_comments c JOIN wiki_pages p ON p.id=c.page
  UNION ALL SELECT p.space_id,p.id,a.action,p.title,u.name,a.created_at
   FROM audit_events a JOIN wiki_pages p ON p.id=a.resource_id JOIN users u ON u.id=a.user_id
   WHERE a.action IN ('page.move','page.archive','page.restore','page.policy')
  UNION ALL SELECT a.resource_id,NULL,a.action,'',u.name,a.created_at FROM audit_events a JOIN users u ON u.id=a.user_id
   WHERE a.action IN ('invitation.create','invitation.accept','membership.revoke','share.create','share.revoke')
  UNION ALL SELECT p.space_id,NULL,e.action,p.title,e.actor,e.created_at
   FROM space_history_events e JOIN space_proposals p ON p.id=e.proposal_id
   WHERE e.action IN ('submitted','changes_requested','approved','comment','rebased')
 )
 SELECT u.email,r.name,a.* FROM activity a JOIN resources r ON r.id=a.space AND r.kind='space'
 JOIN users u ON u.id=r.owner_id LEFT JOIN resources parent ON parent.id=r.parent_id
 WHERE a.at>=? AND a.at<? AND u.verified=1
 AND NOT EXISTS (SELECT 1 FROM suspended_users s WHERE s.user_id=u.id)
 AND NOT EXISTS (SELECT 1 FROM archived_resources ar WHERE ar.resource_id IN (r.id,r.parent_id,parent.parent_id))
 ORDER BY u.email,r.name,r.id,a.at DESC`;

export function dailyReport(origin:string,start:number,changes:Change[]){
 const date=dateFormat.format(start);
 const subject='گزارش روزانه تغییرات OmniDocs | '+date;
 const spaces=new Map<string,Change[]>();
 for(const change of changes){
  if(!spaces.has(change.space))spaces.set(change.space,[]);
  spaces.get(change.space)!.push(change);
 }
 const summary=changes.length.toLocaleString('fa-IR')+' تغییر در '+spaces.size.toLocaleString('fa-IR')+' فضای کاری';
 const text=[subject,summary];
 const cards:string[]=[];
 for(const [space,items] of spaces){
  const name=items[0].name,url=origin+'/#/space/'+space;
  text.push('',name+' · '+items.length,url);
  const counts=new Map<string,number>();
  for(const item of items){
   const label=labels[item.kind];
   counts.set(label,(counts.get(label)??0)+1);
  }
  const sections=Array.from(counts,([label,n])=>label+' ('+n.toLocaleString('fa-IR')+')').join('  ·  ');
  text.push(sections);
  const rows=items.slice(0,20).map(item=>{
   const href=item.page?origin+'/'+pageUrl(space,item.page):url;
   const title=item.title||name,kind=labels[item.kind],time=timeFormat.format(Number(item.at));
   text.push([kind,title,item.actor,time].join(' · ')+(item.page?' '+href:''));
   return `<tr><td style="padding:14px 20px;border-top:1px solid #e6eceb">
    <span style="color:#087566;font-size:13px;font-weight:bold">${kind}</span>
    <div style="margin:3px 0"><a dir="auto" style="color:#172e3c;text-decoration:none;font-weight:bold;overflow-wrap:anywhere" href="${escape(href)}">${escape(title)}</a></div>
    <span style="font-size:13px;color:#546873"><bdi>${escape(item.actor)}</bdi> &nbsp;·&nbsp; ${time}</span></td></tr>`;
  });
  const more=items.length>20?(items.length-20)+' تغییر دیگر · ':'';
  if(more)text.push(more+url);
  cards.push(`<table role="presentation" width="100%" cellspacing="0" style="background:white;border:1px solid #dfe8e5;border-radius:14px;margin:18px 0">
   <tr><td style="padding:16px 20px;font-size:18px;font-weight:bold"><bdi>${escape(name)}</bdi> <span style="color:#087566;font-size:14px"> · ${items.length.toLocaleString('fa-IR')} تغییر</span>
   <div style="font-size:13px;font-weight:normal;color:#546873;margin-top:6px">${sections}</div></td></tr>
   ${rows.join('')}
   <tr><td style="padding:14px 20px;border-top:1px solid #e6eceb"><a style="color:#06685c" href="${escape(url)}">${more}مشاهده فضای کاری ←</a></td></tr></table>`);
 }
 const html=`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#f1f5f4">
 <div dir="rtl" style="max-width:600px;margin:auto;padding:20px;text-align:right;font:15px/1.8 Tahoma,Arial,sans-serif;color:#172e3c">
 <div style="background:#12333d;color:white;border-radius:16px;padding:24px">
 <div style="color:#9fe6d6">OmniDocs &nbsp;·&nbsp; ${date}</div>
 <h1 style="font-size:23px;margin:12px 0 4px">گزارش روزانه تغییرات</h1>${summary}</div>
 ${cards.join('')}<div style="font-size:12px;color:#546873">این گزارش برای سازنده فضای کاری ارسال شده است. ساعت‌ها به وقت تهران هستند.</div>
 </div></body></html>`;
 return {subject,text:text.join('\n'),html};
}

// The daily claim and outbox inserts commit together, including across service replicas.
export async function queueDailyReports(sql:SQL,origin:string,now:number){
 const local=now+tehranOffset;
 const end=Math.floor((local-8*3600_000)/day)*day-tehranOffset;
 const start=end-day;
 const [claim]=await sql.all(`INSERT INTO service_settings(key,value) VALUES('daily_report_end',?)
  ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE service_settings.value<excluded.value RETURNING key`,[String(end)]);
 if(!claim)return;
 const owners=new Map<string,Change[]>();
 for(const item of await sql.all<Change>(activity,[start,end])){
  if(!owners.has(item.email))owners.set(item.email,[]);
  owners.get(item.email)!.push(item);
 }
 for(const [email,changes] of owners)await queueMail(sql,email,dailyReport(origin,start,changes));
}
