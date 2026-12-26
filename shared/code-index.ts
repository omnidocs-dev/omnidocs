import {z} from 'zod';
const path=z.string().trim().max(512).refine(p=>!p||!/[\\\x00-\x1f]/.test(p)&&p.split('/').every(v=>v&&v!=='.'&&v!=='..'),'Use a relative directory without a trailing slash');
export const rulesSchema=z.object({
 root:path.default(''),interval:z.number().int().min(0).max(10080).default(0),
 excludes:z.array(path.min(1)).max(100).default(['vendor','node_modules','dist','generated','mocks','.git','.nuxt']),
 tests:z.boolean().default(false),generated:z.boolean().default(false),private:z.boolean().default(true),constants:z.boolean().default(false),
 area:z.enum(['backend','frontend','shared']).default('shared'),
 scopes:z.array(z.object({entity:z.string().min(1).max(160),path})).max(500).default([]),
 ignored:z.array(z.object({key:z.string().min(1).max(2000),reason:z.string().trim().min(1).max(500),by:z.string().optional()})).max(500).default([])
});
export type Rules=z.infer<typeof rulesSchema>;
export type IndexedSymbol={key:string;path:string;name:string;kind:string;owner?:string;signature:string;line:number;end:number;hash:string;refs:string[];private:boolean};
export type FileIndex={sha:string;symbols:IndexedSymbol[];warning?:string};
export type Snapshot={pathsOnly?:string[];sha:string;at:number;files:Record<string,FileIndex>};
export type ProjectChoice={provider?:'github'|'gitlab';id:number;path:string;url:string;branch:string};
export type RepoSummary={id:string;project:ProjectChoice;ref:string;rules:Rules;status:string;last:number;sha?:string;error?:string;changes:number;hook:boolean};
export type RepoReport=RepoSummary&{current?:Snapshot;baseline?:Snapshot;history:{at:number;sha?:string;error?:string;changes:number}[]};
export function within(file:string,dir:string){return !dir||file===dir||file.startsWith(dir+'/');}
export function visiblePath(file:string,r:Rules){
 return within(file,r.root)&&!r.excludes.some(x=>x.includes('/')?within(file,x):file.split('/').includes(x));
}
export function snapshotPaths(snapshot:Snapshot){
 return [...Object.keys(snapshot.files),...snapshot.pathsOnly??[]];
}
export function eligible(file:string,r:Rules){
 if(!visiblePath(file,r)||!/\.(go|[cm]?[jt]sx?|vue)$/.test(file))return false;
 if(!r.tests&&/(?:^|\/)(?:__tests__|tests?)\/|(?:_test|\.(test|spec))\.[^.]+$/.test(file))return false;
 if(!r.generated&&/(\.gen|\.generated|\.pb|\.d)\.[^.]+$/.test(file))return false;
 return true;
}
export function flatten(s?:Snapshot){return Object.values(s?.files??{}).flatMap(f=>f.symbols);}
export function delta(current?:Snapshot,base?:Snapshot){
 const old=new Map(flatten(base).map(s=>[s.key,s]));
 const rows=flatten(current).map(symbol=>{
  const before=old.get(symbol.key);old.delete(symbol.key);
  return {symbol,before,state:!base?'baseline':!before?'added':before.hash!==symbol.hash?'changed':'unchanged'};
 });
 return rows.concat([...old.values()].map(symbol=>({symbol,before:symbol,state:'removed'})));
}
