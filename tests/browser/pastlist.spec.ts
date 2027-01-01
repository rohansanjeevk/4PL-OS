// Which shipments came after the promised day, from a company's own list (#1405): the answer first, a question before any figure
// where the file is in doubt, and the file found nowhere else.
import type { Page } from '@playwright/test';
import { test, expect, type App } from './fixtures';

const shots = process.env.SHOTS;
async function open(app: App) {
  await app.open('audit');
  await app.page.getByRole('button', { name: 'Prospect audit', exact: true }).click();
  await app.page.getByRole('button', { name: 'Late deliveries', exact: true }).click();
  await expect(app.page.getByRole('heading', { name: 'Which shipments came after the promised day' })).toBeVisible();
}
const report = (p: Page) => p.getByTestId('list-report');
const headline = (p: Page) => p.getByTestId('list-headline');
const file = (p: Page) => p.getByLabel('Shipment list file');
const csv = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const OWN = ['LR No,Transporter,From,To,Promised Date,Delivered On,Status', 'QZ1,Qzcarrier,Pune,Delhi,03-Nov-2026,03-Nov-2026,Delivered', 'QZ2,Qzcarrier,Pune,Delhi,04-Nov-2026,09-Nov-2026,Delivered', 'QZ2,Qzcarrier,Pune,Delhi,04-Nov-2026,09-Nov-2026,Delivered', 'QZ3,Qzcarrier,Pune,Delhi,05-Nov-2026,,', 'QZ4,Qzcarrier,Pune,Delhi,05-Nov-2026,08-Nov-2026,Cancelled'].join('\n');

test('the made-up list: the answer first, any day to look back at, and what a list can’t tell', async ({ app }) => {
  const { page: p } = app;
  test.setTimeout(180_000);
  await open(app);
  await p.getByRole('button', { name: 'Try a made-up list' }).click();
  await expect(headline(p)).toHaveText(/^\d+ of \d+ shipments arrived after the promised day, half of them by \d+ days? or more\.$/);
  await expect(report(p)).toContainText('Made-up list: every shipment and carrier in it is invented');
  await expect(p.getByTestId('list-rule')).toContainText('Times are not used, and nothing is allowed for');
  // the day is worded as what happened, and it moves
  const day = p.getByTestId('list-day');
  await expect(day).toHaveText(/^On \d+ \w+ \d{4}, \d+ shipments were past their promised day and had not arrived\.$/);
  await expect(p.getByTestId('list-days')).toContainText('It does not say that anybody knew it on the day');
  // a shipment with no delivery date is a question on a line of its own
  await expect(p.getByTestId('list-open')).toContainText(/\d+ shipments have no delivery date, and the promised day has passed\. Did they arrive\?.*not counted as late/);
  const carriers = report(p).getByRole('table', { name: 'By carrier' });
  await expect(carriers.getByRole('row').filter({ hasText: 'Konkan Roadways' })).toContainText('Late more often than the others');
  await expect(carriers.getByText('Late more often than the others').filter({ visible: true })).toHaveCount(1);
  await expect(report(p)).not.toContainText(/prospect|NaN|undefined|Infinity/i);
  const wait = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Download Excel' }).click();
  expect((await wait).suggestedFilename()).toMatch(/^deliveries-against-the-promised-day.*\.xlsx$/);
  for (const [w, h] of [[1440, 1000], [390, 844]] as const)
    for (const scheme of ['light', 'dark'] as const) {
      await p.setViewportSize({ width: w, height: h });
      await p.emulateMedia({ colorScheme: scheme });
      await p.waitForTimeout(300);
      const wide = await report(p).evaluate((e) => [...e.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > innerWidth + 1).slice(0, 4).map((x) => `${x.tagName} ${x.className}`));
      expect.soft(wide, `${w}: nothing runs off the side`).toEqual([]);
      if (!shots) continue;
      for (const [part, at] of [['top', report(p)], ['days', p.getByTestId('list-days')], ['carriers', carriers], ['cannot', p.getByTestId('list-cannot')]] as const) {
        await at.evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await p.waitForTimeout(150);
        await p.screenshot({ path: `${shots}/list-${part}-${scheme}-${w}.png` });
      }
    }
  const before = await day.textContent();
  await p.getByLabel('Day', { exact: true }).press('Home');
  await expect(day).not.toHaveText(before!);
  await p.getByLabel('Day', { exact: true }).press('End');
  await expect(day).toHaveText(/^On \d+ \w+ \d{4}, every shipment past its promised day had arrived\.$/);
  // and the way on is the replay of the tracking updates
  await p.getByTestId('list-cannot').getByRole('button', { name: 'Add your tracking updates to see that' }).click();
  await expect(p.getByRole('heading', { name: 'Late warnings on a company’s own past' })).toBeVisible();
  expect(app.errors).toEqual([]);
});

