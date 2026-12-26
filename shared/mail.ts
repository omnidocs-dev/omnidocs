export type SmtpSettings={
 host:string;tlsServerName?:string;port:number;security:'tls'|'starttls';username:string;from:string;sender:string;enabled:boolean;
};
export type MailSetup={
 settings:SmtpSettings|null;hasPassword:boolean;fallback:'Webhook'|'Development mailbox'|'None';
 previews:{event:string;subject:string;text:string}[];
};

export type MailDelivery={
 id:string;recipient:string;subject:string;updated:number;attempts:number;nextAttempt:number|null;
 state:'queued'|'sending'|'retry'|'smtp'|'webhook'|'local'|'expired'|'cancelled'|'failed';
 messageId:string|null;
};
