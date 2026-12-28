// The public invoice check, check.html (#1621): built as it ships and served with the headers it ships with. The made-up company
// is one press from its report; a visitor's own files are checked here, and no request carries them, nothing keeps them.
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import type { AddressInfo } from 'node:net';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { build, type Plugin } from 'vite';
import { contentSecurityPolicy } from '../../scripts/security-headers.mjs';
import { ARTIFACT_DIR } from './fixtures';

const shots = process.env.SHOTS;
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
let dir = '';
let url = '';
let stop = () => {};
/**
 * The readers and audit with what #1628 adds to them, by the agreed names, put on by a word in the file. For the page alone, until
 * that work is in; then these tests read real files instead.
 */
const standIn: Plugin = {
  name: 'stand-in-for-1628',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/kernel/prospect.ts')) return;
    for (const f of ['readProspectInvoices', 'readProspectRates', 'auditProspect']) {
      if (!code.includes(`export function ${f}(`)) throw new Error(`${f} is not where the stand-in expects it`);
      code = code.replace(`export function ${f}(`, `function ${f}Real(`);
    }
    return `${code}
export function readProspectInvoices(rows, m) {
  const r = readProspectInvoicesReal(rows, m);
  const all = JSON.stringify(rows);
  if (m.charge === 'Vehicle') { const why = '“Vehicle” holds 32 FT MXL and 20 FT, which are not charges.'; return { ...r, refused: { column: 'Vehicle', field: 'charge', why }, errors: [{ row: 1, msg: why }, ...r.errors] }; }
  if (all.includes('REGISTER')) return { ...r, readAs: { bills: 3, chargesEach: 4, charges: ['Freight', 'Loading', 'Unloading', 'Toll'], tax: ['GST'], leftOut: ['Remarks'], total: 'Net payable' } };
  return r;
}
export function readProspectRates(rows, m) { const r = readProspectRatesReal(rows, m); return JSON.stringify(rows).includes('FREIGHTONLY') ? { ...r, askListsAll: true } : r; }
export function auditProspect(pack, now) {
  const r = auditProspectReal(pack, now);
  if (pack.lines.some((l) => l.charge === 'HELD')) return { ...r, findings: [], byKind: [], recoverableInr: 0, billedInr: 0, held: { cause: 'Every amount came out as something to ask about, so the Amount column is probably the bill total.', fix: 'Open “Columns” and choose the column that holds the freight.' }, queries: [{ id: 'q', kind: 'sent-twice', carrier: 'Zqxroad', invoice: 'ZQX/2', date: now, ref: '', ccy: 'INR', amount: 20000, amountInr: 20000, why: 'Sent on 6 Dec and again on 9 Dec' }] };
  return { ...r, assumptions: [...r.assumptions, 'listsAll: ' + pack.listsAll] };
}`;
  },
};
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  test.setTimeout(180_000);
  dir = mkdtempSync(join(tmpdir(), 'check-'));
  const make = (out: string, plugins: Plugin[] = []) => build({ plugins, logLevel: 'error', publicDir: false, build: { outDir: join(dir, out), emptyOutDir: true, rollupOptions: { input: { check: join(process.cwd(), 'check.html') } } } });
  await make('real');
  await make('standin', [standIn]);
  const csp = contentSecurityPolicy(undefined, undefined).replace(/;\s*upgrade-insecure-requests/, '');
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
    // each build has its own hashed files, so both can be served from one address
    const built = (name: string) => [join(dir, 'real', name), join(dir, 'standin', name)].find((f) => existsSync(f)) ?? join(dir, 'real', name);
    // the PDF and scan readers are copied beside the pages by scripts/vendor.mjs; the bundle under test has the same copy
    const file = path === '/check' ? join(dir, 'real/check.html') : path === '/check-standin' ? join(dir, 'standin/check.html') : path.startsWith('/vendor/') ? join(ARTIFACT_DIR, path) : path === '/favicon.svg' ? 'public/favicon.svg' : built(path);
    if (path.includes('..') || !existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-security-policy': csp, 'referrer-policy': 'no-referrer' }).end(readFileSync(file));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/check`;
  stop = () => (server.closeAllConnections(), void server.close());
});
test.afterAll(() => {
  stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

interface Seen { requests: { url: string; method: string; body: string }[]; errors: string[] }
/** Every request, with what it carries, and every error or blocked thing. */
async function open(page: Page, at = url): Promise<Seen> {
  const seen: Seen = { requests: [], errors: [] };
  page.context().on('request', (r) => seen.requests.push({ url: r.url(), method: r.method(), body: r.postData() ?? '' }));
  page.on('websocket', (w) => seen.requests.push({ url: w.url(), method: 'WEBSOCKET', body: 'socket' }));
  page.on('pageerror', (e) => seen.errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && seen.errors.push(m.text()));
  // a beacon is not always seen as a request
  await page.addInitScript(() => { navigator.sendBeacon = () => { throw new Error('a beacon was sent'); }; });
  await page.goto(at);
  await expect(page.getByRole('heading', { name: 'Check your own invoices' })).toBeVisible();
  return seen;
}
const report = (page: Page) => page.getByTestId('prospect-report');
const step = (page: Page, n: number) => page.locator(`[data-step="${n}"] h3 button`);
const run = (page: Page) => page.getByRole('button', { name: /^(Check my invoices|Check again)$/ });
/** What the browser keeps for this address: names of everything, and all of its text. */
const kept = (page: Page) =>
  page.evaluate(async () => ({
    local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }), cookie: document.cookie,
    databases: (await indexedDB.databases()).map((d) => d.name), caches: await caches.keys(), workers: (await navigator.serviceWorker.getRegistrations()).length,
    files: await (async () => { const out: string[] = []; for await (const h of (await navigator.storage.getDirectory() as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(h); return out; })(),
  }));
const NOTHING = { local: '{}', session: '{}', cookie: '', databases: [], caches: [], workers: 0, files: [] };

const INVOICES = [
  'Bill No,Transporter,Bill Date,LR No,From,To,Vehicle Type,Particulars,Amount,Currency',
  'ZQX/1,Zqxroad Carriers Pvt Ltd,05-Dec-2026,ZQXLR1,Pune,Chakan,32 ft MXL,Freight,"24,800",Rs.',
  'ZQX/2,Zqxroad Carriers Pvt Ltd,06-Dec-2026,ZQXLR2,Pune,Chakan,32 ft MXL,Freight,"20,000",Rs.',
  'ZQX/3,Zqxroad Carriers Pvt Ltd,09-Dec-2026,ZQXLR2,Pune,Chakan,32 ft MXL,Freight,"20,000",Rs.',
].join('\n');
const RATES = ['Carrier,Origin,Destination,Per,Equipment,Rate,Currency', 'Zqxroad Carriers,Pune,Chakan,trip,32 ft MXL,20000,INR'].join('\n');
const csv = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });

