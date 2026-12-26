import {parse} from 'yaml';

type Obj=Record<string,unknown>;
const obj=(v:unknown):Obj=>v&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
export function schemaChanges(previous:string,current:string){
 const risks=new Set<string>();
 function walk(a:unknown,b:unknown,path:string,depth:number){
  if(depth>40){risks.add('Check deeply nested schemas manually');return;}
  const old=obj(a),next=obj(b);
  if(JSON.stringify(a)===JSON.stringify(b))return;
  if(b===false||a===true&&b!==true)risks.add(path+' · boolean schema restricted');
  if((old.type||next.type)&&JSON.stringify(old.type)!==JSON.stringify(next.type))risks.add(path+' · type changed');
  for(const key of ['minLength','minimum','exclusiveMinimum','minItems','minProperties','minContains','maxLength','maximum','exclusiveMaximum','maxItems','maxProperties','maxContains']){
   const prior=old[key],value=next[key];
   if(typeof value==='number'&&(typeof prior!=='number'||(key.toLowerCase().includes('min')?value>prior:value<prior)))risks.add(path+' · '+key+' tightened to '+value);
   if(value===true&&prior!==true)risks.add(path+' · '+key+' enabled');
  }
  for(const key of ['pattern','format','const','multipleOf','contains','not','if','then','else','dependentRequired','dependentSchemas','patternProperties','propertyNames','unevaluatedProperties','prefixItems','oneOf','allOf','anyOf']){
   if(Object.hasOwn(next,key)&&JSON.stringify(old[key])!==JSON.stringify(next[key]))risks.add(path+' · check '+key+' constraint');
  }
  if(next.uniqueItems===true&&old.uniqueItems!==true)risks.add(path+' · array elements must be unique');
  if(old.nullable===true&&next.nullable!==true)risks.add(path+' · null no longer allowed');
  if(next.items!==undefined&&old.items===undefined)risks.add(path+' · array items constrained');
  if(old.$ref!==next.$ref)risks.add(path+' · reference changed');
  if(Array.isArray(next.required))for(const field of next.required){
   if(!Array.isArray(old.required)||!old.required.includes(field))risks.add(path+'.'+field+' · now required');
  }
  if(Array.isArray(next.enum)){
   const values=next.enum;
   if(!Array.isArray(old.enum)||old.enum.some(v=>!values.includes(v)))risks.add(path+' · enum restricted');
  }
  if(next.additionalProperties===false&&old.additionalProperties!==false)risks.add(path+' · additional properties forbidden');
  // A formerly unconstrained property could have held any value, even
  // if it was optional. Apply the previous catch-all schema to new keys.
  const priorProps=obj(old.properties),nextProps=obj(next.properties);
  for(const [key,rule] of Object.entries(nextProps)){
   if(Object.hasOwn(priorProps,key)||old.additionalProperties===false)continue;
   if(rule===false||Object.keys(obj(rule)).length)
    walk(old.additionalProperties??true,rule,path+'.properties.'+key,depth+1);
  }
  for(const key of ['additionalProperties','additionalItems','unevaluatedItems']){
   const rule=next[key];
   if((old[key]===undefined||old[key]===true)&&(rule===false||Object.keys(obj(rule)).length))
    risks.add(path+' · check '+key+' restriction');
  }
  for(const key of Object.keys(old)){
   const target=path+'.'+key;
   if(!Object.hasOwn(next,key)){
    if(/\.(properties|schemas|messages)$/.test(path)||['payload','items','properties','schemas','messages','publish','subscribe'].includes(key))risks.add(target+' · removed');
   }else if(typeof old[key]==='boolean'&&/\.(properties|schemas)$/.test(path)){
    walk(old[key],next[key],target,depth+1);
   }else if(old[key]&&typeof old[key]==='object'){
    if(Array.isArray(old[key])){
     if(['oneOf','anyOf','allOf'].includes(key)&&JSON.stringify(old[key])!==JSON.stringify(next[key]))risks.add(target+' · schema alternatives changed');
    }else walk(old[key],next[key],target,depth+1);
   }
  }
 }
 try{
  const a=parse(previous,{maxAliasCount:0}),b=parse(current,{maxAliasCount:0});
  if(!Object.keys(obj(a)).length||!Object.keys(obj(b)).length)throw Error();
  walk(a,b,'$',0);
 }catch{risks.add('Cannot compare these schemas automatically');}
 return [...risks];
}
