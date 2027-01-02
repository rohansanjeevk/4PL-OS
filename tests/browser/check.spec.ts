// The public invoice check, check.html (#1621): built as it ships and served with the headers it ships with. The made-up company
// is one press from its report; a visitor's own files are checked here, and no request carries them, nothing keeps them.
import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { book, checkSite, csv, csvRows, NO_READER } from './_checksite';
import { ORDINARY } from '../logic/_ordinaryfiles';

const shots = process.env.SHOTS;
let url = '';
let stop = () => {};
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  test.setTimeout(180_000);
  ({ url, stop } = await checkSite());
});
test.afterAll(() => stop());

interface Seen { requests: { url: string; method: string; body: string }[]; errors: string[] }
/** Every request, with what it carries, and every error or blocked thing. */
async function open(page: Page): Promise<Seen> {
  const seen: Seen = { requests: [], errors: [] };
  page.context().on('request', (r) => seen.requests.push({ url: r.url(), method: r.method(), body: r.postData() ?? '' }));
  page.on('websocket', (w) => seen.requests.push({ url: w.url(), method: 'WEBSOCKET', body: 'socket' }));
  page.on('pageerror', (e) => seen.errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && seen.errors.push(m.text()));
  // a beacon is not always seen as a request
  await page.addInitScript(() => { navigator.sendBeacon = () => { throw new Error('a beacon was sent'); }; });
  await page.goto(url);
  await expect(page.getByRole('heading', { name: 'Check your own invoices' })).toBeVisible();
  return seen;
}
const report = (page: Page) => page.getByTestId('prospect-report');
const step = (page: Page, n: number) => page.locator(`[data-step="${n}"] h3 button`);
/** The rates in these files are for freight only, so the page asks whether that is all that was agreed. */
const notSure = (page: Page) => page.getByTestId('lists-all').getByRole('button', { name: 'Not sure' });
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

