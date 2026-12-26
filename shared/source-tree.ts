import {qualified,type CodeRow,type Coverage} from './code-coverage.ts';
import {within,snapshotPaths} from './code-index.ts';

export type TreeNode={
 id:string;label:string;path:string;kind:'repo'|'folder'|'file'|'symbol';
 children:TreeNode[];files:number;symbols:number;mapped:number;eligible:number;
 row?:CodeRow;warning?:string;preview?:{id:string;sha:string;path:string};pathOnly?:boolean;
};
const compare=new Intl.Collator('en',{numeric:true});
export function sourceTree(reports:Coverage[],rows:CodeRow[],scope:string,query:string,all:boolean){
 const roots:TreeNode[]=[],nodes=new Map<string,TreeNode>();
 function node(parent:TreeNode|null,id:string,label:string,path:string,kind:TreeNode['kind']){
  let item=nodes.get(id);
  if(!item){
   item={id,label,path,kind,children:[],files:0,symbols:0,mapped:0,eligible:0};
   nodes.set(id,item);
   (parent?.children??roots).push(item);
  }
  return item;
 }
 function file(repo:CodeRow['repo'],path:string){
  const key=repo.id+'|'+path;
  const existing=nodes.get(key);
  if(existing)return existing;
  let parent=node(null,repo.id,repo.project.path+' · '+repo.ref,repo.project.url,'repo');
  const parts=path.split('/');
  let prefix='';
  parent.files++;
  for(let i=0;i<parts.length-1;i++){
   prefix+=parts[i]+'/';
   parent=node(parent,repo.id+'|'+prefix,parts[i],prefix,'folder');
   parent.files++;
  }
  const f=node(parent,key,parts.at(-1)!,path,'file');
  f.files=1;
  const current=repo.current;
  if(current){
   f.pathOnly=!Object.hasOwn(current.files,path);
   f.warning=current.files[path]?.warning;
   const sha=f.pathOnly&&!current.pathsOnly?.includes(path)?repo.baseline?.sha:current.sha;
   if(sha)f.preview={id:repo.id,sha,path};
  }
  return f;
 }
 if(all)for(const {repo,scopes} of reports){
  const dirs=scopes.filter(s=>s.entity===scope);
  if(!repo.current)continue;
  for(const path of snapshotPaths(repo.current)){
   if(scope&&!dirs.some(d=>within(path,d.path)))continue;
   if(query&&!(repo.project.path+' '+path).toLowerCase().includes(query.toLowerCase()))continue;
   file(repo,path);
  }
 }
 for(const row of rows){
  const f=file(row.repo,row.symbol.path);
  const leaf=node(f,'symbol:'+row.repo.id+'|'+row.symbol.key,qualified(row.symbol),row.symbol.path,'symbol');
  leaf.row=row;leaf.symbols=1;
  if(row.eligible&&row.symbol.kind!=='endpoint'){leaf.eligible=1;leaf.mapped=Number(!!row.entities.length);}
 }
 function aggregate(n:TreeNode){
  if(n.kind==='symbol')return;
  n.children.sort((a,b)=>a.kind===b.kind?(a.row&&b.row?a.row.symbol.line-b.row.symbol.line:compare.compare(a.label,b.label)):a.kind==='folder'?-1:1);
  for(const c of n.children){aggregate(c);n.symbols+=c.symbols;n.mapped+=c.mapped;n.eligible+=c.eligible;}
 }
 roots.forEach(aggregate);
 return roots.sort((a,b)=>compare.compare(a.label,b.label));
}
export function visibleTree(roots:TreeNode[],open:(n:TreeNode)=>boolean){
 const list:{item:TreeNode;depth:number;parent:number}[]=[];
 function visit(item:TreeNode,depth:number,parent:number){
  const index=list.push({item,depth,parent})-1;
  if(open(item))for(const child of item.children)visit(child,depth+1,index);
 }
 roots.forEach(r=>visit(r,0,-1));
 return list;
}
