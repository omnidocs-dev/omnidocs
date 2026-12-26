import { fixture } from '../../tests/service-fixture.ts';
import express from 'express';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { createStudioApp } from '../../server/app.ts';
import path from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const out = 'output/playwright/wiki';
await mkdir(out, { recursive: true });
const cleanup = [];
const f = await fixture({ after: (fn) => cleanup.push(fn) });
async function listen(app) {
  app.use(express.static('dist'));
  app.get('/{*path}', (_req, res) => res.sendFile(path.resolve('dist/index.html')));
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s)).once('error', reject);
  });
  cleanup.push(() => server.close());
  return 'http://127.0.0.1:' + server.address().port;
}
try {
  const base = await listen(f.app);
  const local = await listen(
    createStudioApp({ docsRoot: path.resolve('docs/demo'), spacesRoot: f.root, demo: true }).app
  );
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  cleanup.push(() => browser.close());
  const owner = await f.user('alex@example.com');
  const org = await f.create(owner, 'organization'),
    project = await f.create(owner, 'project', org),
    space = await f.create(owner, 'space', project);
  const log = {};
  const failures = [];
  const expected = {
    dashboard: /Welcome back/i, pages: /Workspace pages/i, catalog: /Service catalog/i,
    work: /My records/i, sequence: /Sequence diagrams/i, machine: /State machines/i,
    wire: /Wireframes/i, table: /ERD/i
  };
  async function visit(name, base, hash, account) {
    const ctx = await browser.newContext({ viewport: { width: 1480, height: 940 } });
    await ctx.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(base + '/')
        ? route.continue()
        : route.abort()
    );
    if (account) {
      const [key, value] = account.cookie.split('=');
      await ctx.addCookies([{ name: key, value, url: base }]);
    }
    const p = await ctx.newPage();
    p.on('pageerror', (e) => failures.push([name, e.name]));
    p.on('response', (res) => {
      if (res.status() >= 500) failures.push([name, res.status()]);
    });
    await p.goto(base + '/' + hash, { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    log[name] = await p.locator('body').innerText();
    if (expected[name]) assert.match(log[name], expected[name], name);
    console.log(name, log[name].slice(0, 125).replaceAll('\n', ' '));
    await p.screenshot({ path: out + '/' + name + '.png' });
    return p;
  }
  for (const role of ['owner', 'editor', 'viewer']) {
    let account = owner;
    if (role !== 'owner') {
      const email = role + '@example.com';
      account = await f.user(email);
      const invite = await f.call('POST', '/api/resources/' + org + '/invitations', { email, role }, owner);
      assert.equal(
        (await f.call('POST', '/api/invitations/' + invite.data.id + '/accept', {}, account)).status,
        200
      );
    }
    const studio = await visit(role, base, '#/space/' + space, account);
    assert.match(log[role], /space example/i);
    if (role === 'owner') {
      for (const [name, route] of Object.entries({
        dashboard: '',
        pages: 'pages',
        catalog: 'knowledge',
        work: 'knowledge/work',
        sequence: 'knowledge/diagrams/sequence',
        machine: 'knowledge/diagrams/machine',
        wire: 'knowledge/diagrams/wireframe',
        table: 'knowledge/diagrams/table',
      }))
        await visit(name, base, route ? '#/space/' + space + '/' + route : '#/', owner);
    }
  }
  const demo = await visit('demo', local, '');
  for (const [name, label] of Object.entries({
    context: 'System context L1',
    containers: 'Containers L2',
    components: 'API components',
    code: 'Backend checkout code',
    flow: 'Order checkout',
    deployment: 'Production deployment',
    process: 'Checkout process',
  })) {
    await demo.getByRole('button', { name: label, exact: true }).first().click();
    await demo.waitForTimeout(500);
    await demo.screenshot({ path: out + '/' + name + '.png' });
  }
  assert.deepEqual(failures, []);
  await writeFile(out + '/evidence.json', JSON.stringify(log, null, 2));
} finally {
  for (const fn of cleanup.reverse()) await fn();
}
