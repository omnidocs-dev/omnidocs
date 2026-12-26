import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGitLab,projectProblem,inlineGitLab} from '../shared/gitlab.ts';
import {codeLinkSchema} from '../shared/model.ts';
import {codeLinkUrl,mappingRepository} from '../shared/code-links.ts';
import {recordInput,repositoryLinks} from '../shared/engineering.ts';
const root='https://git.internal:8443/gitlab/transport/api/orders';
test('self-managed web and clone links retain the full installation path and subgroup',()=>{
 assert.equal(parseGitLab(root+'.git').url,root);
 const url=root+'/-/blob/release%2F2026/internal/Order%20API.go#L12-28';
 const target=parseGitLab(url);
 assert.deepEqual(target,{url:root,ref:'release/2026',path:'internal/Order API.go',kind:'file',start:12,end:28});
 const link=codeLinkSchema.parse({repository:inlineGitLab,gitlabUrl:root,ref:target.ref,path:target.path,lines:{start:12,end:28}});
 const repo=mappingRepository({kind:'project',id:'p',name:'Orders',repositories:[],home:'h',description:''},link)!;
 assert.equal(codeLinkUrl(repo,link),url);
 assert.equal(parseGitLab(root+'/-/tree/main/internal').kind,'directory');
 assert.equal(parseGitLab(root+'/-/commit/abc1234').ref,'abc1234');
 assert.equal(parseGitLab(root+'/-/merge_requests/12').merge,root+'/-/merge_requests/12');
});
test('GitLab rejects unsafe or incomplete targets before saving',()=>{
 for(const value of ['https://git.local/team','https://user:secret@git.local/team/api',root+'?private_token=secret',root+'/../unsafe',root+'/-/issues/42','javascript:void(0)',root+'/-/blob/dev/a.go']){
  assert.ok(projectProblem(value));
  assert.equal(codeLinkSchema.safeParse({repository:inlineGitLab,gitlabUrl:value,ref:'dev',path:'a.go'}).success,false);
 }
});
test('repository catalog previews and validates file ranges and project links',()=>{
 const fields={'Repository URL':root,Provider:'GitLab',Target:'File',Revision:'feature/orders','File path':'src/a.go','Start line':'3','End line':'15'};
 const entry={kind:'repo',fields,name:'Orders',revision:0,links:[]};
 assert.ok(recordInput.safeParse(entry).success);
 assert.equal(repositoryLinks(fields)[1].url,root+'/-/blob/feature%2Forders/src/a.go#L3-15');
 assert.equal(repositoryLinks({'Repository URL':root})[0].url,root);
 assert.ok(!recordInput.safeParse({...entry,fields:{...fields,'End line':'2'}}).success);
 assert.ok(!recordInput.safeParse({...entry,fields:{...fields,'File path':'../a.go'}}).success);
});
