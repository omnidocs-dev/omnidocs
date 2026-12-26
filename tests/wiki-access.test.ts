import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './service-fixture.ts';
test('official contributions require an independent verified reviewer and stay out of public reads', async (t) => {
  const f = await fixture(t);
  const a = await f.user('alex@example.com'),
    b = await f.user('lee@example.com'),
    viewer = await f.user('viewer@example.com');
  process.env.OMNIDOCS_WIKI_EDITORS = 'alex@example.com,lee@example.com';
  t.after(() => {
    delete process.env.OMNIDOCS_WIKI_EDITORS;
  });
  const url = '/api/wiki/official',
    draft = { action: 'draft', slug: 'start', content: '# Proposal', base: 0 };
  assert.equal((await f.call('POST', url, draft, a)).status, 200);
  const approval = { action: 'publish', slug: 'start', base: 1 };
  assert.equal((await f.call('POST', url, approval, a)).status, 403);
  assert.equal((await f.call('POST', url, approval, b)).data.stage, 'approved');
  const feedback = {
    action: 'feedback',
    kind: 'tutorial',
    slug: 'start',
    detail: 'Add a practice page',
    edition: '0.1.0',
  };
  assert.equal((await f.call('POST', url, feedback, viewer)).status, 200);
  const data = (await f.call('GET', url, undefined, viewer)).data;
  assert.deepEqual(data.rows, []);
  assert.deepEqual(data.feedback, []);
  const admin = (await f.call('GET', url, undefined, a)).data;
  assert.equal(admin.feedback[0].detail, feedback.detail);
  assert.equal(
    (await f.call('POST', url, { action: 'resolve', id: admin.feedback[0].id }, viewer)).status,
    403
  );
  assert.equal((await f.call('POST', url, { action: 'resolve', id: admin.feedback[0].id }, a)).status, 200);
  delete process.env.OMNIDOCS_WIKI_AI;
  assert.equal((await f.call('POST', '/api/wiki-assistant', { question: 'Where?' }, viewer)).status, 403);
});

import { existsSync, readFileSync } from 'node:fs';
test(
  'the assistant only uses bundled sources and rejects a provider change',
  { skip: !existsSync('dist/wiki/book.json') },
  async (t) => {
    const f = await fixture(t),
      account = await f.user('test-reader@example.com');
    const config = {
      OMNIDOCS_WIKI_AI: 'local',
      OMNIDOCS_AI_URL: 'http://127.0.0.1:4141/chat',
      OMNIDOCS_AI_MODEL: 'fixture',
      OMNIDOCS_AI_HOSTS: '127.0.0.1:4141',
      OMNIDOCS_AI_SPACES: 'wiki',
    };
    const before = { ...process.env };
    Object.assign(process.env, config);
    t.after(() => {
      for (const key of Object.keys(config)) {
        if (before[key] === undefined) delete process.env[key];
        else process.env[key] = before[key];
      }
    });
    const sent: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
      sent.push(String(options.body));
      return Response.json({
        choices: [{ message: { content: sent.length === 1 ? 'Commerce team [1]' : 'Unsourced' } }],
      });
    });
    const edition = JSON.parse(readFileSync('dist/wiki/book.json', 'utf8')).edition;
    const payload = {
      mode: 'local',
      host: '127.0.0.1:4141',
      question: 'Who owns the adapter?',
      ids: ['checkout'],
      edition,
    };
    const submit = (input: unknown) => f.call('POST', '/api/wiki-assistant', input, account);
    assert.equal((await submit({ ...payload, host: 'other.invalid' })).status, 409);
    assert.equal((await submit({ ...payload, ids: ['team-checkout'] })).status, 404);
    assert.equal((await submit({ ...payload, content: 'Private' })).status, 422);
    assert.equal(sent.length, 0);
    assert.equal((await submit(payload)).data.answer, 'Commerce team [1]');
    assert.match(sent[0], /Payment Adapter/);
    assert.match((await submit(payload)).data.answer, /No supported answer/);
  }
);
