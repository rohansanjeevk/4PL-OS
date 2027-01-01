// The public delivery check, late.html (#2160): built as it ships and served with the headers it ships with, as check.spec.ts does for
// the invoice check. One press opens the report on made-up shipments; a visitor's own list is read here, sent nowhere and kept nowhere.
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { checkSite, csv } from './_checksite';

const shots = process.env.SHOTS;
let url = '';
let stop = () => {};
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  test.setTimeout(180_000);
  ({ url, stop } = await checkSite('late'));
});
test.afterAll(() => stop());

interface Seen { requests: { url: string; method: string; body: string }[]; errors: string[] }
async function open(page: Page): Promise<Seen> {
  const seen: Seen = { requests: [], errors: [] };
  page.context().on('request', (r) => seen.requests.push({ url: r.url(), method: r.method(), body: r.postData() ?? '' }));
  page.on('websocket', (w) => seen.requests.push({ url: w.url(), method: 'WEBSOCKET', body: 'socket' }));
  page.on('pageerror', (e) => seen.errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && seen.errors.push(m.text()));
  // a beacon is not always seen as a request
  await page.addInitScript(() => { navigator.sendBeacon = () => { throw new Error('a beacon was sent'); }; });
  await page.goto(url);
  await expect(file(page)).toBeAttached();
  return seen;
}
const file = (p: Page) => p.getByLabel('Shipment list file');
const report = (p: Page) => p.getByTestId('list-report');
const headline = (p: Page) => p.getByTestId('list-headline');
const sample = (p: Page) => p.getByRole('button', { name: 'See a full made-up report' });
const kept = (page: Page) =>
  page.evaluate(async () => ({
    local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }), cookie: document.cookie,
    databases: (await indexedDB.databases()).map((d) => d.name), caches: await caches.keys(), workers: (await navigator.serviceWorker.getRegistrations()).length,
    files: await (async () => { const out: string[] = []; for await (const h of (await navigator.storage.getDirectory() as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(h); return out; })(),
  }));
const NOTHING = { local: '{}', session: '{}', cookie: '', databases: [], caches: [], workers: 0, files: [] };
/** Whether the browser would ask before this page is left. */
const asksToLeave = (page: Page) => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
const OWN = ['LR No,Transporter,From,To,Promised Date,Delivered On,Status', 'ZQX1,Zqxcarrier,Pune,Delhi,03-Nov-2026,03-Nov-2026,Delivered', 'ZQX2,Zqxcarrier,Pune,Delhi,04-Nov-2026,09-Nov-2026,Delivered', 'ZQX3,Zqxcarrier,Pune,Delhi,05-Nov-2026,,'].join('\n');

test('one press opens the report on made-up shipments, marked as made up, and it promises nothing the page does not have', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  await expect(page.getByText('Made up. No real companies.')).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('2 of 6 came after the promised day.')).toBeAttached();
  await expect(sample(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Check your own list' })).toBeInViewport({ ratio: 1 });
  await sample(page).click();
  await expect(headline(page)).toHaveText(/^\d+ of \d+ shipments arrived after the promised day/);
  await expect(headline(page)).toBeInViewport({ ratio: 1 });
  await expect(report(page)).toContainText('Made-up list: every shipment and carrier in it is invented');
  await expect(page.locator('body')).not.toContainText(/warn|tracking update|prospect|NaN|undefined/i);
  await expect(page.getByTestId('list-cannot')).toContainText('A list shows what happened, not why.');
  await expect(page.getByTestId('list-cannot').getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Check your freight invoices/ })).toHaveAttribute('href', '/check');
  await expect(page.getByRole('link', { name: 'Try the whole app, no account needed' })).toHaveAttribute('href', '/?try');
  // another look at it from the top, after it was cleared
  await page.getByRole('button', { name: 'Clear the file' }).click();
  await expect(report(page)).toHaveCount(0);
  await sample(page).click();
  await expect(report(page)).toBeVisible();
  expect(await kept(page)).toEqual(NOTHING);
  expect(seen.errors).toEqual([]);
});

