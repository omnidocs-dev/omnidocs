import { fixture } from '../../tests/service-fixture.ts';
import express from 'express';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = 'output/playwright/control-guide';
await mkdir(dir, { recursive: true });
const front = express(),
  cleanup = [],
  evidence = {};
const listener = await new Promise((resolve) => {
  const s = front.listen(0, '127.0.0.1', () => resolve(s));
});
const base = 'http://127.0.0.1:' + listener.address().port;
try {
  const credentials = { username: 'admin', password: randomUUID() + 'Aa5' };
  const f = await fixture({ after: (fn) => cleanup.push(fn) }, credentials, undefined, undefined, base);
  front.use(f.app, express.static('dist'));
  front.get('/admin/', (_, res) => res.sendFile(path.resolve('dist/index.html')));
  const owner = await f.user('alex@example.com');
  const org = await f.create(owner, 'organization'),
    project = await f.create(owner, 'project', org),
    space = await f.create(owner, 'space', project);
  const admin = await f.call('POST', '/admin/api/login', credentials);
  const browser = await chromium.launch({ channel: 'chrome' });
  cleanup.push(() => browser.close());
  const ctx = await browser.newContext({ viewport: { width: 1480, height: 940 } });
  for (const cookie of [owner.cookie, admin.cookie].filter(Boolean)) {
    const [name, value] = cookie.split('=');
    await ctx.addCookies([{ name, value, url: base }]);
  }
  await ctx.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(base + '/')
      ? r.continue()
      : r.abort()
  );
  let p;
  async function capture(id) {
    await p.waitForLoadState('networkidle');
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    evidence[id] = await p.locator('body').innerText();
    console.log(id, evidence[id].slice(-78).replaceAll('\n', ' '));
    await p.screenshot({ path: dir + '/' + id + '.png' });
  }
  for (const [id, route, action] of [
    ['profile', '#/profile'],
    ['landing', '#/landing'],
    ['share', '', 'Access'],
    ['history', '', 'History'],
    ['new-page', '/pages', 'New page'],
    ['new-sequence', '/knowledge/diagrams/sequence', 'New sequence'],
    ['new-table', '/knowledge/diagrams/table', 'New table'],
    ['new-state', '/knowledge/diagrams/machine', 'New state machine'],
    ['new-wire', '/knowledge/diagrams/wireframe', 'New wireframe'],
    ['studio-search', '', 'Search model'],
    ['code-index', '', 'Code intelligence'],
    ['new-team', '/knowledge/work', 'Teams & ownership'],
    ['admin', '/admin/'],
    ['mail-debug', '/admin/', 'Mail'],
    ['plans', '/admin/', 'Plans'],
    ['users', '/admin/', 'Users'],
    ['settings', '/admin/', 'Settings'],
  ]) {
    try {
      p = await ctx.newPage();
      p.setDefaultTimeout(3500);
      if (id === 'landing') await ctx.clearCookies({ name: owner.cookie.split('=')[0] });
      if (id === 'share') {
        const [name, value] = owner.cookie.split('=');
        await ctx.addCookies([{ name, value, url: base }]);
      }
      await p.goto(
        base +
          '/' +
          (route === '/admin/' ? 'admin/' : route.startsWith('#') ? route : '#/space/' + space + route),
        { waitUntil: 'networkidle' }
      );
      if (action) {
        const target = p
          .getByRole(id === 'new-page' || id === 'new-team' ? 'link' : 'button', {
            name: action,
            exact: id !== 'new-team',
          })
          .first();
        if (await target.count()) await target.click();
        else await p.getByText(action, { exact: true }).first().click();
      }
      if (id === 'mail-debug') {
        const enable = p.getByRole('button', { name: 'Enable debug for 15 minutes' });
        await enable.click();
        await p.getByRole('timer').waitFor();
        await capture(id);
        await p.reload({ waitUntil: 'networkidle' });
        await p.getByRole('button', { name: 'Mail', exact:true }).click();
        await p.getByRole('button', { name: 'Stop debugging' }).click();
        await enable.waitFor();
        console.log('Mail debug start, reload and stop passed');
        continue;
      }
      await capture(id);
      if (id === 'new-state') {
        await p
          .getByRole('button', { name: /^Variables/ })
          .first()
          .click();
        await capture('variables');
      }
    } catch (e) {
      console.log(id, e.message.slice(0, 125));
    }
  }
  await writeFile(dir + '/evidence.json', JSON.stringify(evidence));
} finally {
  listener.close();
  for (const fn of cleanup.reverse()) await fn();
}
