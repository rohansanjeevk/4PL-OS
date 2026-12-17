// Container choice (#180): with sample rate cards published, the Loading tab prices 20 ft, 40 ft, high cube
// and LCL for a sea group and a sea load, marks the cheapest that fits, and a person can set a load's
// container before it is tendered.
import { test, expect } from './fixtures';

test('container choice prices the options and sets a planned load’s container', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await page.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();

  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  for (let i = 0; i < 3; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();

  // plan a sea group as one load, with no tendering, so its container can still change
  const panel = main.locator('section[aria-label="Could travel together"]');
  const sea = panel.locator('div.rounded-\\[5px\\]').filter({ hasText: /× (20GP|40GP|40HC)/ });
  await expect(sea.first()).toBeVisible();
  await sea.first().getByRole('button', { name: 'Plan as one load' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Plan load$/ }).click();
  await expect(main.getByRole('button', { name: /^Loads & tenders \(\d+\)/ })).toBeVisible();

  await main.getByRole('button', { name: 'Loading', exact: true }).click();
  const loads = main.getByRole('complementary', { name: 'Loads to pack' });
  await loads.getByRole('button').filter({ hasText: '· Planning' }).filter({ hasText: /× (20GP|40GP|40HC)/ }).first().click();
  const box = main.getByTestId('box-choice');
  await expect(box).toBeVisible();
  const table = box.getByRole('table', { name: 'Container options' });
  for (const name of ['20 ft', '40 ft', '40 ft high cube', 'LCL (shared container)']) await expect(table).toContainText(name);
  await expect(table).toContainText('cheapest that fits');
  await expect(table).toContainText('card v1');
  await expect(box).toContainText('Choosing an option sets the load’s equipment before it is tendered.');

  // set another option: the load takes it and says who set it
  const use = table.getByRole('button', { name: /^Use / }).first();
  const label = ((await use.innerText()) ?? '').replace(/^Use /, '');
  await use.click();
  await expect(main.getByTestId('loading-plan')).toContainText(`Equipment set to ${label}`);
  await expect(loads).toContainText(label);
  expect(app.errors).toEqual([]);
});