test('a list of one’s own is read here: no request carries it and nothing keeps it', async ({ page }) => {
  const seen = await open(page);
  const total = await page.evaluate(() => performance.getEntriesByType('resource').reduce((a, e) => a + (e as PerformanceResourceTiming).decodedBodySize, 0) / 1024);
  console.log(`first load ${Math.round(total)} KB unpacked`);
  expect(total, 'kilobytes before a file is chosen').toBeLessThan(1_500);
  await sample(page).click();
  await expect(report(page)).toContainText('Sample company');
  await file(page).setInputFiles(csv('zqxlist.csv', OWN));
  await expect(headline(page)).toHaveText('1 of 2 shipments arrived after the promised day.');
  await expect(report(page), 'a real file never stands under the made-up name').not.toContainText(/Sample company|Made-up/);
  await expect(page.getByTestId('list-open')).toContainText('1 shipment has no delivery date');
  await page.getByLabel('Your company', { exact: true }).fill('Zqxcompany');
  await expect(report(page)).toContainText('for Zqxcompany');
  const wait = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Excel' }).click();
  const { read, utils } = await import('xlsx');
  const wb = read(readFileSync(await (await wait).path()), { type: 'buffer' });
  const text = wb.SheetNames.map((x) => utils.sheet_to_csv(wb.Sheets[x])).join(' ');
  expect(text).toContain('ZQX2');
  expect(text).toContain('Days after the promised day');
  expect(text).not.toMatch(/internal use|made-up|warn/i);
  await page.waitForTimeout(1500);
  expect(await kept(page), 'nothing is kept in the browser').toEqual(NOTHING);
  expect(seen.requests.length, 'requests were watched').toBeGreaterThan(3);
  expect(seen.requests.filter((r) => r.method !== 'GET' || r.body), 'no request has a body').toEqual([]);
  expect(seen.requests.filter((r) => /zqx/i.test(decodeURIComponent(r.url))), 'and no address carries a word of the file').toEqual([]);
  expect(seen.requests.filter((r) => /^https?:/.test(r.url) && !r.url.startsWith(new URL(url).origin)).map((r) => r.url), 'nothing outside this site').toEqual([]);
  // another file: the browser asks before it goes, and then it is gone
  await file(page).setInputFiles(csv('zqxagain.csv', OWN));
  await expect(page.getByTestId('list-read')).toContainText('zqxagain.csv');
  let asked = 0;
  page.on('dialog', (d) => { asked++; void d.accept(); });
  await page.reload();
  expect(asked).toBe(1);
  await expect(file(page)).toBeAttached();
  expect(/zqx/i.test(await page.content())).toBe(false);
  expect(await kept(page)).toEqual(NOTHING);
  expect(seen.errors).toEqual([]);
});

test('leaving is asked about only with a file of one’s own, and not once the report is saved', async ({ page }) => {
  const seen = await open(page);
  await page.evaluate(() => { window.print = () => window.dispatchEvent(new Event('afterprint')); });
  expect(await asksToLeave(page), 'nothing opened').toBe(false);
  await sample(page).click();
  await expect(report(page)).toBeVisible();
  expect(await asksToLeave(page), 'the made-up report').toBe(false);
  const choose = async (name: string) => {
    await file(page).setInputFiles(csv(name, OWN));
    await expect(page.getByTestId('list-read')).toContainText(name);
  };
  await choose('mine.csv');
  expect(await asksToLeave(page), 'a file of one’s own').toBe(true);
  await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Excel' }).click()]);
  await expect.poll(() => asksToLeave(page), 'downloaded').toBe(false);
  await choose('again.csv');
  expect(await asksToLeave(page), 'another file').toBe(true);
  await page.getByRole('button', { name: 'Print or save as PDF' }).click();
  await expect.poll(() => asksToLeave(page), 'printed').toBe(false);
  await page.getByRole('button', { name: 'Clear the file' }).click();
  expect(await asksToLeave(page), 'cleared').toBe(false);
  expect(seen.errors).toEqual([]);
});

