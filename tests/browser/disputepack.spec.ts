// Freight audit dispute packs (#415): a flagged sample invoice opens a dispute with its evidence, what the OS does not
// hold, a rule-based letter marked as practice data and the export; recording the dispute keeps the letter and what
// was attached on the invoice. Building the pack and the missing list are checked in tests/logic/disputetest.ts.
import { test, expect, loadDemo } from './fixtures';

test('a flagged invoice gets a dispute pack, and the letter and attachments are recorded', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await page.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await page.getByRole('button', { name: 'To review' }).click();
  // the sample invoices are seeded by hash: pick one the audit flagged over contract, whatever its number
  const flagged = page.locator('li button').filter({ hasText: 'over contract' }).first();
  await expect(flagged).toBeVisible({ timeout: 30_000 });
  await flagged.click();
  await page.getByRole('button', { name: /^Dispute \d+ lines?/ }).click();
  const dialog = page.getByRole('dialog');
  const pack = dialog.getByTestId('dispute-pack');
  await expect(pack).toBeVisible();
  await expect(pack).toContainText('Practice data');
  await expect(pack.getByTestId('pack-line').first()).toBeVisible();
  // what the OS does not hold is counted (sample rate cards were not read from a contract, so they carry no passage)
  await expect(pack).toContainText(/\d+ items? to attach, \d+ not held/);
  await expect(dialog.getByLabel('Dispute text')).toHaveValue(/practice data/i);
  await expect(dialog.getByLabel('Dispute text')).toHaveValue(/Total in dispute/);
  await expect(dialog.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download the evidence list' })).toBeVisible();
  await expect(dialog.getByText('Nothing is sent from the OS')).toBeVisible();
  await dialog.getByRole('button', { name: 'Record dispute' }).click();
  await page.getByRole('button', { name: 'Disputed', exact: true }).click();
  const rec = page.getByTestId('dispute-recorded');
  await expect(rec).toBeVisible();
  await expect(rec).toContainText(/Letter drafted by the rules · \d+ items? attached · \d+ not held/);
  expect(app.errors).toEqual([]);
});
