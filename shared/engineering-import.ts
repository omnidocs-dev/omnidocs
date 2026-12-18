import type {Kind} from './engineering.ts';
type Fields=Record<string,string>;
function object(v:unknown):Record<string,unknown>{
 return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
}
const string=(v:unknown)=>typeof v==='string'?v:'';
export function importFields(kind:Kind,raw:unknown,fields:Fields):Fields{
 const data=object(raw);
 if(kind==='event'){
  const channels=object(data.channels),names=Object.keys(channels);
  if(!data.asyncapi||!names.length)throw Error('Choose an AsyncAPI document with channels.');
  const key=fields.Channel||(names.length===1?names[0]:'');
  if(!Object.hasOwn(channels,key))throw Error('Enter a channel key first. Available keys include '+names.slice(0,5).join(', '));
  const channel=object(channels[key]);
  const servers=object(data.servers);
  const refs=channel.servers??Object.keys(servers);
  if(!Array.isArray(refs))throw Error('Invalid channel server list.');
  const protocols=new Set(refs.map(ref=>{
   const pointer=string(object(ref).$ref);
   if(typeof ref!=='string'&&!pointer.startsWith('#/servers/'))throw Error('Unresolved server reference.');
   const name=typeof ref==='string'?ref:pointer.slice(10).replace(/~1/g,'/').replace(/~0/g,'~');
   const protocol=string(object(servers[name]).protocol);
   if(!protocol)throw Error('Missing channel server or protocol.');
   return protocol;
  }));
  if(protocols.size>1)throw Error('Multiple broker protocols. Select one server in the source document.');
  const channelRef='#/channels/'+key.replace(/~/g,'~0').replace(/\//g,'~1');
  const ops=Object.values(object(data.operations)).map(object).filter(o=>object(o.channel).$ref===channelRef);
  const publisher=string(object(channel.publish).operationId)||ops.filter(o=>o.action==='send').map(o=>string(o.operationId??o.title)).filter(Boolean).join(', ');
  const subscribers=string(object(channel.subscribe).operationId)||ops.filter(o=>o.action==='receive').map(o=>string(o.operationId??o.title)).filter(Boolean).join(', ');
  return {...fields,Producer:fields.Producer||publisher,Consumers:fields.Consumers||subscribers,Channel:key,Version:string(object(data.info).version),Broker:[...protocols][0]??'',
   Schema:JSON.stringify({channel,messages:object(data.components).messages,schemas:object(data.components).schemas},null,2)};
 }
 if(kind==='repo'){
  const list=Array.isArray(raw)?raw:data.files??data.diffs??data.changes;
  if(!Array.isArray(list))throw Error('Choose a GitHub commit or GitLab diff response.');
  const changes=list.map(item=>{
   const f=object(item),path=string(f.filename??f.new_path),old=string(f.previous_filename??f.old_path);
   if(fields['File path']&&![path,old].includes(fields['File path']))return '';
   const diff=string(f.patch??f.diff).split('\n'),symbol=fields.Symbol;
   const removed=symbol&&diff.some(l=>l.startsWith('-')&&l.includes(symbol))&&!diff.some(l=>l.startsWith('+')&&l.includes(symbol));
   return [string(f.status)||(f.deleted_file?'deleted':f.renamed_file?'renamed':'modified'),old&&old!==path?old+' →':'',path,removed?'· Check removed symbol '+symbol:''].filter(Boolean).join(' ');
  }).filter(Boolean);
  const github=Array.isArray(data.files);
  const revision=string(object(data.diff_refs).head_sha??object(data.head).sha??data.sha??object(data.commit).id??(string(data.web_url).includes('/merge_requests/')?undefined:data.id));
  const request=string(data.web_url??data.html_url);
  return {...fields,Provider:github?'GitHub':'GitLab','Merge request URL':/\/(merge_requests|pull)\/\d+/.test(request)?request:'',Revision:revision||(fields.Target?fields.Revision||'':''),Changes:changes.join('\n')||'No matching file changes'};
 }
 if(kind==='requirement'){
  const status=string(data.conclusion)||string(data.status)||string(object(data.workflow_run).conclusion);
  if(!status)throw Error('Missing CI test result.');
  return {...fields,'Test result':status};
 }
 if(kind==='environment'){
  const status=object(data.status);
  if(data.kind==='Deployment'){
   const containers=object(object(object(data.spec).template).spec).containers;
   if(!Array.isArray(containers))throw Error('Missing containers');
   return {...fields,Provider:'Kubernetes',Deployment:containers.map(c=>string(object(c).image)).join(', '),Health:String(status.readyReplicas??0)+' / '+String(object(data.spec).replicas??1)+' ready'};
  }
  if(data.kind==='Application')return {...fields,Provider:'Argo CD',Deployment:string(object(status.sync).revision),Health:string(object(status.health).status)};
  if(data.sha&&typeof data.status==='string')return {...fields,Provider:'GitLab CI',Deployment:string(data.sha),Health:data.status};
  if(data.status==='success'&&Array.isArray(object(data.data).result)){
   const samples=object(data.data).result as unknown[];
   const sample=object(samples[0]).value;
   return {...fields,Provider:'Prometheus',Health:samples.length+' series'+(Array.isArray(sample)?' · first value '+String(sample[1]):'')};
  }
  if(data.dashboard)return {...fields,Provider:'Grafana',Deployment:string(object(data.dashboard).title),Health:'Dashboard version '+String(object(data.dashboard).version)};
  if(Array.isArray(raw)&&raw.every(i=>typeof object(i).shortId==='string'))return {...fields,Provider:'Sentry',Health:raw.length+' issues in response · '+raw.slice(0,10).map(i=>string(object(i).shortId)).join(', ')};
  throw Error('Choose a Deployment, Argo CD Application or pipeline response.');
 }
 throw Error('Unsupported file');
}
