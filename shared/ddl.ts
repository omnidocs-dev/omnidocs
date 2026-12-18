// Parse declarations only. Input never reaches a database connection.
export function readTables(source:string){
 const sql=source.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g,'').replace(/["`]/g,'');
 const tables=[];
 for(const start of sql.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w.]+)\s*\(/gi)){
  const fields:string[]=[],foreign:string[]=[],constraints:string[]=[];
  let depth=1,quote=false,from=start.index!+start[0].length;
  for(let i=from;i<sql.length&&depth;i++){
   const c=sql[i];
   if(c==="'")quote=!quote;
   if(quote)continue;
   if(c==='(')depth++;
   if(c===')')depth--;
   if(depth>0&&(depth!==1||c!==','))continue;
   const line=sql.slice(from,i).trim().replace(/\s+/g,' ').replace(/^CONSTRAINT \w+ /i,'');
   from=i+1;
   if(!line)continue;
   const match=line.match(/REFERENCES ([\w.]+)\s*\(([^)]+)\)/i);
   if(match){
    const keys=line.match(/FOREIGN KEY\s*\(([^)]+)\)/i)?.[1]??line.split(' ')[0];
    const dest=match[2].split(',').map(s=>s.trim());
    keys.split(',').forEach((key,n)=>foreign.push(key.trim()+' → '+match[1]+'.'+dest[n]));
   }
   if(/^(PRIMARY KEY|FOREIGN KEY|CHECK|UNIQUE)\b/i.test(line))constraints.push(line);
   else fields.push(line);
  }
  if(depth||!fields.length)throw Error('Incomplete table declaration');
  tables.push({name:start[1],Columns:fields.join('\n'),'Foreign keys':foreign.join('\n'),Constraints:constraints.join('\n')});
 }
 if(!tables.length)throw Error('No supported CREATE TABLE statement found.');
 return tables;
}
