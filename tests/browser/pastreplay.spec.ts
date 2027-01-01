// Late warnings on a company's own past (#1405): the made-up six months opens with the misses and says it proves nothing about
// the app; a company's own file is checked by a person, replayed in the page, and found nowhere else, during the run or after.
import type { Page } from '@playwright/test';
import { test, expect, type App } from './fixtures';

const shots = process.env.SHOTS;
async function open(app: App) {
  await app.page.getByRole('button', { name: 'Check your invoices', exact: true }).click();
  await app.page.getByRole('button', { name: 'Late warnings on their past' }).click();
  await expect(app.page.getByRole('heading', { name: 'Late warnings on a company’s own past' })).toBeVisible();
}
const report = (page: Page) => page.getByTestId('past-report');
async function look(page: Page, name: string, id: string | null) {
  await page.locator('header').getByRole('button', { name: 'Look', exact: true }).click();
  await page.getByRole('menu', { name: 'Look' }).getByRole('menuitemradio', { name, exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.look ?? null)).toBe(id);
  await page.keyboard.press('Escape');
}

test('the made-up six months: misses and false alarms first, and no claim for the app', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open('audit');
  await open(app);
  await page.getByRole('button', { name: 'Try a made-up six months' }).click();
  await page.getByRole('button', { name: 'Replay the days' }).click();
  await expect(report(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('past-headline')).toHaveText(/^Missed \d+ of \d+ late shipments\. \d+ of \d+ warnings were false alarms\.$/);
  await expect(report(page)).toContainText('These figures show that the arithmetic works, not how well the app does');
  await expect(page.getByTestId('past-against')).toContainText('This means nothing about the app: we chose the stories');
  await expect(page.getByTestId('past-leftout')).toContainText(/\d+ of \d+ shipments were judged\. Left out: 1 \(no planned delivery date/);
  await expect(page.getByTestId('past-leftout')).toContainText('still not delivered when the file ends');
  await expect(page.getByTestId('past-assumptions')).toContainText('once a day, at 08:00 India time. Times are read as India time unless the file gives a zone');
  await expect(page.getByTestId('past-assumptions')).toContainText('updates have no received time');
  const beside = report(page).getByRole('table', { name: 'The app beside a plain rule' });
  await expect(beside.getByRole('row').filter({ hasText: 'Late shipments missed' })).toContainText('range');
  await expect(beside.getByRole('row').filter({ hasText: 'Warned, then taken back' })).toContainText('5');
  // the notice is a choice, and asking for more of it cannot catch more
  const missed = async () => Number(/Missed ([\d,]+) of/.exec(await page.getByTestId('past-headline').innerText())![1].replace(/,/g, ''));
  const one = await missed();
  await page.getByLabel('Least notice that is of use').selectOption('7');
  await expect.poll(missed).toBeGreaterThan(one);
  await page.getByLabel('Least notice that is of use').selectOption('1');
  await expect.poll(missed).toBe(one);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Excel' }).click();
  expect((await dl).suggestedFilename()).toMatch(/^late-warnings-on-the-past-of-sample-company-made-up-\d{4}/);

  for (const [name, id] of [['Current', null], ['Engraved Ledger', 'engraved']] as const) {
    await look(page, name, id);
    for (const [w, h] of [[1440, 1000], [390, 844]] as const)
      for (const scheme of ['light', 'dark'] as const) {
        await page.setViewportSize({ width: w, height: h });
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForTimeout(shots ? 700 : 200);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${id} ${w}: nothing runs off the page`).toBeLessThanOrEqual(1);
        if (!shots) continue;
        for (const [part, at] of [['file', page.getByTestId('past-columns')], ['top', page.getByTestId('past-headline')], ['beside', beside], ['missed', report(page).getByRole('table', { name: 'Missed' })]] as const) {
          await at.evaluate((e) => e.scrollIntoView({ block: 'start' }));
          await page.waitForTimeout(150);
          await page.screenshot({ path: `${shots}/${part}-${id ?? 'current'}-${scheme}-${w}.png` });
        }
      }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: 'light' });
  }
  expect(app.errors).toEqual([]);
});

/** Words found nowhere but in the company's file. */
const MARKS = ['ZQXSHIPMENT', 'ZQXPLACE', 'ZQXCOMPANY', 'ZQXFILE'];
/** Everything this page's browser keeps, as text. */
const everythingKept = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie, location.href, JSON.stringify(history.state)];
    const text = (v: unknown): string => (v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? new TextDecoder().decode(v as ArrayBuffer) : (JSON.stringify(v, (_, x) => (x instanceof Map ? [...x] : x instanceof Set ? [...x] : x)) ?? ''));
    let stores = 0;
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((ok, no) => { const q = indexedDB.open(name!); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
      for (const s of db.objectStoreNames) {
        stores++;
        const all = await new Promise<unknown[]>((ok, no) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
        out.push(name!, ...all.map(text));
      }
      db.close();
    }
    for (const key of await caches.keys()) {
      const c = await caches.open(key);
      for (const q of await c.keys()) out.push(q.url, await (await c.match(q))!.text());
    }
    const walk = async (d: FileSystemDirectoryHandle): Promise<void> => {
      for await (const h of (d as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
        out.push(h.name);
        if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle);
        else out.push(await (await (h as FileSystemFileHandle).getFile()).text());
      }
    };
    await walk(await navigator.storage.getDirectory()).catch(() => {});
    return { text: out.join('\n'), stores };
  });

test('a company’s own file: checked, replayed, and found nowhere but in the page', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  const sent: string[] = [];
  // listened to, not routed: the page's own routes answer first, and a second one would see nothing
  page.context().on('request', (r) => sent.push(`${r.url()} ${r.postData() ?? ''}`));
  page.on('websocket', (w) => { sent.push(w.url()); w.on('framesent', (f) => sent.push(String(f.payload))); });
  await app.open('audit');
  await open(app);
  const line = (n: number, step: string, planned: string, actual: string, expected = '', got = '') => [`ZQXSHIPMENT${n}`, step, planned, actual, expected, got, 'ZQXPLACE'].join(',');
  const csv = [
    'Tracking No,Milestone,Scheduled Date,Completed On,Latest ETA,Updated At,City',
    // told on 3 March that it will come on the 12th in place of the 9th, and it does
    line(1, 'Picked up', '2026-03-02 10:00', '2026-03-02 10:00', '', '2026-03-02 11:00'), line(1, 'Delivered', '2026-03-09 12:00', '', '2026-03-12 12:00', '2026-03-03 10:00'), line(1, 'Delivered', '2026-03-09 12:00', '2026-03-12 12:00', '', '2026-03-12 13:00'),
    // on time; its expected date has no received time
    line(2, 'Picked up', '2026-03-02 10:00', '2026-03-02 10:00', '', '2026-03-02 11:00'), line(2, 'Delivered', '2026-03-05 12:00', '2026-03-05 11:00', '2026-03-05 11:00', ''),
    // never delivered, and the file runs past it
    line(3, 'Picked up', '2026-03-02 10:00', '2026-03-02 10:00', '', '2026-03-02 11:00'), line(3, 'Delivered', '2026-03-06 12:00', ''),
    line(4, 'Beamed up', '2026-03-06 12:00', '2026-03-06 12:00'),
  ].join('\n');
  await page.getByLabel('Company name').fill('ZQXCOMPANY');
  await page.getByLabel('Tracking history file').setInputFiles({ name: 'ZQXFILE.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByTestId('past-columns')).toContainText('ZQXFILE.csv');
  // a person looks at the columns, and says how it travels when the file does not
  const go = page.getByRole('button', { name: 'Replay the days' });
  await expect(page.getByLabel('Column for Planned date')).toHaveValue('Scheduled Date');
  await expect(page.getByLabel('Column for Received')).toHaveValue('Updated At');
  await expect(go).toBeDisabled();
  await page.getByLabel('I have checked the columns').check();
  await expect(go).toBeDisabled();
  await page.getByLabel('Mode for the whole file').selectOption('road');
  // changing a column asks for the check again
  await page.getByLabel('Column for Place').selectOption('');
  await expect(page.getByLabel('I have checked the columns')).not.toBeChecked();
  await page.getByLabel('Column for Place').selectOption('City');
  await page.getByLabel('I have checked the columns').check();
  await go.click();
  await expect(report(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('past-headline')).toContainText('Only 3 shipments could be judged: too few to say whether the app beats a plain rule. Missed 1 of 2 late shipments.');
  await expect(report(page)).not.toContainText('Made-up file');
  await expect(report(page).getByRole('table', { name: 'Missed' })).toContainText('ZQXSHIPMENT3');
  await expect(report(page).getByRole('table', { name: 'Missed' })).toContainText('Still not delivered when the file ends');
  await report(page).getByText('Rows with a problem, left out').click();
  await expect(report(page).getByRole('list', { name: 'Rows with a problem, left out' })).toContainText('Row 9: step "Beamed up" is not one the app knows');
  await expect(report(page)).toContainText('Expected dates not used: 1');

  // it is on the page, and in nothing the browser keeps or sent
  expect(await page.locator('body').innerText()).toContain('ZQXSHIPMENT3');
  await page.waitForTimeout(1500); // the app saves a moment after a change
  const during = await everythingKept(page);
  expect(during.text.length, 'the search saw what the app does keep').toBeGreaterThan(100);
  for (const m of MARKS) expect(during.text.includes(m), `${m} is kept nowhere during the run`).toBe(false);

  // the browser asks before the page goes, and then it is gone
  let asked = 0;
  page.on('dialog', (d) => { if (d.type() === 'beforeunload') asked++; void d.accept(); });
  await page.reload();
  expect(asked, 'the browser asked first').toBe(1);
  await open(app);
  await expect(report(page)).toHaveCount(0);
  await expect(page.getByTestId('past-columns')).toHaveCount(0);
  await expect(page.getByLabel('Company name')).toHaveValue('');
  const after = await everythingKept(page);
  const body = await page.content();
  for (const m of MARKS) expect(after.text.includes(m) || body.includes(m), `${m} is gone after the page is reloaded`).toBe(false);
  expect(sent.length, 'requests were watched').toBeGreaterThan(3);
  for (const m of MARKS) expect(sent.filter((x) => x.includes(m)), `${m} was never sent`).toEqual([]);
  expect(app.outside.filter((u) => !u.startsWith('https://fonts.googleapis.com/css2?')), 'nothing outside but the app’s own font list').toEqual([]);
  expect(app.errors).toEqual([]);
});

test('files that cannot be used say why, and clearing takes the file away', async ({ app }) => {
  const { page } = app;
  await app.open('audit');
  await open(app);
  const file = page.getByLabel('Tracking history file');
  await file.setInputFiles({ name: 'short.csv', mimeType: 'text/csv', buffer: Buffer.from('Shipment,Step,Actual date\nA,Delivered,2026-03-01') });
  await expect(page.getByTestId('past-columns')).toContainText('Choose a column for Planned date');
  await expect(page.getByRole('button', { name: 'Replay the days' })).toBeDisabled();
  await file.setInputFiles({ name: 'broken.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\u0003\u0004 this is not a workbook') });
  await expect(page.getByRole('alert')).toContainText('could not be read');
  await page.getByRole('button', { name: 'Clear the file' }).click();
  await expect(page.getByTestId('past-columns')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
