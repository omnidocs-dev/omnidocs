import type {Entity,Model} from './model.ts';
import {resolveCodeLinks} from './code-links.ts';
import {delta,eligible,within,type RepoReport,type IndexedSymbol} from './code-index.ts';
import type {KnowledgeItem,Edge} from './knowledge.ts';
import {modelUrl} from './pages.ts';

export const qualified=(s:IndexedSymbol)=>s.owner?s.owner+'.'+s.name:s.name;
export const directory=(path:string)=>path.split('/').slice(0,-1).join('/');
const normalize=(url:string)=>url.replace(/\/+$/,'').replace(/\.git$/i,'');
const endpoint=(name:string)=>name.replace(/:[\w-]+|\{[^}]+\}/g,'{}').replace(/\/$/,'');
export type Trace=Map<string,KnowledgeItem[]>;
export function traces(items:KnowledgeItem[],edges:Edge[]){
 const index=new Map(items.map(item=>[item.url,item]));
 const result:Trace=new Map();
 function add(to:string,item:KnowledgeItem){
  const list=result.get(to)??[];
  if(!list.includes(item))list.push(item);result.set(to,list);
 }
 for(const item of items)if(item.kind==='operation')add(endpoint(item.name),item);
 for(const e of edges){
  const item=index.get(e.from);
  if(item&&['operation','page','sequence','table'].includes(item.kind))add(e.to,item);
 }
 return result;
}
function hasDocumentation(e:Entity){
 const generated=e.implementation?.packageName+' · '+e.properties['omnidocs.type']+' ';
 return !!e.body?.trim()||!!e.description.trim()&&!e.description.startsWith(generated)&&!e.description.startsWith('Indexed from ');
}
export function coverage(model:Model,repo:RepoReport,space:string,trace?:Trace){
 const byId=new Map(model.entities.map(e=>[e.id,e]));
 const scopes=repo.rules.scopes.filter(s=>byId.has(s.entity));
 const directoryScopes=scopes.filter(s=>byId.get(s.entity)?.kind==='component');
 const ignored=new Set(repo.rules.ignored.map(i=>i.key));
 const mappings=new Map<string,Entity[]>(),claimed=new Set<string>();
 const candidates:{entity:Entity;key:string}[]=[];
 for(const entity of model.entities){
  if(entity.kind!=='code')continue;
  for(const {link,repository,ref} of resolveCodeLinks(model.project,entity)){
   if(normalize(repository.url)!==normalize(repo.project.url)||link.kind!=='file'||![repo.ref,repo.sha].includes(ref))continue;
   const key=link.path+'\n'+(link.symbol||entity.name);
   mappings.set(key,[...mappings.get(key)??[],entity]);
   candidates.push({entity,key});
  }
 }
 const rows=delta(repo.current,repo.baseline).map(({symbol:s,before,state})=>{
  const match=s.path+'\n'+qualified(s);
  const owners=s.owner?mappings.get(s.path+'\n'+s.owner)?.filter(e=>e.implementation?.methods?.some(m=>m.split(/[<(]/)[0].trim()===s.name)):[];
  const entities=[...new Set([...(mappings.get(match)??[]),...owners??[]])];
  if(state!=='removed'){
   claimed.add(match);
   if(owners?.length)claimed.add(s.path+'\n'+s.owner);
  }
  const links=trace?[...new Set([...entities.flatMap(e=>trace.get(modelUrl(space,'entity',e.id))??[]),...s.kind==='endpoint'?trace.get(endpoint(s.name))??[]:[]])]:[];
  const documented=entities.some(hasDocumentation)||links.some(i=>i.kind==='page'||i.kind==='operation');
  const status=repo.current?.files[s.path]?.warning?'unknown':state;
  return {symbol:s,before,state:status,entities,links,documented,ignored:ignored.has(s.key),repo,
   eligible:status!=='removed'&&status!=='unknown'&&!ignored.has(s.key),
   packageMapped:directoryScopes.some(scope=>within(s.path,scope.path)),targets:[] as {key:string;linked:boolean}[]};
 });
 const broken=candidates.filter(c=>{
  const path=c.key.split('\n')[0];
  return repo.current&&eligible(path,repo.rules)&&!claimed.has(c.key)&&!repo.current.files[path]?.warning;
 });
 const names=new Map<string,typeof rows>();
 function put(k:string,row:typeof rows[number]){
  const list=names.get(k)??[];list.push(row);names.set(k,list);
 }
 for(const r of rows)if(r.eligible&&!r.symbol.owner){
  const {path,name}=r.symbol;
  put((path.endsWith('.go')?directory(path):path.replace(/\.[^.]+$/,''))+'#'+name,r);
 }
 const relations=new Set(model.relations.map(r=>r.source+'\n'+r.target));
 for(const r of rows)if(r.eligible){
  const s=r.symbol;
  for(const ref of s.refs){
   let key=(s.path.endsWith('.go')?directory(s.path):s.path.replace(/\.[^.]+$/,''))+'#'+ref;
   if(ref.startsWith('.')){
    const parts=directory(s.path).split('/').filter(Boolean);
    const [module,name]=ref.split('#');
    for(const segment of module.split('/')){
     if(segment==='..')parts.pop();else if(segment!=='.')parts.push(segment);
    }
    key=parts.join('/').replace(/\.[cm]?[jt]sx?$/,'')+'#'+name;
   }
   const matches=names.get(key);
   if(matches?.length!==1||matches[0]===r)continue;
   const other=matches[0];
   r.targets.push({key:other.symbol.key,linked:r.entities.some(e=>other.entities.some(o=>relations.has(e.id+'\n'+o.id)))});
  }
 }
 return {rows,broken,scopes,repo};
}
export type Coverage=ReturnType<typeof coverage>;
export type CodeRow=Coverage['rows'][number];
export function metrics(rows:CodeRow[]){
 const live=rows.filter(r=>r.eligible),symbols=live.filter(r=>r.symbol.kind!=='endpoint');
 const mapped=symbols.filter(r=>r.entities.length);
 const packages=new Map<string,boolean>();
 for(const r of symbols){
  const dir=r.repo.id+'/'+directory(r.symbol.path);
  packages.set(dir,!!packages.get(dir)||r.packageMapped);
 }
 const edges=symbols.flatMap(r=>r.targets);
 const endpoints=live.filter(r=>r.symbol.kind==='endpoint');
 return {
  'Mapped symbols':[mapped.length,symbols.length],
  'C3 directories':[[...packages.values()].filter(Boolean).length,packages.size],
  'With documentation':[symbols.filter(r=>r.documented).length,symbols.length],
  'Dependencies':[edges.filter(e=>e.linked).length,edges.length],
  'API operations':[endpoints.filter(r=>r.links.some(i=>i.kind==='operation')).length,endpoints.length],
  'Unchanged since review':[mapped.filter(r=>['baseline','unchanged'].includes(r.state)).length,mapped.length],
  'Linked artifacts':[mapped.filter(r=>r.links.length).length,mapped.length]
 };
}
export function percentage([n,d]:number[]){return d?Math.round(100*n/d)+'%':'—';}
export function scoped(c:Coverage,entity:string){
 const scopes=c.scopes.filter(s=>s.entity===entity);
 return c.rows.filter(r=>scopes.some(s=>within(r.symbol.path,s.path))||r.entities.some(e=>e.id===entity));
}