test('the answer, then one press, shows the made-up company’s report, marked as made up', async ({ page }) => {
  const seen = await open(page);
  expect(await page.title()).toContain('Check your freight invoices');
  await page.getByRole('button', { name: 'Show me' }).click();
  await page.getByRole('button', { name: /six months of made-up/ }).click();
  await expect(report(page)).toBeVisible({ timeout: 30_000 });
  await expect(report(page)).toContainText('Sample data: every carrier, invoice and rate here is made up');
  await expect(page.getByTestId('prospect-headline')).toContainText(/^₹[\d,]+ to ask about, out of ₹[\d,]+ billed, compared with the rates you gave\.$/);
  await expect(report(page)).toBeInViewport();
  await expect(report(page)).toContainText('Demurrage: a charge for leaving a container at the port after the free days.');
  await expect(report(page)).not.toContainText(/\bequipment\b|milestone|recoverabl|recovery|the contract/i);
  // the ways to be billed twice are told apart, and a count of lines has no percentage beside it
  for (const t of ['Invoice sent twice', 'Line billed twice', 'Billed on two invoices']) await expect(report(page)).toContainText(t);
  await expect(report(page)).toContainText(/\d+ of \d+ ?lines have something to ask about/);
  await expect(report(page)).not.toContainText(/likely range|\d%\s*\(/);
  await expect(report(page).getByRole('heading', { name: 'What this can’t tell you' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What this can’t tell you' })).toHaveCount(1);
  await expect(page.locator('body')).not.toContainText(/prospect/i);
  await expect(page.getByRole('link', { name: 'Try the whole app, no account needed' })).toHaveAttribute('href', '/?try');
  await expect(page.getByRole('link', { name: 'rohan@mail.ceo-dashboards.com' })).toHaveAttribute('href', /^mailto:rohan@mail\.ceo-dashboards\.com/);
  await expect(page.getByRole('region', { name: 'What to do next' }).getByRole('listitem')).toHaveText([/Look at the evidence/, /Ask the carrier/, /Print or save/]);
  await expect(page.getByRole('region', { name: 'What to do next' })).toContainText('a question to raise, not proof of an overcharge');
  // a visitor's own file never stands beside the made-up company's rates
  await step(page, 1).click();
  await page.getByLabel('Carrier invoices file').setInputFiles(csv('own.csv', INVOICES));
  await expect(page.getByTestId('understood-1')).toContainText('3 invoices from 1 carrier, December 2026, with 3 lines.');
  await expect(page.getByTestId('understood-2')).toHaveCount(0);
  await expect(step(page, 2)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('body')).not.toContainText('Kaveri');
  expect(seen.errors).toEqual([]);
});

test('own files are checked here: no request carries them and nothing keeps them', async ({ page }) => {
  const seen = await open(page);
  // the readers for PDFs, scans and workbooks have not been asked for
  const loaded = () => seen.requests.filter((r) => /\/vendor\/|prospectpdf|docscan|ProspectPdf|RatesPdf/i.test(r.url)).map((r) => r.url);
  await expect(step(page, 1)).toHaveAttribute('aria-expanded', 'true');
  await expect(step(page, 2)).toBeDisabled();
  await expect(step(page, 3)).toBeDisabled();
  expect(loaded()).toEqual([]);
  // before anything is chosen: the page, the opening and the check, and not the spreadsheet reader, which alone is over 400 KB
  const kb = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e as PerformanceResourceTiming).map((e) => [e.name.split('/').pop()!, Math.round(e.decodedBodySize / 1024)] as const));
  const total = kb.reduce((a, [, n]) => a + n, 0);
  console.log(`first load ${total} KB unpacked: ${kb.map(([n, k]) => `${n} ${k}`).join(', ')}`);
  expect(total, 'kilobytes before a file is chosen').toBeLessThan(1_500);
  await page.getByLabel('Carrier invoices file').setInputFiles(csv('zqxfile.csv', INVOICES));
  await expect(page.getByTestId('understood-1')).toContainText('3 invoices from 1 carrier, December 2026, with 3 lines.');
  await expect(step(page, 2)).toHaveAttribute('aria-expanded', 'true');

  // on the invoices alone: what is billed twice is found, and it says no price was compared
  await page.getByRole('button', { name: 'I don’t have my rates to hand' }).click();
  await expect(page.getByTestId('understood-2')).toContainText('Going on without agreed rates. Prices will not be compared.');
  await page.getByLabel('Your company’s name').fill('Zqxcompany');
  await run(page).click();
  await expect(page.getByTestId('prospect-headline')).toContainText('No agreed rates were given');
  await expect(report(page)).toContainText(/₹[\d,]+ was not checked\./);
  await expect(report(page).getByRole('table', { name: 'Findings' })).toContainText('ZQXLR2');
  await expect(report(page).getByRole('table', { name: 'Findings' })).not.toContainText('ZQXLR1');
  await expect(report(page).getByRole('table', { name: 'Not checked' })).toContainText('No rate card for the carrier and lane');

  // with the agreed rates, the price too: back to the second step
  await step(page, 2).click();
  await page.getByLabel('Rate cards and contracts file').setInputFiles(csv('zqxrates.csv', RATES));
  await expect(report(page)).toHaveCount(0);
  await expect(page.getByTestId('understood-2')).toContainText('1 rate from 1 carrier, for 1 route.');
  await run(page).click();
  await expect(page.getByTestId('prospect-headline')).toContainText('compared with the rates you gave');
  await expect(report(page).getByRole('table', { name: 'Findings' })).toContainText('ZQXLR1');
  await expect(report(page)).toContainText('Zqxcompany');
  await page.waitForTimeout(1500);

  expect(await kept(page), 'nothing is kept in the browser').toEqual(NOTHING);
  expect(seen.requests.length, 'requests were watched').toBeGreaterThan(3);
  expect(seen.requests.filter((r) => r.method !== 'GET' || r.body), 'no request has a body').toEqual([]);
  expect(seen.requests.filter((r) => /zqx/i.test(decodeURIComponent(r.url))), 'and no address carries a word of the files').toEqual([]);
  expect(seen.requests.filter((r) => /^https?:/.test(r.url) && !r.url.startsWith(new URL(url).origin)).map((r) => r.url), 'nothing outside this site').toEqual([]);
  expect(loaded()).toEqual([]);

  // the browser asks before it goes, and then it is gone
  let asked = 0;
  page.on('dialog', (d) => { asked++; void d.accept(); });
  await page.reload();
  expect(asked).toBe(1);
  await expect(page.getByRole('heading', { name: 'Check your own invoices' })).toBeVisible();
  await expect(step(page, 1)).toHaveAttribute('aria-expanded', 'true');
  expect(/zqx/i.test(await page.content())).toBe(false);
  expect(await kept(page)).toEqual(NOTHING);
  expect(seen.errors).toEqual([]);
});

test('a PDF brings its reader only when it is chosen, under the same policy', async ({ page }) => {
  test.setTimeout(120_000);
  const { samplePdfInvoices } = await import('../../src/kernel/prospectpdfsample');
  const pdf = samplePdfInvoices(Date.UTC(2026, 11, 20))[0];
  const seen = await open(page);
  await page.getByLabel('Carrier invoices file').setInputFiles({ name: 'zqx.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.bytes) });
  await expect(page.getByRole('button', { name: /^Confirm [1-9]/ })).toBeVisible({ timeout: 60_000 });
  expect(seen.requests.some((r) => /vendor\/pdfjs/.test(r.url))).toBe(true);
  expect(seen.requests.some((r) => /tesseract/.test(r.url)), 'the scan reader stays away: this PDF has its text').toBe(false);
  expect(seen.requests.filter((r) => r.method !== 'GET' || r.body)).toEqual([]);
  expect(await kept(page)).toEqual(NOTHING);
  await page.getByRole('button', { name: /^Confirm [1-9]/ }).click();
  await expect(page.getByTestId('understood-1')).toContainText(/^1 invoice from 1 carrier/);
  await expect(step(page, 2)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('body')).not.toContainText(/prospect/i);
  expect(seen.errors).toEqual([]);
});

test('many PDFs on a phone: only what is in doubt is shown, and the confirm button stays in reach', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const { samplePdfInvoices } = await import('../../src/kernel/prospectpdfsample');
  const pdfs = samplePdfInvoices(Date.UTC(2026, 11, 20)).slice(0, 14).map((x) => ({ name: x.name, mimeType: 'application/pdf', buffer: Buffer.from(x.bytes) }));
  const seen = await open(page);
  await page.getByLabel('Carrier invoices file').setInputFiles(pdfs);
  const review = page.getByRole('region', { name: 'Check the PDF invoices' });
  const confirm = review.getByRole('button', { name: /^Confirm \d+ rows$/ });
  await expect(confirm).toBeVisible({ timeout: 120_000 });
  // at the top of the list, with nothing scrolled: the button and its count are on the screen, above the help bar
  await review.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await expect(confirm).toBeInViewport({ ratio: 1 });
  const [bar, help] = [(await review.getByTestId('review-bar').boundingBox())!, (await page.getByRole('complementary', { name: 'Help' }).boundingBox())!];
  expect(bar.y + bar.height, 'the two bars do not cover each other').toBeLessThanOrEqual(help.y + 1);
  const doubt = review.getByTestId('pdf-doubt');
  await expect(doubt).toContainText(/a look|Nothing was in doubt/);
  const short = await review.evaluate((e) => e.scrollHeight);
  if (shots) await page.screenshot({ path: `${shots}/pdf-doubt-390.png` });
  await doubt.getByRole('button', { name: /^Show every row/ }).click();
  await expect(doubt).toContainText('rows are shown');
  const long = await review.evaluate((e) => e.scrollHeight);
  console.log(`the review is ${short} px long, and ${long} px with every row`);
  expect(short).toBeLessThan(long / 2);
  await doubt.getByRole('button', { name: 'Show only what needs a look' }).click();
  if (await confirm.isEnabled()) {
    await confirm.click();
    await expect(page.getByTestId('understood-1')).toContainText(/invoices from \d carriers?/);
  }
  expect(seen.errors).toEqual([]);
});

test('the blank sheets: filled in, they need no matching, and their examples are left out', async ({ page }) => {
  const seen = await open(page);
  const { read, utils, write } = await import('xlsx');
  /** The sheet as downloaded, with rows a person adds under the examples. */
  const fill = async (button: string, rows: string[][]) => {
    const wait = page.waitForEvent('download');
    await page.getByRole('button', { name: button }).click();
    const d = await wait;
    const wb = read(readFileSync(await d.path()), { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const cells = utils.sheet_to_json<string[]>(ws, { header: 1 });
    expect(cells.slice(1).map((r) => r[0]).join(), 'two rows, both marked as examples').toMatch(/^EXAMPLE \d,EXAMPLE \d$/);
    utils.sheet_add_aoa(ws, rows, { origin: -1 });
    return { name: d.suggestedFilename(), mimeType: 'application/octet-stream', buffer: write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer };
  };
  await page.getByLabel('Carrier invoices file').setInputFiles(await fill('No list of your own? Fill in our blank invoice sheet', [
    ['K/1', 'Konkan Roadways', '07 Oct 2026', 'LR7', 'Pune', 'Delhi', 'Freight', '52000', 'INR', '32 ft MXL', '52000'],
    ['K/2', 'Konkan Roadways', 'soon', 'LR8', 'Pune', 'Delhi', 'Freight', '45000', 'INR', '32 ft MXL', '45000'],
  ]));
  const first = page.getByTestId('understood-1');
  await expect(first).toContainText('1 invoice from 1 carrier, October 2026, with 1 line.');
  await expect(first).toContainText('1 row left out: unreadable date (row 5).');
  await expect(first).toContainText('2 example rows of the blank sheet left out.');
  await page.getByLabel('Rate cards and contracts file').setInputFiles(await fill('Rates only in emails? Copy them into our blank rate sheet', [['Konkan Roadways', 'Pune', 'Delhi', '45000', 'Freight', 'trip', '32 ft MXL', 'INR', '01 Apr 2026', '31 Mar 2027']]));
  await expect(page.getByTestId('understood-2')).toContainText('1 rate from 1 carrier, for 1 route.');
  await run(page).click();
  await expect(page.getByTestId('prospect-headline')).toContainText('₹7,000 to ask about, out of ₹52,000 billed');
  await expect(report(page)).not.toContainText('Sample Roadways');
  expect(seen.requests.filter((r) => r.method !== 'GET' || r.body)).toEqual([]);
  expect(seen.errors).toEqual([]);
});

/** Tab until a control with this name has the focus. */
async function tabTo(page: Page, name: RegExp) {
  for (let i = 0; i < 80; i++) {
    const at = await page.evaluate(() => { const e = document.activeElement; return e && e !== document.body && /^(A|BUTTON|INPUT|SUMMARY)$/.test(e.tagName) ? (e.getAttribute('aria-label') ?? e.textContent ?? '') : ''; });
    if (name.test(at)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`no control named ${name} was reached with Tab`);
}
const PARTS = async (page: Page, name: string) => {
  if (!shots) return;
  for (const [w, h] of [[1440, 1000], [390, 844]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${shots}/${name}-${w}.png` });
  }
};
test('what the readers say of a file: a register read back, a column refused in its place, a question on the rates, a held result', async ({ page }) => {
  const seen = await open(page, `${url}-standin`);
  const file = page.getByLabel('Carrier invoices file');
  const parts = async (name: string, at: Locator) => {
    if (!shots) return;
    for (const w of [1440, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      await at.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${shots}/${name}-${w}.png` });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  };
  // a column that cannot be the charge: said once, beside the column, and the step stays open
  const odd = INVOICES.replace('Vehicle Type,Particulars', 'Vehicle,Line text');
  await file.setInputFiles(csv('odd.csv', odd));
  const col = page.getByLabel('Column for Charge');
  await col.selectOption('Vehicle');
  const refused = page.getByTestId('refused-invoices');
  await expect(refused).toHaveText('“Vehicle” holds 32 FT MXL and 20 FT, which are not charges. Choose another column for Charge, below.');
  await expect(page.getByText('32 FT MXL and 20 FT')).toHaveCount(1);
  await expect(col).toHaveAttribute('aria-invalid', 'true');
  await expect(col).toBeVisible();
  await expect(step(page, 1)).toHaveAttribute('aria-expanded', 'true');
  await expect(step(page, 2)).toBeDisabled();
  await parts('refused', refused);
  await col.selectOption('Line text');
  await expect(refused).toHaveCount(0);
  await expect(step(page, 2)).toHaveAttribute('aria-expanded', 'true');

  // a register, as it was read
  await step(page, 1).click();
  await file.setInputFiles(csv('register.csv', INVOICES.replaceAll('ZQXLR1', 'REGISTER')));
  await expect(page.getByTestId('understood-1')).toContainText('Read as: 3 bills, 4 charges each.');
  await expect(page.getByTestId('understood-1')).toContainText('Left out: Remarks');
  await parts('read-as', page.getByTestId('read-as'));

  // rates with freight only: the next step waits for an answer, and the audit is given it
  await page.getByLabel('Rate cards and contracts file').setInputFiles(csv('rates.csv', `${RATES}\nFREIGHTONLY,Pune,Nashik,trip,32 ft MXL,9000,INR`));
  const ask = page.getByTestId('lists-all');
  await expect(ask).toContainText('Does this file list every charge you agreed?');
  await expect(step(page, 3)).toBeDisabled();
  await parts('lists-all', ask);
  await ask.getByRole('button', { name: 'Not sure' }).click();
  await expect(step(page, 3)).toHaveAttribute('aria-expanded', 'true');
  await run(page).click();
  await expect(report(page)).toContainText('listsAll: unsure');
  // another answer clears the report it did not make
  await step(page, 2).click();
  await expect(ask.getByRole('button', { name: 'Not sure' })).toHaveAttribute('aria-pressed', 'true');
  await ask.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(report(page)).toHaveCount(0);

  // a result that cannot be right: the cause, no figure, nothing to print or save, and the bill sent twice with no amount
  await step(page, 1).click();
  await file.setInputFiles(csv('held.csv', INVOICES.replaceAll('Freight', 'HELD')));
  await run(page).click();
  const held = page.getByTestId('check-held');
  await expect(held).toContainText('This doesn’t look right yet');
  await expect(held).toContainText('probably the bill total');
  await expect(held.getByRole('list', { name: 'Bills that look sent twice' })).toContainText('Zqxroad, ZQX/2. Sent on 6 Dec and again on 9 Dec.');
  await expect(held).not.toContainText('₹');
  await expect(report(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Print|Download Excel/ })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'What to do next' })).toHaveCount(0);
  await parts('held', held);
  expect(seen.errors).toEqual([]);
});

test('all three steps with the keyboard alone, on a phone’s width', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  const choose = async (label: RegExp, file: ReturnType<typeof csv>) => {
    await tabTo(page, label);
    const wait = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await wait).setFiles(file);
  };
  const focused = () => page.evaluate(() => document.activeElement?.closest('[data-step]')?.getAttribute('data-step') ?? null);
  await step(page, 1).evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await PARTS(page, 'step-1');
  await page.setViewportSize({ width: 390, height: 844 });
  // from a phone, the link goes to the person's own mail app, with nobody filled in
  const mail = page.getByRole('link', { name: 'Email this link to myself' });
  await expect(mail).toHaveAttribute('href', /^mailto:\?subject=.*body=.*4pl-os\.pages\.dev%2Fcheck/);
  await choose(/^Carrier invoices file$/, csv('mine.csv', INVOICES));
  await expect.poll(focused, { message: 'the focus moves to the second step' }).toBe('2');
  await step(page, 1).evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await PARTS(page, 'step-2');
  await page.setViewportSize({ width: 390, height: 844 });
  await choose(/^Rate cards and contracts file$/, csv('rates.csv', RATES));
  await expect.poll(focused).toBe('3');
  await step(page, 1).evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await PARTS(page, 'step-3');
  await page.setViewportSize({ width: 390, height: 844 });
  await tabTo(page, /^Check my invoices$/);
  await page.keyboard.press('Enter');
  await expect(report(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.querySelector('[data-testid="prospect-report"]')), { message: 'the focus moves to the result' }).toBe(true);
  await page.waitForTimeout(600);
  await PARTS(page, 'step-4-result');
  await page.setViewportSize({ width: 390, height: 844 });
  await tabTo(page, /^Print or save as PDF$/);
  // the evidence is on the screen, not off its side
  const cards = page.getByRole('list', { name: 'Findings, one by one' });
  await expect(cards.getByRole('listitem')).toHaveCount(2);
  await expect(cards).toContainText('Already billed on invoice ZQX/2');
  await expect(report(page).getByRole('table', { name: 'Findings' })).toBeHidden();
  // help is always in reach, and gives no phone number
  const help = page.getByRole('complementary', { name: 'Help' });
  await expect(help.getByRole('link', { name: 'Stuck? Write to Rohan' })).toBeInViewport();
  await expect(help.getByRole('link', { name: 'Free 20-minute call' })).toHaveAttribute('href', /^mailto:rohan@mail\.ceo-dashboards\.com\?subject=A%2020-minute%20call/);
  await expect(page.locator('body')).not.toContainText(/\d{10}/);
  expect(seen.errors).toEqual([]);
});

