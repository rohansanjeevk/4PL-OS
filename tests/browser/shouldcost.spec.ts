// Should-cost estimate per lane (#407): an admin enters a week's diesel price and a toll for a sandbox lane and a
// 32 ft truck; the Should-cost tab shows each input and the total, and the road rate card shows the estimate beside
// its contracted rate. The cost build-up itself is checked in tests/logic/shouldcosttest.ts.
import { test, expect, loadDemo } from './fixtures';

test('the should-cost estimate lists its inputs and sits beside a road rate card', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  // the sandbox may already have seeded sample rate cards (#430); press the button only when there are none
  const road = page.locator('tbody tr').filter({ hasText: 'Bhiwandi DC → Gurugram DC' }).first();
  const seed = page.getByRole('button', { name: 'Publish rate cards from current market quotes' });
  await expect(seed.or(road)).toBeVisible({ timeout: 30_000 });
  if (await seed.isVisible()) await seed.click();
  await expect(road).toBeVisible({ timeout: 30_000 });

  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  await page.getByRole('button', { name: 'Diesel prices' }).click();
  await page.getByLabel('A day in the week').fill(today);
  await page.getByLabel('Diesel ₹ per litre').fill('92.40');
  await page.getByRole('button', { name: 'Save the price' }).click();
  await expect(page.getByRole('heading', { name: 'Diesel is ₹92.40 a litre this week' })).toBeVisible();

  await page.getByRole('button', { name: 'Should-cost', exact: true }).click();
  await page.getByLabel('Lane', { exact: true }).selectOption({ label: 'Domestic FTL west→north' });
  const detail = page.getByTestId('should-cost-detail').first();
  await expect(detail).toContainText('Missing, not guessed');
  await expect(detail).toContainText('tolls from Bhiwandi DC to Gurugram DC');

  await page.getByLabel('Toll from').selectOption('BHW');
  await page.getByLabel('Toll to').selectOption('GGN');
  await page.getByLabel('Toll truck').selectOption('32 ft MXL (15 t)');
  await page.getByLabel('Toll ₹ a trip').fill('9200');
  await page.getByLabel('Toll plazas').fill('18');
  await page.getByLabel('Toll checked on').fill(today);
  await page.getByRole('button', { name: 'Save the toll' }).click();
  await expect(page.getByRole('table', { name: 'Tolls by lane and truck' })).toContainText('₹9,200');
  await expect(detail).toContainText('Estimate a trip');
  for (const part of ['Fuel', 'Tolls', 'Driver', 'Maintenance and tyres', 'Empty return', 'Transporter margin', '₹92.4/L']) await expect(detail).toContainText(part);

  await page.getByRole('button', { name: /^Rate cards/ }).click();
  // a card priced per truck shows one line per truck; the 32 ft line (or the any-truck line, estimated as 32 ft) has a total
  const line = road.getByTestId('should-cost').getByRole('button', { name: /^Should-cost( \((any truck, as )?32 ft MXL \(15 t\)\))?: ₹[\d,]+ \(estimate\)/ }).first();
  await expect(line).toBeVisible();
  await line.click();
  await expect(road.getByTestId('should-cost-detail')).toContainText(/The contracted rate is .* the estimate/);
  expect(app.errors).toEqual([]);
});
