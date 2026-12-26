import {z} from 'zod';
import type {AnalyticsSettings,PublicAnalytics} from '../../shared/analytics.ts';
import type {SQL} from './database.ts';

const defaults:AnalyticsSettings={
 clarity:{enabled:false,projectId:''},
 google:{enabled:false,measurementId:''},
 matomo:{enabled:false,url:'',siteId:''},
};
const enabled=z.boolean();
const matomoUrl=z.string().trim().max(512).transform((value,ctx)=>{
 if(!value)return '';
 const url=URL.parse(value);
 if(!url||url.protocol!=='https:'||url.username||url.password||/[?#\\]/.test(value)){
  ctx.addIssue({code:'custom',message:'Use the HTTPS base URL of your Matomo server without credentials, query or fragment.'});
  return z.NEVER;
 }
 url.pathname=url.pathname.replace(/\/matomo\.(php|js)$/i,'/').replace(/\/*$/,'/');
 return url.href;
});
export const analyticsInput=z.object({
 clarity:z.object({enabled,projectId:z.string().trim().regex(/^[a-zA-Z0-9]{0,64}$/,'Enter a Clarity project ID, without the script.')}).strict(),
 google:z.object({enabled,measurementId:z.string().trim().toUpperCase().regex(/^(?:G-[A-Z0-9]{4,32})?$/,'Enter a GA4 measurement ID starting with G-.')}).strict(),
 matomo:z.object({enabled,url:matomoUrl,siteId:z.string().trim().regex(/^(?:[1-9]\d{0,14})?$/,'Matomo site ID must be a positive number.')}).strict(),
}).strict().superRefine(({clarity,google,matomo},ctx)=>{
 if(clarity.enabled&&!clarity.projectId)ctx.addIssue({code:'custom',message:'Enter the Clarity project ID.'});
 if(google.enabled&&!google.measurementId)ctx.addIssue({code:'custom',message:'Enter the GA4 measurement ID.'});
 if(matomo.enabled&&(!matomo.url||!matomo.siteId))ctx.addIssue({code:'custom',message:'Enter both the Matomo URL and site ID.'});
});

export async function readAnalytics(sql:SQL):Promise<AnalyticsSettings>{
 const [row]=await sql.all<{value:string}>("SELECT value FROM service_settings WHERE key='analytics'");
 return row?analyticsInput.parse(JSON.parse(row.value)):defaults;
}
export function publicAnalytics({clarity,google,matomo}:AnalyticsSettings):PublicAnalytics{
 return {
  ...(clarity.enabled?{clarity:clarity.projectId}:{}),
  ...(google.enabled?{google:google.measurementId}:{}),
  ...(matomo.enabled?{matomo:{url:matomo.url,siteId:matomo.siteId}}:{}),
 };
}
export function contentPolicy(config?:AnalyticsSettings){
 const scripts=["'self'"],connections=["'self'"];
 if(config?.clarity.enabled){
  scripts.push('https://*.clarity.ms');
  connections.push('https://*.clarity.ms','https://c.bing.com');
 }
 if(config?.google.enabled){
  scripts.push('https://www.googletagmanager.com');
  connections.push('https://*.google-analytics.com','https://*.analytics.google.com','https://*.googletagmanager.com');
 }
 return `default-src 'self'; script-src ${scripts.join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src ${connections.join(' ')}; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`;
}
