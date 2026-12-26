import {fail} from './security.ts';

// Independent operational switches. Never delete or rewrite disabled data.
export function disabledModules(){
 return new Set((process.env.OMNIDOCS_ENGINEERING_DISABLED??'').split(',').map(s=>s.trim()).filter(Boolean));
}
export function disabled(kind:string){
 const off=disabledModules();
 return off.has('*')||off.has(kind);
}
export function requireModule(kind:string){
 if(disabled(kind))fail(503,'This module is temporarily disabled.');
}
