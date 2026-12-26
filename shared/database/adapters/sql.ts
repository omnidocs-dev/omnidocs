import type {Extractor,Table} from '../domain.ts';

// Tokenise strings, comments and quoted identifiers before splitting on delimiters.
function statements(text:string){
 const tokens=/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|\\[\s\S]|[^'\\])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\$([a-zA-Z_]\w*|)\$[\s\S]*?\$\1\$|[();,]|[^\s]/gy;
 const result:{line:number;parts:string[]}[]=[];
 let line=1,start=1,pos=0,depth=0,part='',parts:string[]=[];
 function finish(){
  if(depth)throw Error('Unclosed parentheses');
  if(parts.length||part.trim())result.push({line:start,parts:parts.length?[...parts,part.trim()]:[part.trim()]});
  part='';parts=[];
 }
 while(pos<text.length){
  if(/\s/.test(text[pos])){
   if(text[pos++]==='\n')line++;
   if(part&&!part.endsWith(' '))part+=' ';
   continue;
  }
  tokens.lastIndex=pos;
  const token=tokens.exec(text)![0];
  if(!part&&!parts.length)start=line;
  pos+=token.length;
  line+=token.split('\n').length-1;
  if(token.startsWith('--')||token.startsWith('/*')){if(part)part+=' ';continue;}
  if(["'",'"','`'].includes(token)||token==='/'&&text[pos]==='*')throw Error('Unclosed quote or comment');
  if(token===';'&&!depth){finish();continue;}
  if(token==='('&&++depth===1&&!parts.length&&/^create\s+table\b/i.test(part)){
   parts.push(part.trim());part='';continue;
  }
  if(token===')'&&--depth<0)throw Error('Unexpected closing parenthesis');
  if(parts.length&&((token===','&&depth===1)||(token===')'&&!depth))){
   parts.push(part.trim());part=depth?'':' ';continue;
  }
  part+=/^["`][\w$-]+["`]$/.test(token)?token.slice(1,-1):token.replace(/[\r\n]+/g,' ');
 }
 finish();
 return result;
}
const names=(s:string)=>s.split(',').map(v=>v.trim());
function field(t:Table,value:string){
 const def=value.replace(/^constraint\s+\S+\s+/i,'');
 const key=/^foreign key\s*\(([^)]+)\)/i.exec(def);
 const ref=/\breferences\s+(?:([\w$-]+)\.)?([\w$-]+)\s*\(([^)]+)\)/i.exec(def.replace(/'(?:''|[^'])*'/g,"''"));
 if(ref){
  const from=key?names(key[1]):[def.split(' ')[0]],to=names(ref[3]);
  if(from.length!==to.length)throw Error('Foreign key length mismatch');
  from.forEach((column,i)=>t.references.push({column,target:ref[2],schema:ref[1],key:to[i]}));
 }else if(key)throw Error('Explicit referenced columns required');
 if(/^(primary key|foreign key|unique|check|key|index|exclude|fulltext|spatial)\b/i.test(def))t.constraints.push(value);
 else{
  const match=/^([\w$-]+) (.+)$/.exec(value);
  if(!match)throw Error('Unsupported column declaration');
  t.columns.push({name:match[1],definition:match[2]});
 }
}
export const sql:Extractor={
 id:'sql',title:'SQL DDL',accepts:path=>/\.(sql|ddl)$/i.test(path),
 extract(files){
  const tables:Table[]=[],warnings:string[]=[];
  for(const file of files){
   const parts=statements(file.text);
   for(const {line,parts:[header,...body]} of parts){
    const match=/^create table (?:if not exists )?(?:([\w$-]+)\.)?([\w$-]+)$/i.exec(header);
    if(!match||!body.length){warnings.push(file.path+':'+line+' · skipped statement outside CREATE TABLE');continue;}
    const table:Table={schema:match[1],name:match[2],source:{path:file.path,line,adapter:'sql'},columns:[],references:[],constraints:[]};
    body.pop(); // trailing table options
    for(const value of body)field(table,value);
    tables.push(table);
   }
  }
  return {tables,warnings};
 }
};
