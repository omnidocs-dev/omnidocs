import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './service-fixture.ts';
test('wiki enforces organization boundaries, independent review, CSRF and private drafts', async (t) => {
  const f = await fixture(t),
    owner = await f.user('owner@example.com'),
    writer = await f.user('writer@example.com'),
    reader = await f.user('reader@example.com');
  const id = await f.create(owner, 'organization'),
    url = '/api/wiki/' + id;
  const post = (user: typeof owner, body: unknown) => f.call('POST', url, body, user);
  const draft = { action: 'draft', slug: 'runbook', content: '# Team guide', base: 0 };
  assert.equal((await f.call('GET', url)).status, 401);
  assert.equal((await f.call('GET', url, undefined, reader)).status, 404);
  assert.equal((await post({ ...owner, csrf: 'invalid' }, draft)).status, 403);
  assert.equal((await f.call('POST', '/api/wiki/official', draft, reader)).status, 403);
  for (const [role, email, account] of [
    ['editor', 'writer@example.com', writer],
    ['viewer', 'reader@example.com', reader],
  ] as const) {
    const inv = await f.call('POST', '/api/resources/' + id + '/invitations', { role, email }, owner);
    assert.equal(
      (await f.call('POST', '/api/invitations/' + inv.data.id + '/accept', {}, account)).status,
      200
    );
  }
  assert.equal((await post(reader, draft)).status, 403);
  assert.equal((await post(writer, draft)).status, 200);
  assert.equal((await post(writer, draft)).status, 409);
  const publish = { action: 'publish', slug: 'runbook', base: 1 };
  assert.equal((await post(writer, publish)).status, 403);
  const read = async () => (await f.call('GET', url, undefined, reader)).data.rows;
  assert.deepEqual(await read(), []);
  assert.equal((await post(owner, publish)).status, 200);
  assert.equal((await read())[0].content, draft.content);
  await post(owner, { ...draft, base: 2, content: 'Private changes' });
  assert.equal((await post(owner, { ...publish, base: 3 })).status, 403);
  assert.equal((await read()).length, 1);
  assert.equal((await read())[0].content, draft.content);
});

import { contextTopic, search, topics } from '../src/wiki/model.ts';
test('wiki search supports typos, Persian keywords, scoped routing and fenced samples', () => {
  const article = {
    id: 'states',
    title: 'State machines',
    text: 'Choose a guard for payment',
    level: 'Beginner',
    group: 'Reference',
  };
  for (const q of ['paymnt', 'pamyent', 'ماشین حالت', 'شرط'])
    assert.deepEqual(search([article], q), [article]);
  assert.deepEqual(search([article], 'spaceship'), []);
  assert.equal(contextTopic('#/space/one/knowledge/diagrams/wireframe', ''), 'wire');
  assert.equal(contextTopic('#/space/one/pages', ''), 'pages');
  assert.equal(contextTopic('', 'Checkout process'), 'checkout');
  assert.deepEqual(topics('## One\n```md\n## Sample\n```\n## Two'), ['One', 'Two']);
});
