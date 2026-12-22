// Client contracts and quarterly reviews (#126): the sample agreement is read with each term tied to its
// passage, an admin saves it, the terms come into force, and the quarterly review is built against them.
import { test, expect, loadDemo } from './fixtures';

test('a client contract is read, saved and reviewed', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('clients');
  await page.getByLabel('Client', { exact: true }).selectOption('AUR');
  await page.getByRole('tab', { name: /^Contract/ }).click();
  const tab = page.getByLabel('Client contract');
  await expect(tab).toContainText('No contract on record');
  await tab.getByRole('button', { name: 'Use the sample agreement' }).click();
  await tab.getByRole('button', { name: 'Read with rules' }).click();
  const read = page.getByLabel('Terms read');
  await expect(read).toContainText('13 terms read by rules, 1 unclear');
  await expect(read).toContainText('Penalty cap: ₹1,50,000 per shipment');
  await expect(read).toContainText('Service credits are capped at INR 1,50,000 per shipment');
  await expect(read).toContainText('Unclear: The penalty is left open');
  await read.getByRole('button', { name: 'Put the ticked terms in the form' }).click();
  await expect(tab.getByLabel('Late by air after')).toHaveValue('4');
  await tab.getByRole('button', { name: 'Save the contract' }).click();
  const terms = page.getByRole('table', { name: 'Contract terms' });
  await expect(terms).toContainText('LSA-2026-0193');
  await expect(terms).toContainText('95%');
  await expect(terms).toContainText('Invoices are payable within 60 days of the invoice date');
  await expect(tab).toContainText('Saved by');
  await expect(page.getByLabel('Penalty totals')).toContainText('Due under the contract');
  await page.getByRole('tab', { name: 'Quarterly review' }).click();
  const review = page.getByLabel('Quarterly review');
  await expect(review).toContainText('Aurum Pharma: quarterly review');
  await expect(review).toContainText('every shipment and figure in this pack is simulated');
  await expect(review).toContainText('4 hours after plan by air');
  await expect(review).toContainText('₹20,000 per late delivery');
  await expect(review).toContainText('sends nothing');
  // #489: the share panel for the client portal; the sandbox never reaches a client
  const share = page.getByTestId('share-client-report');
  await expect(share).toContainText('live workspace only');
  await expect(share.getByRole('button', { name: 'Share scorecard and value report' })).toBeDisabled();
  await expect(share.getByLabel('Scorecard preview')).toContainText('On-time target');
  expect(app.errors).toEqual([]);
});
