import {parser} from '@lezer/go';
import type {SyntaxNode} from '@lezer/common';
import type {ElementType} from './element-types.ts';
import type {EditCommand} from './edit-contract.ts';
import type {Entity} from './model.ts';

export type GoFile={name:string;text:string};
type SymbolInfo={name:string;kind:ElementType;fields:string[];methods:string[];refs:Set<string>;parts:{file:string;start:number;end:number;text:string}[]};
function children(n:SyntaxNode){
 const result:SyntaxNode[]=[];
 for(let c=n.firstChild;c;c=c.nextSibling)result.push(c);
 return result;
}
// Only package-local syntactic references. This never builds the package or resolves imports.
export function parseGo(files:GoFile[]){
 if(!files.length||files.length>32||files.reduce((sum,f)=>sum+f.text.length,0)>250000)throw Error('Choose up to 32 Go files and 250,000 characters from one package.');
 const symbols=new Map<string,SymbolInfo>();
 let pkg='';
 const methods:(()=>void)[]=[];
 for(const {name:file,text} of files){
  const tree=parser.parse(text);
  const line=(at:number)=>text.slice(0,at).split('\n').length;
  const read=(n:SyntaxNode)=>text.slice(n.from,n.to);
  tree.iterate({enter(n){if(n.type.isError)throw Error(file+' · Check Go syntax on line '+line(n.from));}});
  const root=tree.topNode;
  const clause=root.getChild('PackageClause')?.getChild('DefName');
  if(!clause)throw Error(file+' · Include the package declaration.');
  if(pkg&&pkg!==read(clause))throw Error('Import one Go package at a time.');
  pkg=read(clause);
  function collect(s:SymbolInfo,n:SyntaxNode){
   const prefix=n.name.endsWith('Spec')?n.name.slice(0,-4).toLowerCase()+' ':'';
   s.parts.push({file,start:line(n.from),end:line(n.to),text:prefix+read(n)});
   const cursor=n.cursor();
   do{
    const child=cursor.node;
    if(child.name==='TypeName'&&child.parent?.name!=='QualifiedType'||child.name==='VariableName'&&child.parent?.name==='CallExpr'&&child.parent.firstChild?.from===child.from)
     s.refs.add(read(child));
   }while(cursor.next()&&cursor.from<n.to);
   s.refs.delete(s.name);
  }
  function declare(n:SyntaxNode,name:string,kind:ElementType){
   if(symbols.has(name))throw Error('Duplicate declaration: '+name);
   if(symbols.size>=100)throw Error('Import fewer declarations in one batch.');
   const s:SymbolInfo={name,kind,fields:[],methods:[],refs:new Set(),parts:[]};
   collect(s,n);symbols.set(name,s);return s;
  }
  for(const node of children(root)){
   const body=node.getChild('Block');
   const signature=(start:number)=>text.slice(start,body?.from??node.to).trim();
   if(node.name==='MethodDecl'){
    const receiver=node.getChild('Parameters')!.getChild('Parameter')!;
    const match=receiver.lastChild!;
    const owner=read(match).replace(/^\*\s*/,'').split('[')[0].trim();
    methods.push(()=>{
     const s=symbols.get(owner);
     if(!s)throw Error('Include the file defining receiver '+owner+'.');
     s.methods.push(signature(node.getChild('FieldName')!.from));collect(s,node);
    });
   }
   if(node.name==='FunctionDecl'){
    const id=node.getChild('DefName')!;
    if(!['init','_'].includes(read(id)))declare(node,read(id),'function').methods.push(signature(id.from));
   }
   const specs=children(node.getChild('SpecList')??node);
   for(const spec of specs){
    if(!['TypeSpec','ConstSpec','VarSpec'].includes(spec.name))continue;
    if(spec.name==='VarSpec'&&!spec.getChild('ChannelType')&&!spec.getChild('CallExpr')?.getChild('Arguments')?.getChild('ChannelType'))continue;
    for(const id of spec.getChildren('DefName')){
     if(read(id)==='_')continue;
     const struct=spec.getChild('StructType'),contract=spec.getChild('InterfaceType');
     const s=declare(spec,read(id),struct?'struct':contract?'interface':spec.name==='ConstSpec'?'constant':spec.name==='VarSpec'?'channel':'type');
     if(struct)s.fields=struct.getChild('StructBody')!.getChildren('FieldDecl').map(read);
     if(contract){
      for(const entry of children(contract.getChild('InterfaceBody')!)){
       if(entry.name==='MethodElem')s.methods.push(read(entry));
       else if(!['{','}',';', 'LineComment','BlockComment'].includes(entry.name))s.fields.push(read(entry));
      }
     }
     if(s.kind==='type')s.fields.push(read(spec));
    }
   }
  }
 }
 for(const attach of methods)attach();
 if(!symbols.size)throw Error('No supported Go declarations found.');
 return {pkg,symbols:[...symbols.values()]};
}

export function goCommands(parsed:ReturnType<typeof parseGo>,existing:Entity[],viewId:string,id:()=>string,
 options:{source:boolean;architecture:string;repository?:string;gitlabUrl?:string;prefix?:string;ref?:string;exclude?:Set<string>}){
 const {pkg,symbols}=parsed;
 const ids=new Map<string,string>();
 for(const e of existing)if(e.implementation?.packageName===pkg)ids.set(e.name,e.id);
 const fresh=symbols.filter(s=>!ids.has(s.name)&&!options.exclude?.has(s.name));
 const commands:EditCommand[]=[];
 for(const s of fresh){
  const key=id();ids.set(s.name,key);
  commands.push({op:'entity.create',viewId,id:key,kind:'code',elementType:s.kind,name:s.name,technology:'Go',
   description:pkg+' · '+s.kind+' '+s.name,
   implementation:{language:'Go',packageName:pkg,architecture:options.architecture,fields:s.fields,methods:s.methods,
    origin:s.parts[0].file+':'+s.parts[0].start,
    ...(options.source?{snippet:s.parts.map(p=>p.text).join('\n\n')}:{})},
   ...(options.repository?{mappings:s.parts.map(p=>({repository:options.repository!,gitlabUrl:options.gitlabUrl,kind:'file' as const,path:(options.prefix?options.prefix+'/':'')+p.file,
    symbol:s.name,ref:options.ref||undefined,lines:{start:p.start,end:p.end}}))}:{})});
 }
 for(const s of fresh)for(const ref of s.refs){
  const target=ids.get(ref);
  if(target)commands.push({op:'relation.create',viewId,id:id(),source:ids.get(s.name)!,target,label:'uses',protocol:''});
 }
 return commands;
}
