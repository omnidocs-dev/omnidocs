import { teamCheck } from './team-check.mjs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdir, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import express from 'express';
import { createStudioApp } from '../../server/app.ts';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const browser = await chromium.launch({ channel: 'chrome' });
const dir = 'output/playwright/wiki';
await mkdir(dir, { recursive: true });
const app = createStudioApp({
  docsRoot: path.resolve('docs/demo'),
  spacesRoot: path.resolve('output/playwright/empty'),
  demo: true,
}).app;
app.use(express.static('dist'));
const server = app.listen(0, '127.0.0.1');
try {
  const page = await browser.newPage({ viewport: { width: 1380, height: 940 } });
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  const file = pathToFileURL(path.resolve('dist/wiki/index.html')).href;
  const book = JSON.parse(await readFile('dist/wiki/book.json', 'utf8'));
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.goto(file + '#start');
  await page.locator('article h1').first().waitFor();
  await page.screenshot({ path: dir + '/handbook.png' });
  const { controls } = JSON.parse(await readFile('output/wiki-audit/coverage.json', 'utf8'));
  assert.equal(controls.length, book.stats.documented);
  for (const article of book.articles) {
    await page.goto(file + '#' + article.id);
    await page.waitForFunction((title) => document.title.startsWith(title + ' ·'), article.title);
    await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
    assert.equal(await page.locator('article').count(), 1);
    const entries = controls.filter((c) => c.article === article.id);
    if (!entries.length) continue;
    const rows = await page.locator('article').evaluate((el) => {
      let heading = '';
      const result = [];
      for (const node of el.querySelectorAll('h2,tbody tr')) {
        if (node.tagName === 'H2') heading = node.textContent;
        else result.push([heading, ...Array.from(node.cells, (c) => c.textContent)]);
      }
      return result;
    });
    const normalize = (s) => s.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
    for (const entry of entries)
      assert.ok(
        rows.some(
          ([h, name, result]) =>
            h === entry.heading &&
            name &&
            result &&
            normalize(name) === normalize(entry.control) &&
            normalize(result) === normalize(entry.action)
        ),
        entry.heading + ' / ' + entry.control
      );
    await page.goto(file + '#' + article.id + '/' + encodeURIComponent(entries.at(-1).heading));
    await page.waitForFunction(
      (title) =>
        Array.from(document.querySelectorAll('article h2')).some(
          (h) =>
            h.textContent === title &&
            h.getBoundingClientRect().top < innerHeight &&
            h.getBoundingClientRect().top >= 0
        ),
      entries.at(-1).heading
    );
  }
  console.log('Offline rendering and image decoding passed:', book.articles.length);
  await page.keyboard.press('Control+k');
  await page.getByLabel('Search handbook').fill('paymnt');
  await page.locator('main a[href="#checkout"]').first().click();
  await button('Authorize payment').click();
  await button('Payment Adapter').click();
  await button('Commerce team').click();
  await page.getByText('Correct. Commerce team owns the adapter.').waitFor();
  await button('Reset exercise').click();
  await button('Bookmark').click();
  await page.reload();
  await button('Remove bookmark').waitFor();
  await button('Switch theme').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: dir + '/mobile.png' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1380, height: 940 });
  await button('Switch theme').click();
  await page.pdf({ path: dir + '/checkout.pdf', format: 'A4', printBackground: true });
  await mkdir('output/handbook', { recursive: true });
  await page.goto(file + '?print=book#start');
  await page.waitForFunction(
    (count) => document.querySelectorAll('article').length === count,
    book.articles.length
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => img.decode()));
  });
  await page.pdf({
    path: 'output/handbook/OmniDocs-Handbook-' + book.edition + '.pdf',
    format: 'A4',
    printBackground: true,
    outline: true,
    tagged: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate:
      '<div style="width:100%;margin:0 15mm;font:10px sans-serif;color:#45635b">OmniDocs Handbook　·　' +
      book.edition +
      '<span style="float:right" class="pageNumber"></span></div>',
    margin: { top: '15mm', bottom: '17mm', left: '15mm', right: '15mm' },
  });
  const lab = pathToFileURL(path.resolve('dist/wiki/practice.html')).href;
  const requests = [];
  page.on('request', (req) => {
    if (req.url().startsWith('http')) requests.push(req.url());
  });
  await page.goto(lab + '#first');
  await button('Containers L2').click();
  await button('Edit workspace').click();
  await button('Add item').click();
  await page.getByLabel('Name', { exact: true }).fill('Order Monitor');
  await page.getByLabel('Description', { exact: true }).fill('Observes the order queue.');
  await button('Application / Service').click();
  await page.getByLabel('Technology', { exact: true }).fill('Go');
  await page.getByLabel('Technology', { exact: true }).press('Enter');
  await page.screenshot({ path: dir + '/practice.png' });
  await button('Save to Markdown').click();
  await page.getByText('Order Monitor is now in the practice model.').waitFor();
  await button('Reset lab').click();
  await page.getByText('Open Containers L2.').waitFor();
  await page.reload();
  await page.goto(lab + '#checkout');
  await page.reload();
  await page
    .getByRole('navigation', { name: 'Diagram views' })
    .getByRole('button', { name: 'Checkout process' })
    .click();
  await page.locator('[data-element-id=Authorize]').first().click();
  await page.getByText('Payment Adapter handles this task.', { exact: false }).waitFor();
  assert.deepEqual(requests, []);
  console.log('Both Studio practice tours passed without network requests');
  await page.goto('http://127.0.0.1:' + server.address().port);
  await button('Open handbook').click();
  await page.locator('dialog.wiki-help section h1').first().waitFor();
  await page.screenshot({ path: dir + '/panel.png' });
  await page.keyboard.press('Escape');
  await page.locator('dialog.wiki-help').waitFor({ state: 'hidden' });
  await teamCheck(browser);
  assert.deepEqual(errors, []);
  console.log('Search, practice, bookmarks, theme, mobile, PDF and in-product help passed.');
} finally {
  server.close();
  await browser.close();
}
