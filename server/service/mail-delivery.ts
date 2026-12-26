import type {MailDelivery} from '../../shared/mail.ts';
import type {SQL} from './database.ts';

export const deliverySchema=[
 `CREATE TABLE IF NOT EXISTS mail_delivery (
   id TEXT PRIMARY KEY,recipient TEXT NOT NULL,subject TEXT NOT NULL,updated BIGINT NOT NULL,
   state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,message_id TEXT
 )`,
 'CREATE INDEX IF NOT EXISTS delivery_updated ON mail_delivery(updated)',
 'CREATE INDEX IF NOT EXISTS delivery_recipient ON mail_delivery(recipient,updated)',
];

export async function trackMail(sql:SQL,id:string,recipient:string,subject:string){
 await sql.run("INSERT INTO mail_delivery(id,recipient,subject,updated,state) VALUES(?,?,?,?,'queued')",
  [id,recipient,subject,Date.now()]);
}

export async function recordDelivery(sql:SQL,id:string,attempts:number,state:MailDelivery['state'],messageId?:string){
 await sql.run('UPDATE mail_delivery SET state=?,attempts=?,updated=?,message_id=? WHERE id=?',
  [state,attempts,Date.now(),messageId??null,id]);
}

export async function expireMail(sql:SQL,now:number){
 await sql.run(`UPDATE mail_delivery SET state='expired',updated=? WHERE id IN
  (SELECT id FROM mail_outbox WHERE expires_at<=? AND delivered<>1)`,[now,now]);
 await sql.run('DELETE FROM mail_outbox WHERE expires_at<=? OR delivered=1',[now]);
 await sql.run('DELETE FROM mail_delivery WHERE updated<?',[now-30*86400_000]);
}

export async function deliveryHistory(sql:SQL,id?:string,userId?:string):Promise<MailDelivery[]>{
 const filter=id?'WHERE d.id=?':userId?'WHERE d.recipient=(SELECT email FROM users WHERE id=?)':'';
 const rows=await sql.all<MailDelivery & {next_at:string|number|null}>(`
  SELECT d.id,d.recipient,d.subject,d.updated,d.message_id AS "messageId",o.next_at,
   COALESCE(o.attempts,d.attempts) AS attempts,
   CASE WHEN o.delivered=2 THEN 'sending'
        WHEN o.id IS NULL AND d.state IN ('queued','retry') THEN 'cancelled'
        ELSE d.state END AS state
  FROM mail_delivery d LEFT JOIN mail_outbox o ON o.id=d.id ${filter}
  ORDER BY d.updated DESC,d.id DESC LIMIT 50`,id?[id]:userId?[userId]:[]);
 return rows.map(({next_at,...row})=>({...row,updated:Number(row.updated),
  nextAttempt:row.state==='retry'?Number(next_at):null}));
}