test('the made-up report does not replace a list of one’s own without asking', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  const ask = page.getByTestId('own-open');
  await file(page).setInputFiles(csv('mine.csv', OWN));
  await expect(headline(page)).toHaveText('1 of 2 shipments arrived after the promised day.');
  await sample(page).click();
  await expect(ask).toContainText('Your own list is open. Open the made-up one instead?');
  await expect(ask).toBeFocused();
  await expect(ask).toBeInViewport({ ratio: 1 });
  await expect(headline(page), 'still their own').toHaveText('1 of 2 shipments arrived after the promised day.');
  if (shots) await page.screenshot({ path: `${shots}/ask-390.png` });
  await ask.getByRole('button', { name: 'Keep my list' }).click();
  await expect(ask).toHaveCount(0);
  await expect(file(page), 'the focus is not lost with the question').toBeFocused();
  await expect(page.getByTestId('list-read')).toContainText('mine.csv');
  await expect(page.locator('body')).not.toContainText('Made-up list:');
  // asked again at the next press, and gone with a new file
  await sample(page).click();
  await expect(ask).toBeFocused();
  await file(page).setInputFiles(csv('next.csv', OWN));
  await expect(page.getByTestId('list-read')).toContainText('next.csv');
  await expect(ask).toHaveCount(0);
  await sample(page).click();
  await ask.getByRole('button', { name: 'Open the made-up list' }).click();
  await expect(report(page)).toContainText('Made-up list: every shipment');
  await expect(ask).toHaveCount(0);
  // the made-up list itself is opened again without a question
  await sample(page).click();
  await expect(report(page)).toBeVisible();
  await expect(ask).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

/** Tab until a control with this name has the focus. */
async function tabTo(page: Page, name: RegExp) {
  for (let i = 0; i < 60; i++) {
    const at = await page.evaluate(() => { const e = document.activeElement; return e && /^(A|BUTTON|INPUT|SUMMARY)$/.test(e.tagName) ? (e.getAttribute('aria-label') ?? e.textContent ?? '') : ''; });
    if (name.test(at)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`no control named ${name} was reached with Tab`);
}
test('by keyboard, and at both widths in light and dark', async ({ page }) => {
  test.setTimeout(120_000);
  const seen = await open(page);
  await tabTo(page, /^Check your own list$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Check your own list' })).toBeInViewport();
  await tabTo(page, /^Shipment list file$/);
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(csv('doubt.csv', 'Ref,ETA,Delivered on\nA,2026-11-03,2026-11-09\nB,2026-11-04,2026-11-04'));
  // a question comes to the person, with no figure before it is answered
  await expect(page.getByTestId('list-questions')).toBeFocused();
  await expect(report(page)).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('list-questions').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  if (shots) await page.screenshot({ path: `${shots}/question-390.png` });
  await tabTo(page, /^Yes, as first promised$/);
  await page.keyboard.press('Enter');
  await expect(headline(page)).toHaveText('1 of 2 shipments arrived after the promised day.');
  await sample(page).click();
  await expect(page.getByTestId('own-open')).toBeFocused();
  await tabTo(page, /^Open the made-up list$/);
  await page.keyboard.press('Enter');
  await expect(report(page)).toContainText('Made-up list');
  for (const [w, h] of [[1440, 1000], [390, 844]] as const)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(300);
      const wide = await page.getByTestId('late-page').evaluate((e) => ({ over: e.scrollWidth - e.clientWidth, by: [...e.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > innerWidth + 1).slice(0, 4).map((x) => `${x.tagName} ${x.className}`) }));
      expect.soft(wide, `${w} ${colorScheme}: nothing runs off the side`).toEqual({ over: 0, by: [] });
      if (!shots) continue;
      for (const [part, at] of [['top', page.getByTestId('late-page').locator('> *').first()], ['own', page.getByRole('heading', { name: 'Check your own list' })], ['report', report(page)], ['days', page.getByTestId('list-days')], ['carriers', report(page).getByRole('table', { name: 'By carrier' })], ['cannot', page.getByTestId('list-cannot')], ['foot', page.getByRole('heading', { name: /Questions/ })]] as const) {
        await at.evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await page.waitForTimeout(150);
        await page.screenshot({ path: `${shots}/${part}-${colorScheme}-${w}.png` });
      }
    }
  expect(seen.errors).toEqual([]);
});

test('the whole report prints, and nothing but the report', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => {}; });
  await open(page);
  await sample(page).click();
  await page.getByRole('button', { name: 'Print or save as PDF' }).click();
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data: new Uint8Array(await page.pdf({ format: 'A4' })) }).promise;
  let text = '';
  for (let i = 1; i <= doc.numPages; i++) text += `${(await (await doc.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' ')} `;
  text = text.replace(/\s+/g, ' ');
  for (const part of ['Made-up list', 'By carrier', 'Each late shipment', 'read in the browser and not stored']) expect(text, `the print has "${part}"`).toContain(part);
  expect(text).not.toMatch(/Stuck\?|Try the whole app|Which shipments came late|Email this link|Download Excel/);
});
