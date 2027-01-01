// The public delivery check, late.html (#2160): built as it ships and served with the headers it ships with, as check.spec.ts does for
// the invoice check. One press opens the report on made-up shipments; a visitor's own list is read here, sent nowhere and kept nowhere.
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { book, checkSite, csv, NO_READER } from './_checksite';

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

test('with no delivery date in the list, the day it was sent gives no figure', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  const NO_DATE = 'If your list has no delivery date, it can’t show what came late.';
  const rows = Array.from({ length: 50 }, (_, i) => `S${i},Zqxcarrier,2026-11-${String(1 + (i % 20)).padStart(2, '0')},2026-11-${String(5 + (i % 20)).padStart(2, '0')}`);
  await file(page).setInputFiles(csv('sent.csv', ['Shipment,Carrier,Dispatch Date,Promised date', ...rows].join('\n')));
  await expect(page.getByTestId('list-columns')).toContainText(NO_DATE);
  if (shots) await page.screenshot({ path: `${shots}/nodate-390.png` });
  await page.getByLabel('Column for Actual delivery date').selectOption('Dispatch Date');
  const ask = page.getByTestId('ask-arrived');
  await expect(ask).toContainText('“Dispatch Date” sounds like the day a shipment was booked, picked up or sent, not the day it arrived.');
  await expect(report(page)).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/sent-390.png` });
  await ask.getByRole('button', { name: 'No', exact: true }).click();
  await expect(ask).toContainText(`no late figure is shown. Choose the column with the delivery date, if the file has one. ${NO_DATE}`);
  await expect(report(page)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('arrived after the promised day.');
  await page.getByText('Change a column').click();
  await expect(page.getByTestId('late-page').getByText(NO_DATE, { exact: true })).toBeVisible();
  await ask.getByRole('button', { name: 'Yes, the day it was delivered' }).click();
  await expect(headline(page)).toHaveText('None of the 50 shipments arrived after the promised day.');
  // one column for both days
  await page.getByLabel('Column for Promised delivery date').selectOption('Dispatch Date');
  await expect(page.getByTestId('list-questions')).toContainText('“Dispatch Date” is chosen for both the promised and the delivery date, so nothing could look late.');
  await expect(report(page)).toHaveCount(0);
  // a heading that holds both is the delivery date, with no question
  await file(page).setInputFiles(csv('both.csv', 'Shipment,Promised date,Dispatched / delivered on\nA,2026-11-03,2026-11-09\nB,2026-11-04,2026-11-04'));
  const col = page.getByLabel('Column for Actual delivery date');
  if (!(await col.inputValue())) await col.selectOption('Dispatched / delivered on');
  await expect(headline(page)).toHaveText('1 of 2 shipments arrived after the promised day.');
  await expect(ask).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test('with no promised date in the list, the day it was sent calls nobody late', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  await file(page).setInputFiles(csv('sent.csv', 'Shipment,Carrier,Dispatch Date,Delivered on\nA,Zqxcarrier,2026-11-03,2026-11-06\nB,Zqxcarrier,2026-11-04,2026-11-09'));
  await page.getByLabel('Column for Promised delivery date').selectOption('Dispatch Date');
  const ask = page.getByTestId('ask-due');
  await expect(ask).toContainText('“Dispatch Date” sounds like the day a shipment was booked, picked up or sent, not the day it was promised.');
  await expect(report(page)).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/due-390.png` });
  await ask.getByRole('button', { name: 'Not sure' }).click();
  await expect(ask).toContainText('If your list has no promised date, it can’t show what came late.');
  await expect(report(page)).toHaveCount(0);
  await ask.getByRole('button', { name: 'Yes, the promised day' }).click();
  await expect(headline(page)).toHaveText('2 of 2 shipments arrived after the promised day.');
  expect(seen.errors).toEqual([]);
});

test('with the connection gone, the Excel button says the file was not made, and makes it once it is back', async ({ page, context }) => {
  await open(page);
  await file(page).setInputFiles(csv('mine.csv', OWN));
  await expect(report(page)).toBeVisible();
  const button = page.getByRole('button', { name: 'Download Excel' });
  await context.setOffline(true);
  await button.click();
  const said = page.getByText('The Excel file could not be made. Check your connection and press it again.');
  await expect(said).toBeVisible();
  expect(await asksToLeave(page), 'nothing was saved').toBe(true);
  if (shots) await page.screenshot({ path: `${shots}/noexcel.png` });
  await context.setOffline(false);
  const [d] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(d.suggestedFilename()).toMatch(/\.xlsx$/);
  await expect(said).toHaveCount(0);
});

test('with the connection gone, the Excel reader is named and not the file, and the same file is read once it is back', async ({ page, context }) => {
  await open(page);
  const mine = await book('mine.xlsx', OWN.split('\n').map((x) => x.split(',')));
  await context.setOffline(true);
  await file(page).setInputFiles(mine);
  await expect(page.getByRole('alert')).toHaveText(NO_READER);
  await context.setOffline(false);
  await file(page).setInputFiles(mine);
  await expect(headline(page)).toHaveText('1 of 2 shipments arrived after the promised day.');
  await expect(page.getByText(NO_READER)).toHaveCount(0);
  // a file that is no workbook is still the file's fault
  await file(page).setInputFiles({ name: 'broken.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\u0003\u0004 not a workbook') });
  await expect(page.getByRole('alert')).toContainText('This file could not be read.');
});

test('on a phone, the way to the computer is offered before the check and again after the report', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const seen = await open(page);
  const ways = page.getByTestId('to-computer');
  await expect(ways).toHaveCount(1);
  await sample(page).click();
  await expect(ways).toHaveCount(2);
  for (const i of [0, 1]) {
    await expect(ways.nth(i).getByRole('link', { name: 'Email this link to myself' })).toHaveAttribute('href', /^mailto:\?subject=.*4pl-os\.pages\.dev%2Flate/);
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await ways.nth(i).getByRole('button', { name: 'Copy the link' }).click();
    await expect(ways.nth(i).getByRole('status')).toHaveText('Link copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://4pl-os.pages.dev/late');
  }
  const [end, last] = [(await ways.nth(1).boundingBox())!, (await report(page).boundingBox())!];
  expect(end.y, 'under the report').toBeGreaterThanOrEqual(last.y + last.height);
  if (shots) await ways.nth(1).scrollIntoViewIfNeeded().then(() => page.screenshot({ path: `${shots}/after-390.png` }));
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); });
  await ways.nth(1).getByRole('button', { name: 'Copy the link' }).click();
  await expect(ways.nth(1).getByRole('status')).toHaveText('The link could not be copied. It is 4pl-os.pages.dev/late');
  // on a computer there is nothing to take anywhere
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(ways.filter({ visible: true })).toHaveCount(0);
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
