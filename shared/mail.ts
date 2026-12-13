export type SmtpSettings={
 host:string;port:number;security:'tls'|'starttls';username:string;from:string;sender:string;enabled:boolean;
};
export type MailSetup={
 settings:SmtpSettings|null;hasPassword:boolean;fallback:'Webhook'|'Development mailbox'|'None';
 previews:{event:string;subject:string;text:string}[];
};