test('by keyboard, and at both widths in light and dark', async ({ page }) => {
  test.setTimeout(120_000);
  const seen = await open(page);
  // the answer, then the made-up company: the report has the focus next, so the next Tab is inside it
  await tabTo(page, /^Show me$/);
  await page.keyboard.press('Enter');
  await tabTo(page, /six months of made-up/);
  await page.keyboard.press('Enter');
  await expect(report(page)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.querySelector('[data-testid="prospect-report"]'))).toBe(true);
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Print or save as PDF');
  const inBoxes = () => report(page).evaluate((e) => [...e.querySelectorAll('.text-page')].filter((x) => { const b = x.getBoundingClientRect(); const box = x.parentElement!.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(x); return range.getBoundingClientRect().right > box.right - 4 || b.right > box.right; }).map((x) => x.textContent));
  for (const [w, h] of [[1440, 1000], [390, 844]] as const)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(300);
      // the page scrolls inside its own frame, so that is what must not run off to the side
      const wide = await page.getByTestId('check-page').evaluate((e) => ({ over: e.scrollWidth - e.clientWidth, by: [...e.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > innerWidth + 1 && !x.closest('.scroll-x')).slice(0, 4).map((x) => `${x.tagName} ${x.className}`) }));
      expect.soft(wide.over, `${w} ${colorScheme}: ${wide.by.join(' | ')}`).toBeLessThanOrEqual(1);
      expect(await inBoxes(), `${w}: every figure is inside its box`).toEqual([]);
      if (!shots) continue;
      for (const [part, at] of [['top', page.getByTestId('check-page').locator('> *').first()], ['own', page.getByRole('heading', { name: 'Check your own invoices' })], ['next', page.getByRole('heading', { name: 'What to do next' })], ['report', report(page)], ['findings', report(page).getByRole('heading', { name: 'Each finding, with its evidence' })], ['foot', page.getByRole('heading', { name: /Questions/ })]] as const) {
        await at.evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await page.waitForTimeout(150);
        await page.screenshot({ path: `${shots}/${part}-${colorScheme}-${w}.png` });
      }
    }
  expect(seen.errors).toEqual([]);
});

