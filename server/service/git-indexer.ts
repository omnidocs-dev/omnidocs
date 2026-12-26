import {createHash} from 'node:crypto';
import {parser} from '@lezer/go';
import type {SyntaxNode} from '@lezer/common';
import ts from 'typescript';
import {parse as parseVue} from '@vue/compiler-sfc';
import {eligible,visiblePath,type Rules,type FileIndex,type Snapshot,type IndexedSymbol} from '../../shared/code-index.ts';
import {GitError,type gitClient} from './git-client.ts';

function hash(value:string){return createHash('sha256').update(value).digest('hex');}
function children(n:SyntaxNode){
 const out:SyntaxNode[]=[];
 for(let c=n.firstChild;c;c=c.nextSibling)out.push(c);
 return out;
}
type Add=(kind:string,name:string,owner:string|undefined,signature:string,start:number,end:number,refs:Set<string>,priv:boolean)=>void;
function endpoint(method:string,path:string,start:number,end:number,add:Add){
 const heading=(method==='HandleFunc'||method==='Handle'?path:method.toUpperCase()+' '+path).trim();
 if(/^(GET|HEAD|PUT|POST|DELETE|PATCH|OPTIONS) \/[A-Za-z0-9._~:/{}*-]*$/.test(heading))add('endpoint',heading,undefined,heading,start,end,new Set(),false);
}
function golang(text:string,add:Add){
 const tree=parser.parse(text);
 const read=(n:SyntaxNode)=>text.slice(n.from,n.to);
 function refs(node:SyntaxNode){
  const found=new Set<string>();
  const cursor=node.cursor();
  do{
   const n=cursor.node,p=n.parent;
   if(n.name==='TypeName'&&p?.name!=='QualifiedType'||n.name==='VariableName'&&p?.name==='CallExpr'&&p.firstChild?.from===n.from)found.add(read(n));
  }while(cursor.next()&&cursor.from<node.to);
  return found;
 }
 tree.iterate({enter(n){
  if(n.type.isError)throw Error('syntax');
  if(n.name==='CallExpr'){
   const sel=n.node.getChild('SelectorExpr')?.getChild('FieldName'),arg=n.node.getChild('Arguments')?.firstChild?.nextSibling;
   if(sel&&arg?.name==='String')endpoint(read(sel),read(arg).slice(1,-1),n.from,n.to,add);
  }
 }});
 for(const node of children(tree.topNode)){
  if(node.name==='FunctionDecl'||node.name==='MethodDecl'){
   const rec=node.name==='MethodDecl'?node.getChild('Parameters')!.getChild('Parameter')!.lastChild:undefined;
   const owner=rec?read(rec).replace(/^\*\s*/,'').split('[')[0].trim():undefined;
   const field=node.getChild(owner?'FieldName':'DefName')!,name=read(field);
   if(name==='_'||!owner&&name==='init')continue;
   const signature=text.slice(field.from,node.getChild('Block')?.from??node.to);
   add(owner?'method':'function',name,owner,signature,node.from,node.to,refs(node),!/^\p{Lu}/u.test(name));continue;
  }
  for(const spec of children(node.getChild('SpecList')??node)){
   if(!['ConstSpec','TypeSpec'].includes(spec.name))continue;
   for(const id of spec.getChildren('DefName')){
    const name=read(id);
    if(name==='_')continue;
    const iface=spec.getChild('InterfaceType');
    const kind=iface?'interface':spec.getChild('StructType')?'struct':spec.name==='ConstSpec'?'constant':'type';
    add(kind,name,undefined,kind+' '+name,spec.from,spec.to,refs(spec),!/^\p{Lu}/u.test(name));
    for(const method of iface?.getChild('InterfaceBody')?.getChildren('MethodElem')??[]){
     const field=read(method.getChild('FieldName')!);
     add('method',field,name,read(method),method.from,method.to,refs(method),!/^\p{Lu}/u.test(field));
    }
   }
  }
 }
}
function script(path:string,text:string,offset:number,add:Add,lang?:string){
 const kind=lang==='ts'||/\.[cm]?ts$/.test(path)?ts.ScriptKind.TS:ts.ScriptKind.TSX;
 const file=ts.createSourceFile(path,text,ts.ScriptTarget.Latest,true,kind);
 if((file as ts.SourceFile&{parseDiagnostics?:unknown[]}).parseDiagnostics?.length)throw Error('syntax');
 function routes(n:ts.Node){
  if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&n.arguments[0]&&ts.isStringLiteral(n.arguments[0])&&/^(app|router|server|fastify)$/i.test(n.expression.expression.getText(file)))
   endpoint(n.expression.name.text,n.arguments[0].text,n.getStart(file)+offset,n.end+offset,add);
  ts.forEachChild(n,routes);
 }
 routes(file);
 const exported=new Set<string>();
 const imports=new Map<string,string>();
 for(const n of file.statements){
  if(ts.isExportDeclaration(n)&&n.exportClause&&ts.isNamedExports(n.exportClause))for(const e of n.exportClause.elements)exported.add((e.propertyName??e.name).text);
  if(ts.isImportDeclaration(n)&&n.importClause&&ts.isStringLiteral(n.moduleSpecifier)){
   const names=n.importClause.namedBindings;
   if(names&&ts.isNamedImports(names))for(const e of names.elements)imports.set(e.name.text,n.moduleSpecifier.text+'#'+(e.propertyName??e.name).text);
   if(n.importClause.name)imports.set(n.importClause.name.text,n.moduleSpecifier.text+'#default');
  }
 }
 function emit(n:ts.Node,kind:string,name:string,owner?:string,parent=n){
  const refs=new Set<string>();
  function visit(v:ts.Node){
   if(ts.isIdentifier(v)&&v.text!==name)refs.add(imports.get(v.text)??v.text);
   ts.forEachChild(v,visit);
  }
  visit(n);
  const flags=ts.canHaveModifiers(parent)?ts.getCombinedModifierFlags(parent as ts.Declaration):0;
  const priv=owner?!!(flags&ts.ModifierFlags.Private)||name.startsWith('#'):!(flags&ts.ModifierFlags.Export)&&!exported.has(name);
  const fn=ts.isVariableDeclaration(n)?n.initializer:n;
  const signature=fn&&ts.isFunctionLike(fn)?name+'('+fn.parameters.map(p=>p.name.getText(file)+(p.questionToken?'?':'')+(p.type?': '+p.type.getText(file):'')).join(', ')+')'+(fn.type?': '+fn.type.getText(file):''):kind+' '+name;
  add(kind,name,owner,signature,n.getStart(file)+offset,n.end+offset,refs,priv);
 }
 for(const n of file.statements){
  if(ts.isFunctionDeclaration(n))emit(n,'function',n.name?.text??'default');
  if(ts.isClassDeclaration(n)||ts.isInterfaceDeclaration(n)){
   const name=n.name?.text??'default';
   emit(n,ts.isClassDeclaration(n)?'class':'interface',name);
   for(const m of n.members)if(ts.isMethodDeclaration(m)||ts.isMethodSignature(m)||ts.isPropertyDeclaration(m)&&m.initializer&&ts.isArrowFunction(m.initializer))emit(m,'method',m.name.getText(file),name);
  }
  if(ts.isEnumDeclaration(n)||ts.isTypeAliasDeclaration(n))emit(n,ts.isEnumDeclaration(n)?'enum':'type',n.name.text);
  if(ts.isVariableStatement(n))for(const d of n.declarationList.declarations){
   if(!ts.isIdentifier(d.name))continue;
   if(d.initializer&&(ts.isArrowFunction(d.initializer)||ts.isFunctionExpression(d.initializer)))emit(d,'function',d.name.text,undefined,n);
   else if(n.declarationList.flags&ts.NodeFlags.Const)emit(d,'constant',d.name.text,undefined,n);
  }
 }
}
export function analyze(path:string,text:string,rules:Rules):IndexedSymbol[]{
 if(!rules.generated&&/Code generated .*DO NOT EDIT|@generated/i.test(text.slice(0,512)))return [];
 const lines=[0];
 for(let i=0;i<text.length;i++)if(text[i]==='\n')lines.push(i+1);
 function line(pos:number){let a=0,b=lines.length;while(a<b){const m=(a+b)>>1;if(lines[m]<=pos)a=m+1;else b=m;}return a;}
 const symbols=new Map<string,IndexedSymbol>();
 const add:Add=(kind,name,owner,signature,start,end,refs,priv)=>{
  if(priv&&!rules.private||kind==='constant'&&!rules.constants)return;
  const key=JSON.stringify([path,owner??'',kind,name]);
  if(key.length>2000||symbols.size>=1500)throw Error('limit');
  const cleaned=signature.replace(/(["'\x60])(?:\\.|(?!\1)[^\\])*\1/g,'…').replace(/\s+/g,' ').slice(0,500).trim();
  const prior=symbols.get(key);
  symbols.set(key,{key,name,owner,kind,path,signature:cleaned,line:line(start),end:line(end),private:priv,hash:hash((prior?.hash??'')+text.slice(start,end)),refs:[...refs].filter(v=>v!==owner&&v!==name).slice(0,100)});
 };
 if(path.endsWith('.go'))golang(text,add);
 else if(path.endsWith('.vue')){
  const {descriptor,errors}=parseVue(text,{filename:path,sourceMap:false});
  if(errors.length)throw Error('syntax');
  const name=path.split('/').pop()!.slice(0,-4);
  add('component',name,undefined,'Vue '+name,0,text.length,new Set(),false);
  for(const block of [descriptor.script,descriptor.scriptSetup])if(block)script(path,block.content,block.loc.start.offset,add,block.lang);
 }else script(path,text,0,add);
 return [...symbols.values()];
}
export async function scanProject(client:ReturnType<typeof gitClient>,id:number,ref:string,rules:Rules,last?:Snapshot):Promise<Snapshot>{
 const sha=await client.head(id,ref);
 // Retain names for browsing without fetching unparsed blobs or following links.
 const entries=await client.tree(id,sha,rules.root);
 const pathsOnly:string[]=[];
 const tree=entries.filter(f=>{
  if(!f.link&&eligible(f.path,rules))return true;
  if(visiblePath(f.path,rules))pathsOnly.push(f.path);
  return false;
 });
 if(tree.length>4000)throw new GitError('Over 4,000 files. Narrow the root directory.');
 const files:Record<string,FileIndex>=Object.create(null);
 let size=0,count=0,index=0;
 async function worker(){
  while(index<tree.length){
   const f=tree[index++];
   if(last?.files[f.path]?.sha===f.id&&!last.files[f.path].warning)files[f.path]=last.files[f.path];
   else{
    const text=await client.blob(id,f.id);
    size+=text.length;
    if(size>60000000)throw new GitError('Source budget exceeded. Narrow the root directory.');
    try{
     if(text.length>500000)throw Error();
     files[f.path]={sha:f.id,symbols:analyze(f.path,text,rules)};
    }catch{files[f.path]={sha:f.id,symbols:[],warning:'Unsupported syntax or file too large'};}
   }
   count+=files[f.path].symbols.length;
   if(count>20000)throw new GitError('Over 20,000 symbols. Narrow the root directory.');
  }
 }
 const done=await Promise.allSettled(Array.from({length:4},worker));
 for(const item of done)if(item.status==='rejected')throw item.reason;
 if(tree.length&&Object.values(files).every(f=>f.warning))throw new GitError('No file parsed successfully. Previous analysis retained.');
 const snapshot={sha,files,pathsOnly,at:Date.now()};
 if(JSON.stringify(snapshot).length>12000000)throw new GitError('Index too large. Narrow the root directory.');
 return snapshot;
}
