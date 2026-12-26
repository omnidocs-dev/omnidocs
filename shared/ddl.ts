import {analyze} from './database/analyze.ts';
import {sql} from './database/adapters/sql.ts';
import {qualified} from './database/domain.ts';
import {fields} from './database/plan.ts';

// Compatibility adapter for the single-table editor.
export function readTables(source:string){
 return analyze(sql,[{path:'input.sql',text:source}]).tables.map(t=>({name:qualified(t),...fields(t)}));
}
