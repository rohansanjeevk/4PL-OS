// Lane tenders (#97): open a tender on the busiest lane, add practice bids, check the ranking and the checks
// on the award, then approve it and see the winning bids become rate cards.
import { test, expect, loadDemo } from './fixtures';

test('a lane tender runs from opening to an approved award', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Tenders', exact: true }).click();
  await page.getByRole('button', { name: 'New tender' }).click();
  const lanes = page.getByRole('table', { name: 'Lanes to tender' });
  await lanes.getByRole('checkbox').first().check();
  await page.getByRole('button', { name: /Open the tender on 1 lane/ }).click();
  await page.getByRole('button', { name: 'Add practice bids' }).click();
  await expect(page.getByText(/practice bids added \(simulated\)/)).toBeVisible();
  const bids = page.getByRole('region', { name: /^Bids on / });
  await expect(bids.getByText('practice bid').first()).toBeVisible();
  await expect(bids).toContainText('Estimated cost a shipment');
  await expect(bids).toContainText(/Suggested split, a month \(estimate\)/);
  // an award above a bid's capacity is refused before it can be approved
  const shares = bids.getByRole('spinbutton');
  await shares.first().fill('100');
  await expect(page.getByRole('region', { name: 'Award' })).toContainText(/more than the|add up to|share must be/);
  await expect(page.getByRole('button', { name: 'Approve the award' })).toBeDisabled();
  await page.getByRole('button', { name: 'Back to the suggested shares' }).click();
  await expect(page.getByRole('button', { name: 'Approve the award' })).toBeEnabled();
  await page.getByRole('button', { name: 'Approve the award' }).click();
  await expect(page.getByTestId('awarded')).toContainText('The winning bids are now the lanes’ rate cards.');
  expect(app.errors).toEqual([]);
});
