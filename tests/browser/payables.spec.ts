// Payables and cash (#124): approved carrier invoices become payable, a payment run is drafted and approved.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('approved invoices are paid through a run a person approves', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  const approve = page.getByRole('button', { name: /^Approve \d+ clean$/ });
  await expect(approve).toBeEnabled({ timeout: 30_000 });
  await approve.click();
  await page.getByRole('button', { name: 'Payables & cash' }).click();
  await expect(page.getByTestId('pay-summary')).toContainText(/[1-9]\d* payables?/, { timeout: 30_000 });
  await expect(page.getByRole('table', { name: 'Cash by week' })).toContainText('and anything overdue');
  // freight still on its way is in this figure, so it is not called delivered (#1425)
  await expect(page.getByLabel('Payables and cash')).toContainText(/₹[\d,]+ of freight has no approved invoice yet, counting every leg that has started/);
  // TDS (#385): record one carrier with no PAN, so its invoices carry 20% TDS in the run
  const tds = page.getByRole('region', { name: 'TDS on carrier payments' });
  await expect(tds).toContainText('section 194C');
  const first = tds.getByTestId('tds-carrier').first();
  await expect(first).toContainText('Tax details not recorded');
  await first.getByRole('checkbox').uncheck();
  await first.getByRole('button', { name: 'Save' }).click();
  await expect(tds.getByTestId('tds-carrier').filter({ hasText: 'No PAN held' }).first()).toContainText('20%');
  await expect(page.getByTestId('pay-summary')).toContainText(/TDS to deposit/);
  await expect(page.getByRole('table', { name: 'Cash by week' })).toContainText('TDS to deposit');
  await page.getByLabel('Days ahead').fill('90');
  await page.getByRole('button', { name: 'Draft a payment run' }).click();
  const run = page.getByTestId('pay-run').first();
  await expect(run).toContainText('Draft: needs approval');
  await run.getByRole('button', { name: 'Approve the run' }).click();
  await expect(run).toContainText('Approved by');
  await expect(run).toContainText(/TDS, .* to pay/);
  // #562: after the approval, post it, make the payout instruction and send it to the simulated bank
  const steps = run.getByTestId('payout-steps');
  await steps.getByRole('button', { name: 'Post to accounting (simulated)' }).click();
  await expect(steps).toContainText('Posted to Simulated accounting system: SIM-JV-');
  await steps.getByRole('button', { name: 'Make the payout instruction' }).click();
  await expect(steps).toContainText('practice file, not for a bank');
  await steps.getByRole('button', { name: 'Send to the simulated bank' }).click();
  await expect(steps).toContainText('Bank reference SIMBANK-');
  // the per-invoice "less … TDS" text shows only for the first 12 lines of a run, so which invoices it lists depends on
  // the data; the run's TDS total above is the check that does not
  await expect(tds.getByRole('table', { name: 'TDS by quarter and carrier' })).toContainText('20%');
  await expect(page.getByText('Nothing is paid from here')).toBeVisible();
  expect(app.errors).toEqual([]);
});