test('the answer, then one press, shows the made-up company’s report, marked as made up', async ({ page }) => {
  const seen = await open(page);
  expect(await page.title()).toContain('Check your freight invoices');
  await page.getByRole('button', { name: 'Show me' }).click();
  await page.getByRole('button', { name: /six months of made-up/ }).click();
  await expect(report(page)).toBeVisible({ timeout: 30_000 });
  await expect(report(page)).toContainText('Sample data: every carrier, invoice and rate here is made up');
  await expect(page.getByTestId('prospect-headline')).toContainText(/^₹[\d,]+ to ask about, out of ₹[\d,]+ billed, compared with the rates you gave\. 2 things are also worth a look, below\.$/);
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
  await expect(page.getByRole('link', { name: /Which shipments came late/ })).toHaveAttribute('href', '/late');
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
  await expect(page.getByText('What a finding looks like, made up')).toBeVisible();
  await page.getByLabel('Your company’s name').fill('Zqxcompany');
  await run(page).click();
  await expect(page.getByTestId('prospect-headline')).toContainText('No agreed rates were given');
  await expect(report(page)).toContainText(/Invoices dated 5 Dec 2026 to 9 Dec 2026 · prepared \d+ \w+ \d{4}/);
  // the first line, the four figures and the notes say the same: three bills looked at, and no price compared
  await expect(page.getByTestId('prospect-headline')).toContainText('The 3 bills were looked at for repeats');
  await expect(page.getByTestId('prospect-figures')).toContainText(/Looked at3 billsfor repeatsNot comparedPricesno agreed rates were given/);
  await expect(report(page)).not.toContainText(/was not checked|lines? not checked|could be checked|checked against|the rates you gave/i);
  if (shots) await page.screenshot({ path: `${shots}/norates-1440.png` });
  // only what the file let it test is named: no tax and no totals in this one
  await expect(report(page).getByRole('table', { name: 'What was checked' }).getByRole('row')).toHaveText(['Billed twiceall 3 bills']);
  // the made-up example does not stand above a real result
  await step(page, 3).click();
  await expect(page.getByText('What a finding looks like, made up')).toHaveCount(0);
  await expect(report(page).getByRole('table', { name: 'Findings' })).toContainText('ZQXLR2');
  await expect(report(page).getByRole('table', { name: 'Findings' })).not.toContainText('ZQXLR1');
  await expect(report(page).getByRole('table', { name: 'Not checked' })).toContainText('No agreed rates were given, so the price was not compared');

  // with the agreed rates, the price too: back to the second step
  await step(page, 2).click();
  await page.getByLabel('Rate cards and contracts file').setInputFiles(csv('zqxrates.csv', RATES));
  await expect(report(page)).toHaveCount(0);
  await expect(page.getByTestId('understood-2')).toContainText('1 rate from 1 carrier, for 1 route.');
  await notSure(page).click();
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

const OWN = [
  'Bill No,Bill Date,Transporter,LR No,From,To,Vehicle Type,Freight,Detention,Taxable Value,GST @5%,Total Amount',
  'SR/1101,02/11/2026,Sahyadri Roadlines,LR-5501,Pune,Delhi,32 ft MXL,45000,0,45000,2250,47250',
  'SR/1102,04/11/2026,Sahyadri Roadlines,LR-5502,Pune,Delhi,32 ft MXL,48500,0,48500,2425,50925',
  'SR/1103,07/11/2026,Sahyadri Roadlines,LR-5503,Pune,Chennai,32 ft MXL,38000,2000,40000,2000,42000',
].join('\n');
const OWN_RATES = ['Transporter,From,To,Vehicle Type,Rate per trip', 'Sahyadri Roadlines,Pune,Delhi,32 ft MXL,45000', 'Sahyadri Roadlines,Pune,Chennai,32 ft MXL,38000'].join('\n');
/** The part of a step that waits for an answer: it has the focus, and all of it is on the screen above the help bar. */
async function waitsInView(page: Page, n: number) {
  const need = page.locator(`#step-${n} [data-need="open"]`);
  await expect(need).toBeFocused();
  await expect(need).toBeInViewport({ ratio: 1 });
  const [box, help] = [(await need.boundingBox())!, (await page.getByRole('complementary', { name: 'Help' }).boundingBox())!];
  expect(box.y + box.height, 'and not under the help bar').toBeLessThanOrEqual(help.y + 1);
}

test('on a phone the question comes to the person, and the report opens on the answer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  await page.getByLabel('Carrier invoices file').setInputFiles(csv('inv.csv', OWN));
  await expect(step(page, 2)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('table', { name: 'Example of a rate sheet' })).toBeVisible();
  await page.getByLabel('Rate cards and contracts file').setInputFiles(csv('rates.csv', OWN_RATES));
  await waitsInView(page, 2);
  await expect(page.getByTestId('lists-all')).toBeInViewport({ ratio: 1 });
  if (shots) await page.screenshot({ path: `${shots}/five-question-390.png` });
  await expect(page.getByRole('table', { name: 'Example of a rate sheet' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /blank rate sheet/ })).toHaveCount(0);
  await notSure(page).click();
  await expect(step(page, 3)).toBeFocused();
  await run(page).click();
  await expect(report(page)).toBeVisible();
  await page.waitForTimeout(900); // the page glides to the report
  // no name was typed, so none is made up
  await expect(report(page).getByRole('heading', { level: 2 }).first()).toHaveText('Freight invoice audit');
  const top = async (l: Locator) => (await l.boundingBox())!.y;
  const figures = page.getByTestId('prospect-figures');
  const print = page.getByRole('button', { name: 'Print or save as PDF' });
  const order = [await top(page.getByTestId('prospect-headline')), await top(figures), await top(page.getByRole('heading', { name: 'What to do next' })), await top(print), await top(report(page).getByRole('heading', { name: 'What to ask about' }))];
  expect(order, 'the answer, its figures, what to do, then the findings').toEqual([...order].sort((a, b) => a - b));
  // two by two
  const [a, b, c, d] = await figures.locator('> div').evaluateAll((e) => e.map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y)]; }));
  expect([a[1] === b[1], c[1] === d[1], a[0] === c[0], b[0] === d[0], c[1] > a[1]]).toEqual([true, true, true, true, true]);
  await expect(page.getByTestId('prospect-headline')).toBeInViewport({ ratio: 1 });
  await expect(print, 'the buttons are on the first screen of the report').toBeInViewport({ ratio: 1 });
  if (shots) await page.screenshot({ path: `${shots}/five-report-390.png` });
  const wait = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Excel' }).click();
  const d1 = await wait;
  expect(d1.suggestedFilename()).toMatch(/^invoice-audit-\d{4}-\d\d-\d\d\.xlsx$/);
  const { read, utils } = await import('xlsx');
  const wb = read(readFileSync(await d1.path()), { type: 'buffer' });
  const text = wb.SheetNames.map((x) => utils.sheet_to_csv(wb.Sheets[x])).join(' ');
  expect(text).toContain('Invoice audit, ');
  expect(text).not.toMatch(/audit for ,|your company|prospect/i);
  expect(seen.errors).toEqual([]);
});

