// The process map's cards (#1431): each Open button lands on the tab it names, in Analytics or in another app.
import { test, expect, loadDemo } from './fixtures';

const CARDS = [
  ['Open Cost to serve', 'analytics', 'Cost to serve'],
  ['Open Supply planning', 'analytics', 'Supply planning'],
  ['Open Emissions → Decarbonisation programme', 'analytics', 'Emissions'],
  ['Open Freight spend', 'analytics', 'Freight spend'],
  ['Open Contracts', 'analytics', 'Contracts'],
  ['Open S&OE weekly', 'analytics', 'S&OE weekly'],
  ['Open Inventory policy', 'analytics', 'Inventory policy'],
  ['Open Client lifecycle', 'analytics', 'Client lifecycle'],
  ['Open Risk & resilience', 'network', 'Risk & resilience'],
  ['Open Warehouse for customers', 'network', 'Warehouse for customers'],
  ['Open Payables & cash', 'audit', 'Payables & cash'],
] as const;

test('every card opens the tab it names', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  const main = page.locator('main');
  const toMap = async () => {
    await page.evaluate(() => (location.hash = 'analytics'));
    await main.getByRole('button', { name: 'Process map', exact: true }).click();
  };
  for (const [button, route, tab] of CARDS) {
    await toMap();
    await main.getByRole('region', { name: 'Processes' }).getByRole('button', { name: button, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#${route}$`));
    await expect(main.locator('nav [aria-current="page"]'), button).toContainText(tab);
  }
  await toMap();
  await main.getByRole('button', { name: 'Open Master data → Governance', exact: true }).click();
  await expect(main.locator('nav [aria-current="page"]')).toContainText('Master data');
  await expect(main.getByLabel('Master data governance').or(main.getByRole('heading', { name: /governance/i })).first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
