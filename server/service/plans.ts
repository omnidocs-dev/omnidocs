import {defaultHistory,initialPlans,type Plan,type ResourceKind} from '../../shared/plans.ts';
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

export async function jiraAvailable(sql:SQL,org:string){
 const [row]=await sql.all<{value:string|null}>(`SELECT s.value FROM resources r LEFT JOIN user_plans p ON p.user_id=r.owner_id
 LEFT JOIN service_settings s ON s.key='plan_jira_'||COALESCE(p.plan_id,'free') WHERE r.kind='organization' AND r.id=?`,[org]);
 return !!row&&row.value!=='off';
}
export const listPlans=async(sql:SQL)=>{
 const blocked=new Set((await sql.all<{key:string}>("SELECT key FROM service_settings WHERE value='off' AND key LIKE 'plan_jira_%'")).map(r=>r.key));
 const items=await sql.all<Plan>("SELECT * FROM plans ORDER BY CASE id WHEN 'free' THEN 0 WHEN 'basic' THEN 1 WHEN 'pro' THEN 2 WHEN 'enterprise' THEN 3 ELSE 4 END,name");
 const limits=await sql.all<{plan_id:string;versions:number|null;days:number|null}>('SELECT * FROM history_limits');
 return items.map(p=>{
  const custom=limits.find(l=>l.plan_id===p.id);
  return {...p,history:custom?{versions:custom.versions,days:custom.days}:defaultHistory(p.id),...blocked.has("plan_jira_"+p.id)?{jira:false}:{}};
 });
};

export async function accountUsage(sql:SQL,id:string){
 const [plan]=await sql.all<Plan>("SELECT * FROM plans WHERE id=COALESCE((SELECT plan_id FROM user_plans WHERE user_id=?),'free')",[id]);
 const owned={organization:0,project:0,space:0};
 for(const row of await sql.all<{kind:ResourceKind;total:number|string}>(
  'SELECT kind,COUNT(*) AS total FROM resources WHERE owner_id=? GROUP BY kind',[id])){
  owned[row.kind]=Number(row.total);
 }
 return {plan,owned};
}
