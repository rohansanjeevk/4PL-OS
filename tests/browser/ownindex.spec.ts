// Own market index (#405): practice bids on a lane tender and approved practice invoices show as weekly medians
// with ranges, kept in separate series, marked simulated, and contracted rates are set against the index.
import { test, expect, loadDemo } from './fixtures';

test('own index: weekly medians from bids and paid invoices, series apart, rate cards compared', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await page.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  const approve = page.getByRole('button', { name: /^Approve \d+ clean$/ });
  await expect(approve).toBeEnabled({ timeout: 30_000 });
  await approve.click();
  await app.open('analytics');
  await page.getByRole('button', { name: 'Tenders', exact: true }).click();
  await page.getByRole('button', { name: 'New tender' }).click();
  await page.getByRole('table', { name: 'Lanes to tender' }).getByRole('checkbox').first().check();
  await page.getByRole('button', { name: /Open the tender on 1 lane/ }).click();
  await page.getByRole('button', { name: 'Add practice bids' }).click();
  await expect(page.getByText(/practice bids added \(simulated\)/)).toBeVisible();

  await page.getByRole('button', { name: 'Own index', exact: true }).click();
  const view = page.locator('[aria-label="Own market index"].scroll-y');
  await expect(view).toContainText('Internal: never shown to a client');
  await expect(view).toContainText('Practice workspace: these prices are simulated');
  await expect(page.getByTestId('ownindex-summary')).toContainText(/\d+ lane weeks from \d+ prices/, { timeout: 30_000 });
  const t = page.getByRole('table', { name: 'Own index by lane and week' });
  // the three series side by side, never one total
  for (const h of ['Tender bids', 'Load tenders accepted', 'Invoices paid']) await expect(t.getByRole('columnheader', { name: h })).toBeVisible();
  await expect(t).toContainText(/\d{4}-W\d{2}/);
  await expect(t).toContainText(/₹[\d,]+ \((likely range|lowest to highest) ₹[\d,]+ to ₹[\d,]+; \d+ prices, \d+ carriers\)/);
  // one series alone
  await view.getByRole('button', { name: 'Invoices paid', exact: true }).click();
  await expect(t.getByRole('columnheader', { name: 'Tender bids' })).toHaveCount(0);
  await expect(t.getByRole('columnheader', { name: 'Invoices paid' })).toBeVisible();
  await expect(t).toContainText(/₹[\d,]+|Too few prices/);
  await view.getByRole('button', { name: 'All three, side by side' }).click();
  const cmp = page.getByTestId('ownindex-compare');
  // the busiest lane may be a road lane, whose trips by truck type are compared once #398 adds road units
  await expect(cmp).toContainText(/% (above|below) the own index|at the own index|No lane has both a usable week/);
  expect(app.errors).toEqual([]);
});