test('a file with columns missing: one sentence, and only the choices that are needed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  const file = page.getByLabel('Carrier invoices file');
  const needs = page.getByTestId('columns-invoices');
  const asked = needs.locator('select:visible');
  await file.setInputFiles(csv('junk.csv', 'Name,City\nRavi,Pune'));
  await expect(needs.getByRole('status')).toHaveText('We looked for invoice number, carrier, invoice date and amount in the headings of junk.csv and did not find them. Choose the column that holds each if this is the right file.');
  // not one heading is known, so it says so first and offers another file before the choices
  await expect(needs.locator('p').first()).toHaveText('This does not look like a list of invoices.');
  await expect(page.locator('#step-1').getByText('Choose another file', { exact: true })).toHaveCount(1);
  expect((await needs.getByText('Choose another file', { exact: true }).boundingBox())!.y).toBeLessThan((await asked.first().boundingBox())!.y);
  await expect(asked).toHaveCount(4);
  await expect(page.locator('[data-step="1"]')).not.toContainText(/left out|row 1|rows read|could be read/i);
  await expect(page.getByRole('table', { name: 'Example of an invoice sheet' })).toHaveCount(0);
  await expect(page.locator('#step-1 [data-need="open"]')).toBeFocused();
  await expect(needs.getByRole('status')).toBeInViewport({ ratio: 1 });
  if (shots) await page.screenshot({ path: `${shots}/five-junk-390.png` });
  await needs.getByText('More columns').click();
  await expect(asked).toHaveCount(16);

  // two headings the reader does not know: two choices, and the first stays where it is while the second is chosen
  await file.setInputFiles(csv('odd.csv', INVOICES.replace('Bill No', 'Zed one').replace('Amount', 'Zed two')));
  await expect(needs.getByRole('status')).toContainText('We looked for invoice number and amount in the headings of odd.csv and did not find them.');
  await expect(needs).not.toContainText('does not look like');
  await expect(asked).toHaveCount(2);
  await waitsInView(page, 1);
  if (shots) await page.screenshot({ path: `${shots}/five-two-390.png` });
  const first = page.getByLabel('Column for Invoice number');
  await first.focus();
  await first.selectOption('Zed one');
  await expect(first).toBeFocused();
  await expect(asked).toHaveCount(2);
  await expect(needs.getByRole('status')).toContainText('We looked for amount in the headings of odd.csv and did not find it. Choose the column that holds it,');
  await page.getByLabel('Column for Amount').selectOption('Zed two');
  await expect(page.getByTestId('understood-1')).toContainText('3 invoices from 1 carrier');
  await expect(step(page, 2)).toBeFocused();

  // one heading twice is put right in the file: said once, as it is, with nothing to choose
  await step(page, 1).click();
  await file.setInputFiles(csv('twice.csv', INVOICES.replace('Currency', 'Amount')));
  await expect(page.getByTestId('understood-1')).toContainText('Repeated column heading "Amount"; rename the columns so each has a distinct name.');
  await expect(page.getByTestId('understood-1')).not.toContainText('left out');
  await expect(needs).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test('a ledger is called one, with what to bring; a two-row heading is read, and the file’s own headings are the choices', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  const file = page.getByLabel('Carrier invoices file');
  const needs = page.getByTestId('columns-invoices');
  await file.setInputFiles(csv('ledger.csv', 'Heronsgate Haulage\nLedger account\nDate,Particulars,Debit,Credit,Balance\n03/11/2026,Freight for the month,,500,500'));
  await expect(needs.locator('p').first()).toHaveText('This looks like a ledger.');
  await expect(needs).toContainText('export the Purchase Register');
  await expect(needs.getByText('Choose another file', { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(needs.locator('select:visible')).toHaveCount(0);
  await expect(step(page, 2)).toBeDisabled();
  if (shots) await page.screenshot({ path: `${shots}/ledger-390.png` });
  // the visitor has the last word: then it asks only for the columns it did not find
  await needs.getByRole('button', { name: 'It is a list of bills' }).click();
  await expect(needs.getByRole('status')).toContainText('in the headings of ledger.csv and did not find');
  await expect(needs).not.toContainText(/looks like|does not look/);
  await expect(page.locator('#step-1 [data-need="open"]'), 'the focus is not lost with the button').toBeFocused();
  expect(await needs.locator('select:visible').count()).toBeGreaterThan(0);
  // a ledger that does name its bills, under headings of its own: the columns are chosen by hand, and it is read
  await file.setInputFiles(csv('ledger2.csv', 'Ledger account\nDate,Zed one,Zed two,Particulars,Debit,Credit,Balance\n03/11/2026,H/1,Heronsgate Haulage,Freight,,500,500\n04/11/2026,H/2,Heronsgate Haulage,Freight,,700,1200'));
  await expect(needs.locator('p').first()).toHaveText('This looks like a ledger.');
  await needs.getByRole('button', { name: 'It is a list of bills' }).click();
  await expect(needs.getByRole('status')).toHaveText('We looked for invoice number and carrier in the headings of ledger2.csv and did not find them. Choose the column that holds each, or choose another file.');
  await page.getByLabel('Column for Invoice number').selectOption('Zed one');
  await page.getByLabel('Column for Carrier').selectOption('Zed two');
  await expect(page.getByTestId('understood-1')).toContainText('2 invoices from 1 carrier, November 2026');
  await expect(step(page, 2)).toBeFocused();
  await page.getByRole('button', { name: 'I don’t have my rates to hand' }).click();
  await run(page).click();
  await expect(page.getByTestId('prospect-headline'), 'what the ledger credits is what was billed').toContainText('in the ₹1,200 billed');
  await step(page, 1).click();
  // with every column there, saying so is enough
  await file.setInputFiles(csv('budget.csv', `Budget 2026\n${OWN}`));
  await expect(needs.locator('p').first()).toHaveText('This looks like an estimate or a quotation.');
  await needs.getByRole('button', { name: 'It is a list of bills' }).click();
  await expect(page.getByTestId('understood-1')).toContainText('3 invoices from 1 carrier');
  await expect(step(page, 3), 'no rates were to hand before, so the check is next').toBeFocused();
  await step(page, 1).click();
  // a heading over two rows, with a column for each charge
  await file.setInputFiles(csv('two.csv', 'Bill,Bill,Transporter,LR,Route,Route,Charges,Charges,Bill\nNo,Date,Name,No,From,To,Freight,Loading,Total\nT/1,03/11/2026,Heronsgate Haulage,LR1,Pune,Delhi,45000,500,45500\nT/2,05/11/2026,Heronsgate Haulage,LR2,Pune,Delhi,45000,500,45500'));
  await expect(page.getByTestId('understood-1')).toContainText('2 invoices from 1 carrier, November 2026');
  await step(page, 1).click();
  await page.locator('#step-1').getByText('Columns', { exact: true }).click();
  const choices = await page.getByLabel('Column for Carrier').locator('option').allTextContents();
  console.log(`choices: ${choices.join(' | ')}`);
  expect(choices.join(), 'no name of our own, and no hidden mark').not.toMatch(/\u200b|Column it came from|Difference from the total/);
  await expect(page.getByLabel('Column for Carrier')).not.toHaveValue('');
  expect(seen.errors).toEqual([]);
});

test('a bill taken back in the file is never claimed as sent twice, whichever column is chosen for the amount', async ({ page }) => {
  const seen = await open(page);
  const HEAD = 'Supplier,Bill No,Voucher No,Bill Date,Entry Date,Freight,GST,Total,Narration';
  const bill = (v: string, no: string, day: string, note = 'Freight') => `Heronsgate Haulage,${no},${v},${day}/11/2026,${day}/11/2026,200,10,210,${note}`;
  const twice = [HEAD, bill('V1', '5', '02'), bill('V3', '5', '06'), 'Heronsgate Haulage,6,V4,07/11/2026,07/11/2026,900,45,945,Freight'];
  const amount = page.getByLabel('Column for Amount', { exact: true });
  const check = async (name: string, rows: string[], column: string) => {
    await page.getByLabel('Carrier invoices file').setInputFiles(csv(name, rows.join('\n')));
    await expect(page.getByTestId('prospect-invoices-read')).toContainText(`${name}:`);
    await expect(step(page, 3)).toBeFocused();
    await step(page, 1).click();
    if (!(await amount.isVisible())) await page.locator('#step-1').getByText('Columns', { exact: true }).click();
    if (column) await amount.selectOption(column);
    await expect(page.getByTestId('understood-1')).toContainText('from 1 carrier');
    if (!(await run(page).isVisible())) await step(page, 3).click();
    await run(page).click();
    await expect(page.getByTestId('prospect-headline')).toBeVisible();
  };
  await page.getByLabel('Carrier invoices file').setInputFiles(csv('first.csv', twice.join('\n')));
  await page.getByRole('button', { name: 'I don’t have my rates to hand' }).click();
  // with nothing against it the repeat is claimed, so the quiet below means something
  for (const column of ['', 'Freight', 'Total']) {
    await check(`twice${column}.csv`, twice, column);
    await expect(report(page).getByRole('table', { name: 'Findings' }), `a true repeat, amount ${column || 'as found'}`).toContainText('Invoice sent twice');
  }
  for (const column of ['', 'Freight', 'Total']) {
    await check(`void${column}.csv`, [...twice.slice(0, 2), bill('V2', '', '04', 'void'), ...twice.slice(2)], column);
    await expect(page.getByTestId('prospect-headline'), `a bill made void, amount ${column || 'as found'}`).toContainText('No clear mistake was found');
    await expect(report(page).getByRole('table', { name: 'Findings' })).toHaveCount(0);
  }
  expect(seen.errors).toEqual([]);
});

test('a price above the agreed one on most bills is asked about, with the dates to check; and what was checked is listed by kind', async ({ page }) => {
  const seen = await open(page);
  const rows = Array.from({ length: 20 }, (_, i) => `C/${i + 1},${String(i + 1).padStart(2, '0')}/11/2026,Heronsgate Haulage,LR${i + 1},Pune,Delhi,32 ft MXL,Freight,${i < 15 ? 48600 : 45000}`);
  await page.getByLabel('Carrier invoices file').setInputFiles(csv('common.csv', ['Bill No,Bill Date,Transporter,LR No,From,To,Vehicle Type,Particulars,Amount', ...rows].join('\n')));
  await page.getByLabel('Rate cards and contracts file').setInputFiles(csv('rates.csv', 'Transporter,From,To,Vehicle Type,Rate per trip\nHeronsgate Haulage,Pune,Delhi,32 ft MXL,45000'));
  await notSure(page).click();
  await run(page).click();
  await expect(page.getByTestId('prospect-headline')).toContainText('₹54,000 to ask about');
  await expect(page.getByTestId('common')).toContainText('On 15 of 20 bills. Check that these rates were in force on those dates.');
  await expect(report(page).getByRole('table', { name: 'What was checked' }).getByRole('row')).toHaveText(['Billed twiceall 20 bills', 'Price against the agreed rateall 20 bills']);
  if (shots) await page.getByTestId('common').scrollIntoViewIfNeeded().then(() => page.screenshot({ path: `${shots}/common-1440.png` }));
  expect(seen.errors).toEqual([]);
});

/** Whether the browser would ask before this page is left. */
const asksToLeave = (page: Page) => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
test('leaving the page is asked about only with a file of one’s own, and not once the report is saved', async ({ page }) => {
  const seen = await open(page);
  await page.evaluate(() => { window.print = () => window.dispatchEvent(new Event('afterprint')); });
  expect(await asksToLeave(page), 'nothing opened').toBe(false);
  await page.getByRole('button', { name: 'Show me' }).click();
  await page.getByRole('button', { name: /six months of made-up/ }).click();
  await expect(report(page)).toBeVisible({ timeout: 30_000 });
  expect(await asksToLeave(page), 'the made-up company’s report').toBe(false);
  await step(page, 1).click();
  const choose = async (name: string) => {
    await page.getByLabel('Carrier invoices file').setInputFiles(csv(name, INVOICES));
    await expect(page.getByTestId('understood-1')).toContainText('3 invoices');
    if (!(await run(page).isVisible())) await page.getByRole('button', { name: 'I don’t have my rates to hand' }).click();
  };
  await choose('mine.csv');
  expect(await asksToLeave(page), 'a file of one’s own').toBe(true);
  await run(page).click();
  await expect(report(page)).toBeVisible();
  expect(await asksToLeave(page), 'its report, not saved').toBe(true);
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Excel' }).click()]);
  expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
  await expect.poll(() => asksToLeave(page), 'downloaded').toBe(false);
  if (!(await page.getByLabel('Carrier invoices file').isVisible())) await step(page, 1).click();
  await page.getByLabel('Carrier invoices file').setInputFiles(csv('again.csv', INVOICES));
  await expect(page.getByTestId('prospect-invoices-read')).toContainText('again.csv:');
  expect(await asksToLeave(page), 'another file').toBe(true);
  if (!(await run(page).isVisible())) await step(page, 3).click();
  await run(page).click();
  await expect(report(page)).toBeVisible();
  await page.getByRole('button', { name: 'Print or save as PDF' }).click();
  await expect.poll(() => asksToLeave(page), 'printed').toBe(false);
  expect(seen.errors).toEqual([]);
});

test('the made-up company does not replace files of one’s own without asking', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await open(page);
  const ask = page.getByTestId('own-open');
  await page.getByLabel('Carrier invoices file').setInputFiles(csv('mine.csv', INVOICES));
  await expect(page.getByTestId('understood-1')).toContainText('3 invoices from 1 carrier');
  await page.getByRole('button', { name: 'Show me' }).click();
  const full = page.getByRole('button', { name: 'See a full report' });
  await full.click();
  await expect(ask).toContainText('Your own files are open. Open the made-up company’s instead?');
  await expect(ask).toBeFocused();
  await expect(ask).toBeInViewport({ ratio: 1 });
  if (shots) await page.screenshot({ path: `${shots}/ask-check-390.png` });
  await ask.getByRole('button', { name: 'Keep my files' }).click();
  await expect(ask).toHaveCount(0);
  await expect(step(page, 1), 'the focus is not lost with the question').toBeFocused();
  await expect(page.getByTestId('understood-1')).toContainText('3 invoices from 1 carrier');
  await expect(report(page)).toHaveCount(0);
  await full.click();
  await ask.getByRole('button', { name: 'Open the made-up ones' }).click();
  await expect(report(page)).toContainText('Sample data', { timeout: 30_000 });
  await expect(ask).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test('with the connection gone, the Excel reader is named and not the file, and the same file is read once it is back', async ({ page, context }) => {
  await open(page);
  const mine = await book('mine.xlsx', INVOICES.replaceAll('"24,800"', '24800').replaceAll('"20,000"', '20000').split('\n').map((x) => x.split(',')));
  await context.setOffline(true);
  await page.getByLabel('Carrier invoices file').setInputFiles(mine);
  await expect(page.getByText(NO_READER)).toBeVisible();
  await context.setOffline(false);
  await page.getByLabel('Carrier invoices file').setInputFiles(mine);
  await expect(page.getByTestId('understood-1')).toContainText('3 invoices from 1 carrier');
  await expect(page.getByText(NO_READER)).toHaveCount(0);
});

test('with the connection gone, a blank sheet says it was not made, and is made once it is back', async ({ page, context }) => {
  await open(page);
  const blank = page.getByRole('button', { name: 'No list of your own? Fill in our blank invoice sheet' });
  const said = page.getByText('The Excel file could not be made. Check your connection and press it again.');
  await context.setOffline(true);
  await blank.click();
  await expect(said).toBeVisible();
  await context.setOffline(false);
  const [d] = await Promise.all([page.waitForEvent('download'), blank.click()]);
  expect(d.suggestedFilename()).toMatch(/\.xlsx$/);
  await expect(said).toHaveCount(0);
});

test('our own entry number, weight times rate, a list of bills, and money chosen as the bill number are each said', async ({ page }) => {
  const seen = await open(page);
  const rows = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('\n');
  const day = (i: number) => `${String((i % 28) + 1).padStart(2, '0')}/11/2026`;
  const choose = async (name: string, text: string) => {
    if (!(await page.getByLabel('Carrier invoices file').isVisible())) await step(page, 1).click();
    await page.getByLabel('Carrier invoices file').setInputFiles(csv(name, text));
    await expect(page.getByTestId('prospect-invoices-read')).toContainText(`${name}:`);
  };
  const check = async () => {
    if (!(await run(page).isVisible())) await step(page, 3).click();
    await run(page).click();
  };
  const heavy = `Voucher No,Supplier,Bill Date,Weight Kg,Rate per Kg,Amount\n${rows(8, (i) => `V${i},Heronsgate Haulage,${day(i)},${500 + i * 50},8,${(500 + i * 50) * 8}`)}`;
  await choose('heavy.csv', heavy);
  await page.getByRole('button', { name: 'I don’t have my rates to hand' }).click();
  await step(page, 1).click();
  await expect(page.getByTestId('entry-number')).toContainText('“Voucher No” looks like your own entry number');
  await check();
  await expect(page.getByTestId('prospect-headline')).toContainText('a bill sent twice can’t show by it');
  await expect(report(page).getByRole('table', { name: 'What was checked' }).getByRole('row')).toHaveText(['Weight times rateall 8 bills']);
  const partial = `Supplier,Bill No,Bill Date,Freight,Fuel,Total\n${rows(60, (i) => `Heronsgate Haulage,P${i},${day(i)},${1000 + i * 7},100,${1100 + i * 7 + (i % 5 ? 0 : 60 + i)}`)}`;
  await choose('partial.csv', partial);
  await check();
  await expect(report(page).getByRole('table', { name: 'Also worth a look' })).toContainText(/The bills: P0, P5, .* more\./);
  const register = `Supplier,Bill No,Bill Date,Freight,Total\n${rows(8, (i) => `Heronsgate Haulage,H${i},${day(i)},${18000 + 1000 * (i >> 1)},${18000 + 1000 * (i >> 1)}`)}`;
  await choose('register.csv', register);
  await step(page, 1).click();
  await page.locator('#step-1').getByText('Columns', { exact: true }).click();
  await page.getByLabel('Column for Invoice number', { exact: true }).selectOption('Total');
  await check();
  await expect(page.getByTestId('check-held')).toContainText(/“Total” looks like amounts, not bill numbers\.\s*Which column has the number of each bill\?/);
  await expect(page.getByTestId('check-held').getByRole('list')).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test('the made-up company from a phone’s own button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByRole('button', { name: 'Show me' }).click();
  await page.getByRole('button', { name: 'See a full report' }).click();
  await expect(report(page)).toContainText('Sample data', { timeout: 30_000 });
  await page.waitForTimeout(900);
  await expect(page.getByTestId('prospect-headline')).toBeInViewport({ ratio: 1 });
  if (shots) await page.screenshot({ path: `${shots}/five-sample-390.png` });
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
  await expect(page.locator('#step-1 [data-need="open"]'), 'the rows to confirm have the focus').toBeFocused();
  await expect(page.getByRole('table', { name: 'Example of an invoice sheet' })).toHaveCount(0);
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
  await notSure(page).click();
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
const ordinary = (name: string) => ORDINARY.find((o) => o.name === name)!;
test('what the readers say of a file: a column refused in its place, a register read back, a question on the rates, a held result', async ({ page }) => {
  test.setTimeout(90_000);
  const seen = await open(page);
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
  const bills = ordinary('no vehicle on the bill').invoices;
  await file.setInputFiles(csvRows('bills.csv', [[...bills[0], 'Vehicle Type'], ...bills.slice(1).map((x, i) => [...x, i ? '20 FT' : '32 FT MXL'])]));
  await step(page, 1).click();
  const col = page.getByLabel('Column for Charge', { exact: true });
  await page.locator('[data-step="1"]').getByText('Columns', { exact: true }).click();
  await col.selectOption('Vehicle Type');
  const refused = page.getByTestId('refused-invoices');
  // the page had guessed that column as something else: it says so, and the visitor's choice wins
  const gave = page.getByTestId('gave-invoices');
  await expect(gave).toHaveText('We had taken “Vehicle Type” as the truck or container type. You chose it for the charge, so that is what it is now, and no column is set for the truck or container type.');
  await expect(refused).toContainText('which are not charges');
  await parts('gave', gave);
  // the visitor's own two choices of one column: both are shown, since either may be the wrong one
  await page.getByText('More columns').click();
  await page.getByLabel('Column for Truck or container type').selectOption('Vehicle Type');
  await expect(gave).toHaveCount(0);
  await expect(refused).toHaveText('“Vehicle Type” is chosen for both Charge and Truck or container type. Choose a different column for one of them.');
  await expect(page.getByTestId('columns-invoices').locator('select[aria-invalid="true"]:visible')).toHaveCount(2);
  await page.getByLabel('Column for Truck or container type').selectOption('');
  await expect(refused).toContainText(/which are not charges.*Choose another column for Charge, below\./);
  await expect(page.getByText(/which are not charges/)).toHaveCount(1);
  await expect(col).toHaveAttribute('aria-invalid', 'true');
  await expect(col).toBeVisible();
  await expect(step(page, 1)).toHaveAttribute('aria-expanded', 'true');
  await expect(step(page, 2)).toBeDisabled();
  await parts('refused', refused);
  await col.selectOption('Particulars');
  await expect(refused).toHaveCount(0);
  await expect(step(page, 2)).toBeEnabled();

  // a register, as it was read, and rates with freight only: the next step waits for an answer, and the audit is given it
  const o = ordinary('rates for freight only, said to be complete');
  await page.getByRole('button', { name: 'Clear my files and start again' }).click();
  await file.setInputFiles(csvRows('register.csv', o.invoices));
  await expect(page.getByTestId('understood-1')).toContainText('Read as: 2 bills, up to 2 charges each.');
  await parts('read-as', page.getByTestId('read-as'));
  const rates = page.getByLabel('Rate cards and contracts file');
  await rates.setInputFiles(csvRows('rates.csv', o.rates));
  const ask = page.getByTestId('lists-all');
  await expect(ask).toContainText('Does this file list every charge you agreed?');
  await expect(step(page, 3)).toBeDisabled();
  await parts('lists-all', ask);
  await ask.getByRole('button', { name: 'Not sure' }).click();
  await expect(step(page, 3)).toHaveAttribute('aria-expanded', 'true');
  await run(page).click();
  await expect(page.getByTestId('prospect-headline')).toHaveText('Nothing to ask about was found in the ₹59,955 billed, compared with the rates you gave. ₹2,100 was not checked.');
  // nothing found is said in words, not as a red ₹0
  await expect(report(page).locator('.text-red')).toHaveCount(0);
  await expect(report(page).locator('.text-page').first()).toHaveText('Nothing to ask about');
  await parts('nothing', report(page).locator('.text-page').first());
  // another answer clears the report it did not make
  await step(page, 2).click();
  await expect(ask.getByRole('button', { name: 'Not sure' })).toHaveAttribute('aria-pressed', 'true');
  await ask.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(report(page)).toHaveCount(0);
  if (!(await run(page).isVisible())) await step(page, 3).click();
  await run(page).click();
  await expect(page.getByTestId('prospect-headline')).toContainText('₹2,100 to ask about');

  // a result that cannot be right: the cause, no figure, nothing to print or save, and the bill sent twice with no amount
  const d = ordinary('dollar rates with no currency');
  await page.getByRole('button', { name: 'Clear my files and start again' }).click();
  await file.setInputFiles(csvRows('held.csv', [...d.invoices, d.invoices[1]]));
  await rates.setInputFiles(csvRows('rates.csv', d.rates));
  await ask.getByRole('button', { name: 'Not sure' }).click();
  await run(page).click();
  const held = page.getByTestId('check-held');
  await expect(held).toContainText('This doesn’t look right yet');
  await expect(held).toContainText('times the agreed rate');
  await expect(held.getByRole('list', { name: 'Bills that look sent twice' }).getByRole('listitem')).toHaveCount(1);
  await expect(held).not.toContainText('₹');
  await expect(report(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Print|Download Excel/ })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'What to do next' })).toHaveCount(0);
  await parts('held', held);
  expect(seen.errors).toEqual([]);
});

test('the whole report prints, and nothing but the report', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => { window.print = () => {}; });
  await open(page);
  await page.getByRole('button', { name: 'Show me' }).click();
  await page.getByRole('button', { name: /six months of made-up/ }).click();
  await expect(report(page)).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Print or save as PDF' }).click();
  const pdf = await page.pdf({ format: 'A4' });
  if (shots) writeFileSync(`${shots}/print.pdf`, pdf);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
  let text = '';
  for (let i = 1; i <= doc.numPages; i++) text += `${(await (await doc.getPage(i)).getTextContent()).items.map((x) => ('str' in x ? x.str : '')).join(' ')} `;
  text = text.replace(/\s+/g, ' ');
  expect(doc.numPages).toBeGreaterThan(1);
  for (const part of ['What to ask about', 'By carrier', 'read in the browser and not stored']) expect(text, `the print has "${part}"`).toContain(part);
  // the reader of this test gives the curly apostrophe as another character; on paper it is right
  expect(text).toMatch(/What this can\W*t tell you/);
  expect(text).not.toMatch(/Stuck\?|Try the whole app|Some of these lines are wrong|What to do next|Download Excel/);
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
  await expect(notSure(page)).toBeVisible();
  await tabTo(page, /^Not sure$/);
  await page.keyboard.press('Enter');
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
