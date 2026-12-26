export function recentSources(space:string,email:string,target?:string):string[]{
 const key='omnidocs.recent.'+space+'.'+email;
 try{
  const list:string[]=JSON.parse(sessionStorage.getItem(key)??'[]');
  if(!target)return list;
  const next=[target,...list.filter(t=>t!==target)].slice(0,12);
  sessionStorage.setItem(key,JSON.stringify(next));
  return next;
 }catch{return [];}
}
