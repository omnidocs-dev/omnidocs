// Test-process only. Persist route templates and verdict categories, never request values.
import {appendFileSync} from 'node:fs';
import {OmniShield} from '../server/service/omni-shield.ts';
const watch=OmniShield.prototype.watch;
OmniShield.prototype.watch=function(req,res){
 watch.call(this,req,res);
 res.once('finish',()=>{
  const {shieldKey:key,contractInput:input,contractOutput:output}=res.locals;
  if(!key||req.method==='HEAD')return;
  const status=res.statusCode;
  const ok=status>=200&&status<400;
  const label=ok?'success':status>=400&&status<500?'error':'other';
  appendFileSync(process.env.SHIELD_CAPTURE,JSON.stringify({key,label,status,input:ok?input:undefined,output})+'\n');
 })
};
