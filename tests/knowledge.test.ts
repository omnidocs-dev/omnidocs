import {issueKey,jiraSite} from '../shared/jira.ts';
import type {Model} from '../shared/model.ts';
import type {PageItem} from '../shared/pages.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dependents,knowledge,type Edge} from '../shared/knowledge.ts';
import {importSpec} from '../shared/reference.ts';
test('impact follows reverse dependencies, deduplicating cycles and keeping shortest paths',()=>{
 const edges:Edge[]=[['worker','db'],['api','worker'],['db','api'],['ui','api'],['api','db']].map(([from,to])=>({from,to,label:'',kind:'dependency'}));
 edges.push({from:'docs',to:'db',kind:'reference',label:''});
 assert.deepEqual([...dependents(edges,'db')],[['worker',1],['api',1],['ui',2]]);
});
test('OpenAPI imports operations and response text as editable content without fetching references',()=>{
 const {title,blocks}=importSpec(`openapi: 3.1.0
info: {title: Store}
paths:
  /orders:
    get:
      parameters: [{name: id, in: query}]
      responses: {"200": {description: OK}}
    post:
      requestBody: {$ref: "https://example.invalid/body"}
`);
 assert.equal(title,'Store');
 assert.deepEqual(blocks.slice(1).map(b=>b.content?.[0].text),['GET /orders','Parameter · id · query · optional','Response 200 · OK','POST /orders','Request · https://example.invalid/body']);
 assert.throws(()=>importSpec('openapi: 3.0.0'));
 assert.throws(()=>importSpec('openapi: 3.0.0\npaths: {"/test": {get: &alias {}, post: *alias}}'));
});
test('Jira cards share a graph node only on the configured site and visible pages',()=>{
 const site=jiraSite('https://JIRA.internal:8443/work/jira/');
 const url=site+'/browse/OPS-32';
 assert.equal(issueKey(url+'?focusedCommentId=33',site),'OPS-32');
 assert.equal(issueKey('ops-32',site),'OPS-32');
 assert.equal(issueKey(url,'https://different.internal'),'');
 const pages=['one','two','archived'].map(id=>({id,title:id,archived:id==='archived',version:1,role:'viewer',updated:0,parent:null,
  refs:[url,'https://other.invalid/browse/OPS-41']} as PageItem));
 const model={entities:[],views:[],relations:[]} as unknown as Model;
 const graph=knowledge('demo',model,pages,site);
 assert.equal(graph.index.get(url)?.name,'OPS-32');
 assert.equal(graph.edges.length,2);
 assert.equal(knowledge('demo',model,pages).edges.length,0);
});
