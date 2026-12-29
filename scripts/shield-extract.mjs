// Generate JSON-safe wire shapes without executing user code or reading live traffic.
import ts from 'typescript';
import {writeFileSync,readFileSync} from 'node:fs';
const cfg=ts.readConfigFile('tsconfig.json',ts.sys.readFile).config;
const options=ts.convertCompilerOptionsFromJson(cfg.compilerOptions,process.cwd()).options;
const program=ts.createProgram(['server/index.ts'],options);
const ck=program.getTypeChecker(),F=ts.TypeFlags;
function text(n){
 if(!n)return '';
 if(ts.isStringLiteralLike(n))return n.text;
 if(ts.isIdentifier(n))return text(ck.getSymbolAtLocation(n)?.valueDeclaration?.initializer);
 if(ts.isTemplateExpression(n))return n.head.text+n.templateSpans.map(s=>text(s.expression)+s.literal.text).join('');
 if(ts.isBinaryExpression(n))return text(n.left)+text(n.right);
 return '';
}
const variants=t=>t.isUnion()?t.types:[t];
const any=()=>({});
const defs={},cache=new Map();
function schema(t,depth=0){
 if(!t||depth>12)return any();
 if(t.flags&(F.Any|F.Unknown|F.Never|F.TypeParameter))return any();
 if(t.flags&F.StringLike)return t.isStringLiteral()?{type:'string',const:t.value}:{type:'string'};
 if(t.flags&F.NumberLike)return {type:'number'};
 if(t.flags&F.BooleanLike)return {type:'boolean'};
 if(t.flags&(F.Null|F.Void))return {type:'null'};
 if(t.isUnion())return union(t.types.filter(v=>!(v.flags&F.Undefined)).map(v=>schema(v,depth+1)));
 if(ck.isArrayType(t)||ck.isTupleType(t))return {type:'array',items:schema(ck.getIndexTypeOfType(t,ts.IndexKind.Number),depth+1)};
 if(!(t.flags&F.Object)&&!t.isIntersection())return any();
 if(cache.has(t))return {$ref:'#/components/schemas/'+cache.get(t)};
 const name='Wire'+cache.size;cache.set(t,name);
 const properties={},required=[];
 const index=ck.getIndexTypeOfType(t,ts.IndexKind.String);
 const props=t.getProperties();
 if(props.length>120)throw Error('Large unexpected object '+ck.typeToString(t));
 for(const p of props){
  const pt=ck.getTypeOfSymbol(p);
  if(p.name.startsWith('__@')||pt.getCallSignatures().length||pt.flags&F.Undefined)continue;
  if(!(p.flags&ts.SymbolFlags.Optional)&&!variants(pt).some(v=>v.flags&(F.Any|F.Unknown|F.Undefined|F.Void)))required.push(p.name);
  properties[p.name]=schema(pt,depth+1);
 }
 defs[name]={type:'object',properties,required,additionalProperties:index?schema(index,depth+1):false};
 return {$ref:'#/components/schemas/'+name};
}
function union(items){
 const distinct=[...new Map(items.map(item=>[JSON.stringify(item),item])).values()];
 if(!distinct.length||distinct.some(s=>!Object.keys(s).length))return any();
 return distinct.length===1?distinct[0]:{anyOf:distinct};
}
const value=s=>s?.$ref?defs[s.$ref.split('/').pop()]:s;
function read(fn){
 const rt=ck.getAwaitedType(ck.getReturnTypeOfSignature(ck.getSignatureFromDeclaration(fn)));
 return union(variants(rt).map(v=>{
  const body=v.getProperty('body');
  if(!body)return {type:'object',properties:{ok:{type:'boolean'}},required:['ok'],additionalProperties:false};
  const vtype=ck.getTypeOfSymbol(body);
  if(vtype.flags&(F.Undefined|F.Void))return {type:'object',properties:{ok:{type:'boolean'}},required:['ok'],additionalProperties:false};
  return schema(vtype)
 }));
}
const routes={};
for(const file of program.getSourceFiles().filter(f=>/server\/service\/[^/]+\.ts$/.test(f.fileName)).sort((a,b)=>a.fileName<b.fileName?-1:1)){
 function visit(n){
  if(ts.isFunctionDeclaration(n)&&n.name?.text==='publicAnalytics'){
   const t=ck.getReturnTypeOfSignature(ck.getSignatureFromDeclaration(n));
   routes['GET /api/analytics']={output:schema(t)}
  }
  if(ts.isCallExpression(n)&&n.expression.getText(file)==='route'&&n.arguments.length>=3&&ts.isArrowFunction(n.arguments[2])){
   const [verb,url,handler]=n.arguments;
   const body=[],query=[],fields=new Set();
   function scan(x){
    if(ts.isCallExpression(x)&&ts.isPropertyAccessExpression(x.expression)&&x.expression.name.text==='parse'){
     const key=x.arguments[0]?.getText(file);
     if(/^(ctx\.)?req\.(body|query)$/.test(key)){
      const type=ck.getTypeAtLocation(x.expression.expression),input=type.getProperty('_input');
      if(input)(key.endsWith('body')?body:query).push(schema(ck.getTypeOfSymbol(input)));
     }
    }
    if(ts.isPropertyAccessExpression(x)&&x.expression.getText(file).endsWith('req.query'))fields.add(x.name.text);
    ts.forEachChild(x,scan);
   }
   for(const node of n.arguments.slice(2))scan(node);
   const output=read(handler);
   for(const method of (text(verb)?[text(verb)]:['get','post'])){
    const k=method.toUpperCase()+' '+text(url);
    if(!k.includes(' /'))throw Error(k);
    routes[k]={output,...(body.length?{input:union(body)}:{}),...(query.length?{query:union(query)}:{}),...(fields.size?{fields:[...fields]}:{})};
    if(process.env.DEBUG_SHIELD)console.log(k,body.length?'IN':'-',Object.keys(value(output)?.properties??{}).join(',')||JSON.stringify(output).slice(0,55));
   }
  }
  ts.forEachChild(n,visit);
 }
 visit(file)
}
const extra={
 'wiki.ts':{wikiWrite:'POST /api/wiki/:scope',wikiAsk:'POST /api/wiki-assistant'},
 'live-pages.ts':{acceptSteps:'POST /api/spaces/:id/pages/:page/live'},
 'git-scopes.ts':{reviewServer:'POST /admin/api/git-servers'},
 'mail.ts':{save:'POST /admin/api/mail'},
 'catalog-history.ts':{catalogHistory:'POST /api/spaces/:id/engineering/:record/history'}
};
for(const [file,map] of Object.entries(extra)){
 function walk(n,context){
  if(ts.isFunctionDeclaration(n)||ts.isMethodDeclaration(n))context=n.name?.getText();
  if(map[context]&&ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&n.expression.name.text==='parse'&&['body','input'].includes(n.arguments[0]?.getText())){
   const t=ck.getTypeAtLocation(n.expression.expression);
   routes[map[context]].input=schema(ck.getTypeOfSymbol(t.getProperty('_input')));
  }
  ts.forEachChild(n,c=>walk(c,context))
 }
 walk(program.getSourceFiles().find(f=>f.fileName.endsWith('/service/'+file)));
}
routes['POST /api/organizations/:id/teams/:record/history'].input=routes['POST /api/spaces/:id/engineering/:record/history'].input;
// This handler reuses only the repository selection branches of the code index parser.
const git=routes['POST /api/projects/:id/git'];
git.input=union(git.input.anyOf.filter(s=>['browse','attach'].includes(value(s).properties.op.const)));
const target='server/service/shield-wire.json',data=JSON.stringify({routes,defs},null,1)+'\n';
if(process.argv.includes('--check')){
 if(readFileSync(target,'utf8')!==data)throw Error('Generated contracts changed. Review and run npm run shield:generate.');
}else writeFileSync(target,data);
console.log(Object.keys(routes).length,'handlers,',Object.keys(defs).length,'wire definitions');