test('a company’s own list on a phone: read, answered, counted once, and kept nowhere', async ({ app }) => {
  const { page: p } = app;
  const sent: string[] = [];
  p.context().on('request', (r) => sent.push(`${r.url()} ${r.postData() ?? ''}`));
  await open(app);
  await p.setViewportSize({ width: 390, height: 844 });
  await file(p).setInputFiles(csv('qzlist.csv', OWN));
  await expect(p.getByTestId('list-read')).toContainText('4 shipments from 1 carrier, November 2026. 2 have both dates and can be judged.');
  await expect(p.getByTestId('list-read')).toContainText('promised from Promised Date, delivered from Delivered On. 1 row is more of a shipment already counted.');
  await expect(headline(p)).toHaveText('1 of 2 shipments arrived after the promised day.');
  await expect(headline(p)).toBeInViewport({ ratio: 1 });
  await expect(p.getByTestId('list-figures')).toBeInViewport({ ratio: 1 });
  await expect(p.getByTestId('list-open')).toContainText('1 shipment has no delivery date, and the promised day has passed. Did it arrive?');
  await expect(p.getByTestId('list-left')).toContainText('1: cancelled, by its status');
  await expect(report(p).getByRole('table', { name: 'By carrier' })).toContainText('Too few to compare');
  if (shots) await p.screenshot({ path: `${shots}/list-own-390.png` });
  await p.waitForTimeout(1500);
  const held = await p.evaluate(async () => {
    const out = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie];
    for (const d of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((y, n) => { const q = indexedDB.open(d.name!); q.onsuccess = () => y(q.result); q.onerror = () => n(q.error); });
      for (const s of db.objectStoreNames) out.push(JSON.stringify(await new Promise((y) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => y(q.result); q.onerror = () => y(null); })));
      db.close();
    }
    return out.join('\n');
  });
  expect(held).not.toMatch(/QZ1|Qzcarrier|qzlist/i);
  expect(sent.length, 'requests were watched').toBeGreaterThan(3);
  expect(app.outside.filter((u) => !u.startsWith('https://fonts.googleapis.com/css2?')), 'nothing outside but the app’s own font list').toEqual([]);
  expect(sent.filter((x) => /qz/i.test(decodeURIComponent(x)))).toEqual([]);
  expect(app.errors).toEqual([]);
});

test('in doubt it asks, and shows no figure until it is answered', async ({ app }) => {
  const { page: p } = app;
  await open(app);
  await p.setViewportSize({ width: 390, height: 844 });
  const questions = p.getByTestId('list-questions');
  // an ETA may have moved with the shipment
  await file(p).setInputFiles(csv('eta.csv', 'Ref,ETA,Delivered on\nA,2026-11-03,2026-11-09\nB,2026-11-04,2026-11-04'));
  await expect(questions).toBeFocused();
  await expect(questions).toContainText('Is “ETA” the day first promised?');
  await expect(questions).toBeInViewport({ ratio: 1 });
  await expect(report(p)).toHaveCount(0);
  if (shots) await p.screenshot({ path: `${shots}/list-question-390.png` });
  await questions.getByRole('button', { name: 'Not sure' }).click();
  await expect(questions).toContainText('So no late figure is shown.');
  await expect(report(p)).toHaveCount(0);
  await questions.getByRole('button', { name: 'Yes, as first promised' }).click();
  await expect(headline(p)).toHaveText('1 of 2 shipments arrived after the promised day.');
  // 03/04 is asked with a date of the file's own
  await file(p).setInputFiles(csv('order.csv', 'Ref,Promised date,Delivered on\nA,03/04/2026,05/04/2026'));
  await expect(questions).toContainText('What day is 03/04/2026?');
  await expect(report(p)).toHaveCount(0);
  await questions.getByRole('button', { name: '3 Apr 2026' }).click();
  await expect(headline(p)).toContainText('2 days after the promised day');
  // a reference used again months later is left out, and the rest is answered
  await file(p).setInputFiles(csv('legs.csv', 'Ref,Promised date,Delivered on\nA,2026-06-03,2026-06-05\nA,2026-11-10,2026-11-10\nB,2026-11-03,2026-11-03\nC,2026-11-03,2026-11-04'));
  await expect(headline(p)).toHaveText('1 of 2 shipments arrived after the promised day.');
  await questions.getByRole('button', { name: 'Separate shipments' }).click();
  await expect(headline(p)).toHaveText('2 of 4 shipments arrived after the promised day.');
  // a file of something else: what was looked for, and another file
  await file(p).setInputFiles(csv('junk.csv', 'Name,City\nRavi,Pune'));
  await expect(p.getByTestId('list-columns')).toContainText('This does not look like a list of shipments. We looked for shipment reference, promised delivery date, actual delivery date in the headings of junk.csv');
  await expect(p.getByTestId('list-columns').locator('select')).toHaveCount(3);
  await expect(report(p)).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
