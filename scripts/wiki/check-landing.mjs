import { fixture } from '../../tests/service-fixture.ts';
import express from 'express';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = 'output/playwright/roles';
await mkdir(dir, { recursive: true });
const app = express(),
  cleanup = [];
const listener = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = 'http://127.0.0.1:' + listener.address().port;
try {
  const f = await fixture({ after: (fn) => cleanup.push(fn) }, undefined, undefined, undefined, base);
  app.use(f.app, express.static('dist'));
  const browser = await chromium.launch({ channel: 'chrome' });
  cleanup.push(() => browser.close());
  const p = await browser.newPage();
  p.setDefaultTimeout(4500);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const check = async () =>
    assert.ok(
      await p.locator('.od-home').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      p.url() + ' overflows at ' + p.viewportSize().width
    );
  const shot = async (label) => {
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: dir + '/' + label + '.png', animations: 'disabled' });
  };
  for (const width of [1440, 390, 1024, 320]) {
    await p.setViewportSize({ width, height: width > 600 ? 940 : 850 });
    await p.goto(base + '/#/landing', { waitUntil: 'networkidle' });
    await p.locator('#od-roles').waitFor();
    await p.locator('.od-role-list button').first().click();
    assert.ok(
      await p.locator('.od-path.fork').evaluate((el) => {
        const [api, web, mobile] = Array.from(el.querySelectorAll('span'), (s) => s.getBoundingClientRect());
        return api.right < web.left && api.right < mobile.left && web.bottom < mobile.top;
      })
    );
    await shot('home-' + width);
    const summaries = p.locator('#od-faq summary');
    assert.equal(await summaries.count(), 5);
    await summaries.last().click();
    await p.locator('#od-faq details:last-of-type[open] p').waitFor();
    await p.getByText('View all questions', { exact: true }).click();
    await p.locator('#od-faq h1').waitFor();
    assert.equal(await summaries.count(), 14);
    await p.goBack();
    await p.locator('#od-faq h2').waitFor();
    const roles = p.locator('.od-role-list button');
    const demos = ['#od-impact', '#od-states', '#od-teams', '#od-flow', '.od-map'];
    assert.equal(await roles.count(), demos.length);
    for (const [i, demo] of demos.entries()) {
      await roles.nth(i).click();
      await check();
      const title = await p.locator('#od-brief h3').innerText();
      await p.locator('#od-brief a').click();
      await p.locator(demo).waitFor();
      assert.equal(await p.locator('h1').innerText(), title);
      const guide = p.locator('.od-case-guide');
      assert.deepEqual(await guide.locator('dt').allTextContents(), ['What', 'When', 'How']);
      const answers = await guide.locator('dd').allTextContents();
      assert.equal(answers.length, 3);
      for (const answer of answers) assert.match(answer, /^[^.!?]+\.$/);
      await check();
      if (width === 1440) {
        await p.reload();
        await p.locator(demo).waitFor();
      }
      if (width === 1440 || width === 390) await shot('case-' + i + '-' + width);
      if (i === 1) {
        await p.locator('input[type=range]').press('End');
        await p.getByRole('button', { name: 'Simulate Pay' }).click();
        await p.getByText('Order paid in simulation.').waitFor();
      } else
        await p
          .locator(demo + ' button')
          .nth(1)
          .click();
      await p.locator('.od-product button[aria-pressed]').last().click();
      await p.locator('.od-shot').click();
      await p.locator('dialog[open]').waitFor();
      await p.keyboard.press('Escape');
      if (i === 0) await p.goBack();
      else await p.locator('.od-more a').first().click();
      await roles.nth(i).waitFor();
      assert.equal(await roles.nth(i).getAttribute('aria-pressed'), 'true');
    }
    if (width <= 900) await p.getByLabel('Toggle navigation').click();
    await p.locator('nav').getByText('Studio', { exact: true }).click();
    await p.locator('.od-product button[aria-pressed]').filter({ hasText: 'Wireframes' }).click();
    await p.locator('.od-view-copy a').click();
    await p.locator('#od-states').waitFor();
    await p.goBack();
    await p.locator('#od-roles').waitFor();
    await p.locator('.od-more a').click();
    await p.getByLabel('Search features').fill('Jira');
    await p.locator('.od-gallery article').first().waitFor();
    await check();
    if (width <= 900) await p.getByLabel('Toggle navigation').click();
    await p.locator('nav').getByText('FAQ', { exact: true }).click();
    await p.locator('#od-faq summary').first().click();
    await check();
    await p.locator('header .od-logo').click();
    await p.locator('#od-roles').waitFor();
    console.log(width, 'passed');
  }
  assert.deepEqual(errors, []);
} finally {
  listener.close();
  for (const fn of cleanup.reverse()) await fn();
}
