import {initialPlans,type Plan,type ResourceKind} from '../../shared/plans.ts';
import type {SQL} from './database.ts';

export async function migratePlans(sql:SQL){
 await sql.run(`CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, organization INTEGER, project INTEGER, space INTEGER
 )`);
 await sql.run('CREATE UNIQUE INDEX IF NOT EXISTS plan_names ON plans(LOWER(name))');
 await sql.run(`CREATE TABLE IF NOT EXISTS user_plans (
  user_id TEXT PRIMARY KEY REFERENCES users(id), plan_id TEXT NOT NULL REFERENCES plans(id)
 )`);
 for(const p of initialPlans)await sql.run(
  'INSERT INTO plans(id,name,organization,project,space) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
  [p.id,p.name,p.organization,p.project,p.space]);
}

export const listPlans=(sql:SQL)=>sql.all<Plan>("SELECT * FROM plans ORDER BY CASE id WHEN 'free' THEN 0 WHEN 'basic' THEN 1 WHEN 'pro' THEN 2 WHEN 'enterprise' THEN 3 ELSE 4 END,name");

export async function accountUsage(sql:SQL,id:string){
 const [plan]=await sql.all<Plan>("SELECT * FROM plans WHERE id=COALESCE((SELECT plan_id FROM user_plans WHERE user_id=?),'free')",[id]);
 const owned={organization:0,project:0,space:0};
 for(const row of await sql.all<{kind:ResourceKind;total:number|string}>(
  'SELECT kind,COUNT(*) AS total FROM resources WHERE owner_id=? GROUP BY kind',[id])){
  owned[row.kind]=Number(row.total);
 }
 return {plan,owned};
}
