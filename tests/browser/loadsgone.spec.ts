// An on-demand file that did not arrive, with the connection gone for a moment, can be asked for again without a reload (#2205), in
// the artifact as Parcel builds it. Screens offer "Try again". Everything that needs the spreadsheet library says so and works at the
// next press: a button that makes a file never does nothing, and a person's file is never blamed for it.
import type { Locator } from '@playwright/test';
import { test, expect, loadDemo, type App } from './fixtures';
import { book, NO_READER } from './_checksite';

const NO_FILE = 'The Excel file could not be made. Check your connection and press it again.';
const said = (l: Locator, text: string, name: string) => expect.soft(l.getByText(text).first(), name).toBeVisible({ timeout: 4000 });
const importer = async (app: App) => {
  await app.open();
  await app.page.evaluate(() => (location.hash = 'network'));
  const main = app.page.locator('main');
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('button', { name: 'Import from Excel' }).click();
  const imp = main.getByRole('region', { name: 'Import from Excel' });
  await expect(imp.getByRole('button', { name: 'Download a blank template' })).toBeVisible();
  return imp;
};

for (const name of ['Download a blank template', 'Export what is here', 'Try a sample file'])
  test(`the importer: ${name}`, async ({ app, context }) => {
    const imp = await importer(app);
    const button = imp.getByRole('button', { name });
    await context.setOffline(true);
    await button.click();
    await said(imp, NO_FILE, name);
    await context.setOffline(false);
    if (name.startsWith('Try')) {
      await button.click();
      await expect(imp).toContainText('sample-clients.xlsx');
    } else {
      const [d] = await Promise.all([app.page.waitForEvent('download'), button.click()]);
      expect(d.suggestedFilename()).toMatch(/\.xlsx$/);
    }
    await expect(imp.getByText(NO_FILE)).toHaveCount(0);
  });

test('parcels: the sample rate sheet and the sample invoice', async ({ app, context }) => {
  test.setTimeout(120_000);
  const { page } = app;
  const box = page.getByTestId('parcels');
  const go = async () => {
    await page.evaluate(() => (location.hash = 'orders'));
    await page.locator('main').getByRole('button', { name: 'Parcels', exact: true }).click();
    await expect(box).toContainText('Small shipments by courier');
  };
  await app.open();
  await go();
  const sheet = box.getByRole('button', { name: 'Try the sample sheet' });
  await context.setOffline(true);
  await sheet.click();
  await said(box, NO_FILE, 'the sample sheet');
  await context.setOffline(false);
  await sheet.click();
  await expect(box).toContainText('Sample rate sheet: made-up carriers');
  await box.getByRole('button', { name: 'Publish 3 services' }).click();
  await box.getByRole('button', { name: 'Add practice history' }).click();
  await expect(box).toContainText('practice parcels with deliveries written');
  // a booked parcel, for a carrier's sample invoice to be about
  await box.getByRole('button', { name: 'Rate shop' }).click();
  await box.getByLabel('To pincode').fill('560034');
  await box.getByTestId('parcel-shop-row').first().getByRole('radio').check();
  await box.getByLabel('Reason for the choice').fill('Cheapest');
  await box.getByRole('button', { name: /^Book with / }).click();
  await expect(box).toContainText(/Booked P-/);
  // opened again, so that the library is not there yet
  await page.reload();
  await go();
  await box.getByRole('button', { name: /^Invoice audit/ }).click();
  const bill = box.getByRole('button', { name: /^Try a sample invoice from / }).first();
  await expect(bill).toBeVisible();
  await context.setOffline(true);
  await bill.click();
  await said(box, NO_FILE, 'the sample invoice');
  await context.setOffline(false);
  await bill.click();
  await expect(box).toContainText('Sample invoice: made up from practice parcels');
});