// ---------- the opening: find the mistakes on one made-up invoice ----------
const line = (page: Page, n: number) => page.locator('.ck-lines .ck-row').nth(n - 1);
const says = (page: Page) => page.locator('.ck-next');

test('the opening: what to do is on a phone’s first screen, then each step says the next', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  await expect(page.getByText('Pick a line you think is wrong.')).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Made up. No real companies.')).toBeInViewport({ ratio: 1 });
  for (const n of [1, 2, 3, 4, 5, 6, 7]) await expect(line(page, n)).toBeInViewport({ ratio: 1 });
  const show = page.getByRole('button', { name: 'Show me' });
  await expect(show).toBeInViewport({ ratio: 1 });
  // the help bar never lies on the opening's own button
  expect(await show.evaluate((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; })).toBe(true);
  await line(page, 2).click();
  await expect(line(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await expect(says(page)).toHaveText('1 marked, 3 to go. Or see the answer now.');
  await line(page, 3).click();
  await line(page, 3).click(); // a mark is taken back by a second press
  await expect(line(page, 3)).toHaveAttribute('aria-pressed', 'false');
  await line(page, 4).click();
  await show.click();
  const found = page.getByRole('heading', { level: 1, name: 'You found 1 of 4.' });
  await expect(found).toBeFocused();
  await expect(page.getByRole('img', { name: '₹47,100 too much' })).toBeInViewport();
  await expect(page.locator('.ck-lines [data-wrong]')).toHaveCount(4);
  await expect(page.locator('.ck-lines [data-wrong] .ck-why')).toHaveText([/agreed rate is ₹1,24,000.*₹18,000.*You found it/, /Nothing in the agreement.*₹11,000.*You missed it/, /Already billed on line 5.*₹14,500/, /The lines add up to ₹3,60,000.*₹3,600/]);
  await expect(page.locator('.ck-lines li').nth(3)).toContainText('This one is as agreed.');
  // on a phone the main button is a report, as the files are elsewhere; the smaller one is the visitor's own
  await expect(page.locator('.ck-acts button')).toHaveText(['See a full report', 'Check your own invoices']);
  await page.locator('.ck-acts').getByRole('button', { name: 'Check your own invoices' }).click();
  await expect(page.getByRole('heading', { name: 'Check your own invoices' })).toBeInViewport();
  await page.getByRole('button', { name: 'Start again' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Some of these lines are wrong.' })).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await show.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('4 of the 9 are wrong.');
  await expect(page.locator('.ck-acts button')).toHaveText(['Now check your own invoices', 'No files to hand? Try six months of made-up ones']);
  expect(seen.errors).toEqual([]);
});

test('the opening with the keyboard, and with no movement when none is wanted', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await tabTo(page, /^Invoice total, ₹3,63,600$/);
  // a line that has the focus is not under the agreed rates or the bar
  expect(await page.evaluate(() => { const r = document.activeElement!.getBoundingClientRect(); return r.top >= document.querySelector('.ck-slip')!.getBoundingClientRect().bottom - 1 && r.bottom <= document.querySelector('.ck-acts')!.getBoundingClientRect().top + 1; })).toBe(true);
  await page.keyboard.press('Space');
  await expect(line(page, 9)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Show me' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'You found 1 of 4.' })).toBeFocused();
  expect(await page.locator('.ck').evaluate((e) => e.getAnimations({ subtree: true }).length)).toBe(0);
});
