import { fixture } from '../../tests/service-fixture.ts';
import express from 'express';
import assert from 'node:assert/strict';
export async function teamCheck(browser) {
  const front = express();
  const listener = await new Promise((resolve) => {
    const s = front.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = 'http://127.0.0.1:' + listener.address().port;
  const cleanup = [];
  try {
    const f = await fixture({ after: (fn) => cleanup.push(fn) }, undefined, undefined, undefined, base);
    front.use(f.app, express.static('dist'));
    const owner = await f.user('alex@example.com'),
      editor = await f.user('writer@example.com');
    const org = await f.create(owner, 'organization');
    const invite = await f.call(
      'POST',
      '/api/resources/' + org + '/invitations',
      { email: 'writer@example.com', role: 'editor' },
      owner
    );
    assert.equal(
      (await f.call('POST', '/api/invitations/' + invite.data.id + '/accept', {}, editor)).status,
      200
    );
    async function team(account) {
      const ctx = await browser.newContext();
      const [name, value] = account.cookie.split('=');
      await ctx.addCookies([{ name, value, url: base }]);
      const p = await ctx.newPage();
      p.setDefaultTimeout(5000);
      p.on('pageerror', (err) => console.error(err.message));
      const requests = [];
      p.on('request', request => requests.push(new URL(request.url()).pathname));
      await p.goto(base + '/wiki/index.html');
      await p.waitForLoadState('networkidle');
      assert.equal(await p.getByLabel('Documentation source').count(), 0);
      assert.ok(!requests.includes('/api/tree') && !requests.includes('/api/wiki/' + org));
      await p.goto(base + '/wiki/index.html?organization=' + org);
      return p;
    }
    const a = await team(editor);
    await a.getByText('Write a team guide').click();
    await a.getByLabel('Article ID').fill('checkout');
    await a.locator('textarea').first().fill('# Our team only\n\n## Escalation\n\nAsk Commerce team.');
    await a.getByText('Submit draft').click();
    await a.getByText('Saved on this installation.').waitFor();
    const outsider = await team(await f.user('other@example.com'));
    await outsider.waitForURL(base + '/wiki/index.html');
    assert.equal(await outsider.getByText('Review checkout').count(), 0);
    const b = await team(owner);
    await b.getByText('Review checkout').click();
    await b.getByRole('button', { name: 'Publish', exact: true }).click();
    await b.getByText('Saved on this installation.').waitFor();
    await b.locator('nav a[href="#team-checkout"]').click();
    await b.getByRole('heading', { name: 'Our team only' }).waitFor();
    await b.getByText('Official handbook', { exact: true }).click();
    await b.getByLabel('Search handbook').fill('Escalation');
    assert.equal(await b.locator('main a[href="#team-checkout"]').count(), 0);
    console.log('Private team draft, independent publication and scope switch passed');
  } finally {
    listener.close();
    for (const fn of cleanup) await fn();
  }
}
