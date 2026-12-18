// Lanes the team defines (#370): the live workspace starts with no lanes and says so; an admin adds a lane in
// Network → Master data → Lanes; an order is planned on it and a client's quote request is recorded on it. The
// portal page itself needs Supabase (its route list comes from the same lane book, kernel/portalquote.ts).
import { test, expect } from './fixtures';

const pad = (n: number) => String(n).padStart(2, '0');
const local = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

test('an admin adds a lane in live, then plans an order and records a quote request on it', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Live', exact: true }).click();

  // no lanes yet: Orders says so and points to Setup
  await page.evaluate(() => (location.hash = 'orders'));
  await expect(main.getByRole('note').filter({ hasText: 'No lanes are set up in this workspace yet' })).toBeVisible();

  // a client to work for
  await page.evaluate(() => (location.hash = 'tower'));
  await page.getByPlaceholder('Registered name').fill('Acme Foods Pvt Ltd');
  await page.getByRole('button', { name: 'Add client' }).click();
  await expect(main).toContainText('Acme');

  // the lane, leg by leg
  await page.evaluate(() => (location.hash = 'network'));
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('button', { name: /^Lanes \(/ }).click();
  await expect(main).toContainText('No lanes yet');
  const form = main.getByRole('form', { name: 'New lane' });
  await form.getByLabel('Lane name').fill('Import ocean Shanghai to Pune');
  await form.getByRole('button', { name: 'Save lane' }).click();
  await expect(form.getByRole('list', { name: 'What to fix' })).toContainText('known place');
  const leg1 = form.locator('[aria-label="Lane leg 1"]');
  await leg1.getByLabel('Mode').selectOption('ocean');
  await leg1.getByLabel('From', { exact: true }).selectOption({ label: 'Shanghai' });
  await leg1.getByLabel('To', { exact: true }).selectOption({ label: 'Nhava Sheva (JNPT)' });
  await leg1.getByLabel('Transit hours').fill('380');
  await leg1.getByLabel('Customs clearance on arrival').check();
  await form.getByRole('button', { name: 'Add a leg' }).click();
  const leg2 = form.locator('[aria-label="Lane leg 2"]');
  await expect(leg2.getByLabel('From', { exact: true })).toHaveValue('INNSA');
  await leg2.getByLabel('To', { exact: true }).selectOption({ label: 'Pune plant' });
  await leg2.getByLabel('Transit hours').fill('14');
  await form.getByRole('button', { name: 'Save lane' }).click();
  const lanes = main.getByRole('table', { name: 'Lanes' });
  await expect(lanes).toContainText('Import ocean Shanghai to Pune');
  await expect(lanes).toContainText('Added by the team');
  await expect(lanes).not.toContainText('Sample');

  // an order on the lane, planned into a load
  await page.evaluate(() => (location.hash = 'orders'));
  await expect(main.getByRole('note').filter({ hasText: 'No lanes are set up' })).toHaveCount(0);
  await main.getByRole('button', { name: 'New order' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Lane: Import ocean Shanghai to Pune');
  await dlg.getByLabel('PO number').fill('PO-ACME-370');
  const now = Date.now();
  await dlg.getByLabel('Ready (origin local time)').fill(`${local(now + 3 * 864e5)}T09:00`);
  await dlg.getByLabel('Required by (date)').fill(local(now + 40 * 864e5));
  await dlg.getByRole('button', { name: 'Create order' }).click();
  await expect(dlg).toHaveCount(0);
  await main.getByLabel('Select PO-ACME-370').check();
  await main.getByRole('button', { name: 'Plan load' }).click();
  const plan = page.getByRole('dialog');
  await expect(plan.getByLabel('Route')).toContainText('Import ocean Shanghai to Pune');
  await plan.getByRole('button', { name: 'Plan load' }).click();
  await expect(plan).toHaveCount(0);
  await expect(main).toContainText('Import ocean Shanghai to Pune');

  // a client's request for a quote on the lane, recorded by the team
  await page.getByRole('button', { name: 'Quotes', exact: true }).click();
  const requests = main.getByRole('region', { name: 'Requests from clients' });
  await requests.getByRole('button', { name: 'Record a request' }).click();
  const ask = requests.getByRole('form', { name: 'Ask for a quote' });
  await expect(ask.getByLabel('Route')).toContainText('Shanghai → Pune plant, by ocean');
  await expect(ask.getByLabel('Route').locator('option')).toHaveCount(1);
  await ask.getByLabel('What the goods are').fill('Tinned tomatoes in cartons');
  await ask.getByLabel('Pieces').fill('900');
  await ask.getByLabel('Weight, kg').fill('18000');
  await ask.getByLabel('Volume, cubic metres').fill('30');
  await ask.getByRole('button', { name: 'Record the request' }).click();
  const row = requests.getByRole('table', { name: 'Quote requests' }).getByRole('row').filter({ hasText: 'Tinned tomatoes' });
  await expect(row).toContainText('New');

  // the sandbox still has the sample lanes, and none of the team's live lane
  await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
  await page.evaluate(() => (location.hash = 'network'));
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('button', { name: /^Lanes \(/ }).click();
  await expect(main.getByRole('table', { name: 'Lanes' })).toContainText('Import ocean CN→IN');
  await expect(main.getByRole('table', { name: 'Lanes' })).not.toContainText('Import ocean Shanghai to Pune');
  expect(app.errors).toEqual([]);
});
