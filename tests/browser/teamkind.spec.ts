// The kind of team (#494): in the sandbox, practising as a shipper hides the 4PL-only screens and tabs (client
// updates, client billing, prospect audit, cost to serve, value delivered, client report pack, quotes, shared loads)
// and the revenue and margin measures, says the data is simulated, and switching back brings them all back.
import { test, expect, loadDemo } from './fixtures';

test('practising as a shipper hides the 4PL layer and says it is simulated', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open();
  const main = page.locator('main');
  const rail = page.getByRole('navigation', { name: 'Apps' });
  await expect(rail.getByRole('button', { name: /Client updates/ })).toBeVisible();
  await page.getByLabel('Practise as').selectOption('shipper');
  await expect(page.getByTestId('practice-shipper')).toContainText('simulated data');
  // the practice shipper's shipments, so the tower and Explore have something to show: the 4PL sample shipments
  // are hidden while practising as a shipper (#494, part 3), so the demo is loaded after the switch
  await loadDemo(app);
  await expect(rail.getByRole('button', { name: /Client updates/ })).toHaveCount(0);
  // the address of a hidden screen opens the tower
  await page.evaluate(() => (location.hash = 'clients'));
  // the tower, with or without practice shipments loaded
  await expect(main.locator('section[aria-label="Stock at risk"]').or(main.getByText('No shipments in the network yet')).first()).toBeVisible();
  await page.evaluate(() => (location.hash = 'shipments'));
  await expect(main.getByLabel('Client', { exact: true })).toContainText('All business units');
  // tabs
  await page.evaluate(() => (location.hash = 'audit'));
  await expect(main.getByRole('button', { name: /^Invoices/ })).toBeVisible();
  for (const t of [/^Client billing/, /^Prospect audit/]) await expect(main.getByRole('button', { name: t })).toHaveCount(0);
  await page.evaluate(() => (location.hash = 'orders'));
  await expect(main.getByRole('button', { name: /^Loads & tenders/ })).toBeVisible();
  for (const t of ['Quotes', 'Shared loads']) await expect(main.getByRole('button', { name: t, exact: true })).toHaveCount(0);
  await page.evaluate(() => (location.hash = 'analytics'));
  const views = main.getByRole('navigation', { name: 'Analytics views' });
  await expect(views.getByRole('button', { name: 'Dashboard' })).toBeVisible();
  for (const t of ['Cost to serve', 'Value delivered', 'Client report pack']) await expect(views.getByRole('button', { name: t, exact: true })).toHaveCount(0);
  await views.getByRole('button', { name: 'Explore', exact: true }).click();
  const measures = main.getByRole('group', { name: 'Measures' });
  await expect(measures.getByRole('button', { name: 'On time', exact: true })).toBeVisible();
  for (const m of ['Margin', 'Margin %', 'Revenue']) await expect(measures.getByRole('button', { name: m, exact: true })).toHaveCount(0);
  // the command bar offers no hidden screen
  await page.keyboard.press('Control+k');
  await expect(page.getByText('Go to Analytics', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  // back to a 4PL: everything returns
  await page.getByLabel('Practise as').selectOption('4pl');
  await expect(page.getByTestId('practice-shipper')).toHaveCount(0);
  await expect(rail.getByRole('button', { name: /Client updates/ })).toBeVisible();
  await expect(views.getByRole('button', { name: 'Cost to serve', exact: true })).toBeVisible();
  expect(app.errors).toEqual([]);
});
