import type {Extractor,Table} from '../domain.ts';

const list=(s:string)=>s.split(',').map(x=>x.trim());
const mapped=(s:string)=>/@map\(\s*"([^"]+)"\s*\)/.exec(s)?.[1];
export const prisma:Extractor={
 id:'prisma',title:'Prisma',accepts:path=>/\.prisma$/i.test(path),
 extract(files){
  const models=new Map<string,{table:Table;fields:Map<string,string>;lines:string[]}>();
  const warnings:string[]=[];
  for(const file of files){
   const lines=file.text.split(/\r?\n/).map(s=>s.replace(/\/\/.*$/,'').trim());
   for(let i=0;i<lines.length;i++){
    const model=/^model\s+(\w+)\s*\{$/.exec(lines[i]);
    if(!model){if(/^model\b/.test(lines[i]))throw Error('Use multiline Prisma models');continue;}
    const source={path:file.path,line:i+1,adapter:'prisma'};
    const table:Table={name:model[1],columns:[],references:[],constraints:[],source};
    const fields=new Map<string,string>(),rows:string[]=[];
    while(++i<lines.length&&lines[i]!=='}'){
     const row=lines[i];
     if(!row)continue;
     if(row.startsWith('@@map'))table.name=mapped(row)??table.name;
     else if(row.startsWith('@@schema'))table.schema=/"([^"]+)"/.exec(row)?.[1];
     else if(row.startsWith('@@'))table.constraints.push(row);
     else{
      const name=row.split(/\s/)[0];
      fields.set(name,mapped(row)??name);
      rows.push(row);
     }
    }
    if(i===lines.length||models.has(model[1]))throw Error('Incomplete or duplicate Prisma model '+model[1]);
    models.set(model[1],{table,fields,lines:rows});
   }
  }
  for(const {table,fields,lines} of models.values())for(const row of lines){
   const [name,type,...rest]=row.split(/\s+/);
   if(!type)throw Error('Incomplete field in '+table.name);
   const target=models.get(type.replace(/\?|\[\]$/g,''));
   if(!target&&!rest.join(' ').includes('@relation')){
    table.columns.push({name:fields.get(name)!,definition:[type,...rest].join(' ')});
    continue;
   }
   const local=/\bfields:\s*\[([^\]]+)\]/.exec(row),remote=/\breferences:\s*\[([^\]]+)\]/.exec(row);
   if(!target||!!local!==!!remote){warnings.push(table.name+'.'+name+' · unresolved relation');continue;}
   if(!local||!remote)continue;
   const keys=list(remote[1]),columns=list(local[1]);
   if(columns.length!==keys.length)throw Error('Relation length mismatch');
   columns.forEach((field,i)=>table.references.push({column:fields.get(field)??field,
    target:target.table.name,schema:target.table.schema,key:target.fields.get(keys[i])??keys[i]}));
  }
  return {tables:[...models.values()].map(m=>m.table),warnings};
 }
};