test('the carrier review pack and the emissions questionnaire', async ({ app, context }) => {
  test.setTimeout(180_000);
  const { page } = app;
  const main = page.locator('main');
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: '90 days' }).click();
  for (const [tab, id, name] of [['Carriers', 'carrier-review', 'Download (Excel)'], ['Emissions', 'brsr-export', 'Download for the questionnaire (Excel)']] as const) {
    await main.getByRole('button', { name: tab, exact: true }).click();
    const box = main.getByTestId(id);
    const button = box.getByRole('button', { name });
    await expect(button).toBeVisible({ timeout: 20_000 });
    await context.setOffline(true);
    await button.click();
    await said(box, NO_FILE, name);
    await context.setOffline(false);
  }
  const [d] = await Promise.all([page.waitForEvent('download'), main.getByTestId('brsr-export').getByRole('button', { name: 'Download for the questionnaire (Excel)' }).click()]);
  expect(d.suggestedFilename()).toMatch(/^transport-emissions-.*\.xlsx$/);
  await main.getByRole('button', { name: 'Carriers', exact: true }).click();
  const [e] = await Promise.all([page.waitForEvent('download'), main.getByTestId('carrier-review').getByRole('button', { name: 'Download (Excel)' }).click()]);
  expect(e.suggestedFilename()).toMatch(/^carrier-review-.*\.xlsx$/);
});

// where a person brings a workbook of their own: the address, the buttons that lead there, and the file's control
const READERS: [string, string, (string | RegExp)[], string][] = [
  ['the importer', 'network', [/^Master data/, 'Import from Excel'], 'Spreadsheet file'],
  ['parcel rates', 'orders', ['Parcels'], 'Rate sheet file'],
  ['the sales history', 'analytics', ['Demand planning'], 'Sales history file'],
  ['the freight budget', 'analytics', ['Freight budget'], 'Budget file'],
  ['connect your data', 'intake', ['Connect your data'], 'Your spreadsheet'],
];
for (const [name, at, path, label] of READERS)
  test(`a workbook for ${name}: the reader is named, not the file`, async ({ app, context }) => {
    test.setTimeout(120_000);
    const { page } = app;
    const main = page.locator('main');
    await app.open(at);
    for (const b of path) await main.getByRole('button', { name: b, exact: typeof b === 'string' }).first().click();
    const input = main.getByLabel(label);
    await expect(input).toBeAttached({ timeout: 20_000 });
    const mine = await book('mine.xlsx', [['Zed', 'Yod'], ['1', '2']]);
    await context.setOffline(true);
    await input.setInputFiles(mine);
    await said(main, NO_READER, name);
    // the same file can be chosen again: a control that still holds it would not stir
    expect.soft(await input.inputValue(), 'the control is empty again').toBe('');
    await context.setOffline(false);
    await input.setInputFiles(mine);
    await page.waitForTimeout(1000); // it is not said again a moment later
    await expect(main.getByText(NO_READER)).toHaveCount(0);
  });

test('a screen whose file does not arrive says so, and opens with Try again, without a reload', async ({ app }) => {
  const { page } = app;
  const main = page.locator('main');
  let blocked = true;
  const asked: string[] = [];
  page.on('request', (r) => /\/Radar\.[^/]*\.js$/.test(r.url()) && asked.push(r.url()));
  await page.route(/\/Radar\.[^/]*\.js$/, (r) => (blocked ? r.abort() : r.continue()));
  await app.open();
  await page.evaluate(() => void ((window as unknown as { same: boolean }).same = true));
  await page.evaluate(() => (location.hash = 'radar'));
  const failed = page.getByTestId('screen-failed');
  await expect(failed).toContainText('This screen could not load.');
  await page.waitForTimeout(1000);
  const before = asked.length;
  expect(before, 'it does not keep asking by itself').toBeLessThanOrEqual(2);
  // still gone: the same words again, and not an endless wait
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => asked.length).toBeGreaterThan(before);
  await expect(failed).toContainText('This screen could not load.');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/screen-failed.png` });
  blocked = false;
  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(failed).toHaveCount(0);
  await expect(main.getByRole('heading').first()).toBeVisible();
  const after = asked.length;
  await page.evaluate(() => (location.hash = 'shipments'));
  await page.evaluate(() => (location.hash = 'radar'));
  await expect(main.getByRole('heading').first()).toBeVisible();
  expect(asked.length, 'a file that arrived is not asked for again').toBe(after);
  expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same), 'the page was not reloaded').toBe(true);
});
