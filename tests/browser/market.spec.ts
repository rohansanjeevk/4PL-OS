// Market rate benchmarks (#398): a road truckload figure and a trend index entered by hand show beside the rate card,
// a carrier above the margin is flagged, and the import offers market sheets. The comparisons are in tests/logic/markettest.ts.
import { test, expect, loadDemo } from './fixtures';

test('a road truckload figure and a trend index show beside rate cards, and a carrier above market is flagged', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  // the sandbox may already have seeded sample cards (#430); publish them only when it has not
  const seed = page.getByRole('button', { name: 'Publish rate cards from current market quotes' });
  if (await seed.isVisible().catch(() => false)) await seed.click();
  await expect(page.locator('tbody tr').filter({ hasText: 'Road' }).first()).toBeVisible({ timeout: 30_000 });

  await app.open('analytics');
  await page.getByRole('button', { name: 'Freight spend', exact: true }).click();
  const view = page.locator('[aria-label="Freight spend"].scroll-y');
  await expect(page.getByTestId('above-market')).toContainText('No carrier');
  const enter = async (f: { source: string; unit: string; lane: string; value: string; ago: number; truck?: string }) => {
    await view.getByRole('button', { name: 'Enter a market figure' }).click();
    const form = page.getByLabel('New market figure');
    await form.getByLabel('Source').fill(f.source);
    await form.getByLabel('Unit').selectOption({ label: f.unit });
    await form.getByLabel('Our lane').selectOption({ label: f.lane });
    if (f.truck) await form.getByLabel('Truck type').fill(f.truck);
    await form.getByLabel('Value').fill(f.value);
    // days back from the workspace's own today (the form's default), which the sandbox clock sets
    const today = Date.parse((await form.getByLabel('Figure is for').inputValue()) + 'T00:00:00Z');
    await form.getByLabel('Figure is for').fill(new Date(today - f.ago * 864e5).toISOString().slice(0, 10));
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(view.getByText('Market figure saved.')).toBeVisible();
  };
  // a figure far below any contract, so every road card on the lane is above the margin
  await enter({ source: 'Road spot survey', unit: 'per trip', lane: 'Nhava Sheva (JNPT) → Bhiwandi DC', value: '100', ago: 1, truck: '32 ft MXL' });
  await enter({ source: 'Road freight index', unit: 'trend index', lane: 'Every lane in the mode', value: '100', ago: 400 });
  await enter({ source: 'Road freight index', unit: 'trend index', lane: 'Every lane in the mode', value: '110', ago: 2 });
  await expect(page.getByTestId('above-market')).toContainText('Road spot survey');
  await expect(page.getByTestId('benchmarks')).toContainText('Road freight index');
  await expect(page.getByTestId('benchmarks')).toContainText('2 figures');

  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await page.getByLabel('Filter rate cards').fill('Bhiwandi');
  // the card on the lane of the figure (other Bhiwandi lanes show only the trend estimate)
  const m = page.getByTestId('card-market').filter({ hasText: 'Road spot survey' }).first();
  await expect(m).toContainText('Road spot survey');
  await expect(m).toContainText('above market');
  await expect(m).toContainText('At today’s market (estimate');

  await app.open('analytics');
  await page.getByRole('button', { name: 'Freight spend', exact: true }).click();
  await view.getByRole('button', { name: 'Import from Excel or CSV' }).click();
  await expect(page.getByRole('radio', { name: 'Market rates' })).toBeVisible();
  expect(app.errors).toEqual([]);
});
