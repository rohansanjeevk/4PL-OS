// The practice shipper (#494, part 2): practising as a shipper in the sandbox simulates Halden's shipments (its three
// plants as business units, its own carriers), says it is simulated, offers no margin in Peers or the Workbench, and
// the Academy has the shipper track but not the client billing lessons. Back as a 4PL, the sample clients return.
import { test, expect, loadDemo } from './fixtures';

test('practising as a shipper uses the practice shipper and hides revenue and margin', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open();
  const main = page.locator('main');
  await page.getByLabel('Practise as').selectOption('shipper');
  await expect(page.getByTestId('practice-shipper')).toContainText('Halden');
  await expect(page.getByTestId('practice-shipper')).toContainText('simulated data');

  // simulate shipments: they belong to the plants
  await page.evaluate(() => (location.hash = 'data'));
  await main.getByRole('button', { name: /^(Top up to 100 active|100 active shipments)/ }).click();
  await page.evaluate(() => (location.hash = 'shipments'));
  await expect.poll(async () => /HAL-\d{4}-\d{4}/.test(await main.innerText()), { timeout: 60_000, message: 'practice shipper shipments listed' }).toBe(true);
  const filter = main.getByLabel('Client', { exact: true });
  await expect(filter).toContainText('All business units');
  for (const p of ['Pune plant', 'Sriperumbudur plant', 'Manesar plant']) await expect(filter.locator('option', { hasText: p })).toHaveCount(1);
  await expect(filter.locator('option', { hasText: 'Kestrel' })).toHaveCount(0);

  // analytics: no margin to rank, no revenue or margin column
  await page.evaluate(() => (location.hash = 'analytics'));
  await page.getByRole('button', { name: 'Peers', exact: true }).click();
  const measure = main.locator('[aria-label="Peers"].scroll-y').getByLabel('Measure');
  await expect(measure.locator('option[value="onTime"]')).toBeAttached();
  await expect(measure.locator('option[value="marginPct"]')).toHaveCount(0);
  await expect(measure.locator('option', { hasText: /margin/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Workbench', exact: true }).click();
  await expect(main.getByText('A shipper team has no revenue or margin columns.')).toBeVisible();

  // the Academy: the shipper track, and no lesson on client billing
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  await expect(main.getByRole('article', { name: 'Track: Practising as a shipper' })).toBeVisible();
  await expect(main.locator('section[aria-label="Tracks"]').getByRole('listitem', { name: 'Lesson: Billing outside India: VAT and US sales tax' })).toHaveCount(0);

  // back to a 4PL: the sample clients and the billing lesson return
  await page.getByLabel('Practise as').selectOption('4pl');
  await expect(page.getByTestId('practice-shipper')).toHaveCount(0);
  await expect(main.locator('section[aria-label="Tracks"]').getByRole('listitem', { name: 'Lesson: Billing outside India: VAT and US sales tax' })).toHaveCount(1);
  await page.evaluate(() => (location.hash = 'shipments'));
  await expect(main.getByLabel('Client', { exact: true }).locator('option', { hasText: 'Kestrel' })).toHaveCount(1);
  expect(app.errors).toEqual([]);
});

// Part 3: the 4PL demo shipments are hidden (not deleted) while practising as a shipper, sample orders are the
// plants', and switching back to a 4PL brings the demo shipments back.
test('practising as a shipper hides the 4PL sample shipments and makes sample orders for the plants', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  const main = page.locator('main');
  const fourPl = /4PL-\d{4}-\d{4}/;
  await page.evaluate(() => (location.hash = 'shipments'));
  await expect.poll(async () => fourPl.test(await main.innerText()), { timeout: 30_000, message: '4PL demo shipments listed' }).toBe(true);

  await page.getByLabel('Practise as').selectOption('shipper');
  await expect(page.getByTestId('practice-shipper')).toContainText('come back when you practise as a 4PL again');
  await expect.poll(async () => fourPl.test(await main.innerText()), { timeout: 30_000, message: '4PL demo shipments hidden' }).toBe(false);

  await page.evaluate(() => (location.hash = 'orders'));
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  const rows = main.locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  await expect(main.locator('tbody tr', { hasText: /PO-HAL-/ }).filter({ hasText: /(Pune|Sriperumbudur|Manesar) plant/ }).first()).toBeVisible();
  await expect(main.locator('tbody tr', { hasText: /Kestrel|Aurum|Northwind|Velo/ })).toHaveCount(0);

  await page.getByLabel('Practise as').selectOption('4pl');
  await page.evaluate(() => (location.hash = 'shipments'));
  await expect.poll(async () => fourPl.test(await main.innerText()), { timeout: 30_000, message: '4PL demo shipments back' }).toBe(true);
  expect(app.errors).toEqual([]);
});
