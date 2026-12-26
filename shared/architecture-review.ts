import {dependents,type knowledge} from './knowledge.ts';
export function architectureReview(graph:ReturnType<typeof knowledge>,url:string){
 const source=graph.index.get(url);
 if(!source)return [];
 const upstream=dependents(graph.edges,url);
 const links=graph.edges.filter(e=>e.from===url||e.to===url);
 const cycle=links.filter(e=>e.kind==='dependency'&&e.from===url&&(e.to===url||upstream.has(e.to)));
 const advice:string[]=[];
 if(cycle.length)advice.push('Dependency cycle through '+cycle.map(e=>graph.index.get(e.to)?.name).join(', ')+'. Check the direction or introduce an asynchronous boundary.');
 if(upstream.size)advice.push(upstream.size+' transitive dependents. Verify compatibility before changes. Closest callers: '+[...upstream.keys()].slice(0,5).map(k=>graph.index.get(k)?.name).join(', '));
 if(['container','system','component','code','queue','database'].includes(source.kind)){
  if(!source.owner)advice.push('Assign a responsible team.');
  if(!links.some(e=>e.to===url&&['page','operation'].includes(graph.index.get(e.from)?.kind??'')))advice.push('Link a page or API operation documenting the contract.');
 }
 if(source.kind==='environment'&&source.detail.includes('Expected revision'))advice.push('Compare deployed and expected revisions.');
 return advice;
}
