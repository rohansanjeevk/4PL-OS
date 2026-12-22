// Recovery ledger and gainshare (#566): a case raised by hand and realised by a credit note, the month's statement
// with the agreed share, the share invoice in client billing, and practice recoveries with a chase draft.
import { test, expect } from './fixtures';

test('a recovery realised, the gainshare statement and the share invoice', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await app.open('audit');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Recoveries', exact: true }).click();
  const rec = page.getByTestId('recoveries');
  await expect(rec).toBeVisible();

  // raise by hand and realise with a credit note
  await rec.getByRole('button', { name: 'Raise a case by hand' }).click();
  await rec.getByLabel('Type').selectOption('service-failure');
  await rec.getByLabel('Client').first().selectOption('KES');
  await rec.getByLabel('Amount asked').fill('10000');
  await rec.getByLabel('What is asked back').fill('Missed delivery window credit');
  await rec.getByRole('button', { name: 'Raise case', exact: true }).click();
  const detail = page.getByTestId('recovery-case');
  await expect(detail).toContainText('Missed delivery window credit');
  await expect(detail).toContainText('Raised');
  await detail.getByLabel('Money back reference').fill('CN-778');
  await detail.getByRole('button', { name: 'Record money back' }).click();
  await rec.getByRole('button', { name: 'All', exact: true }).click();
  await expect(detail).toContainText('Realised: ₹10,000, credit note received, reference CN-778');

  // the statement: terms set by the admin, the share of what came back
  await rec.getByRole('button', { name: 'Gainshare statement' }).click();
  await rec.getByLabel('Client').selectOption('KES');
  await rec.getByRole('button', { name: 'Change terms' }).click();
  await rec.getByLabel('Share %', { exact: true }).fill('20');
  await rec.getByRole('button', { name: /^Save from/ }).click();
  await expect(page.getByTestId('gainshare-terms')).toContainText('20% of realised recoveries');
  await expect(page.getByTestId('gainshare-statement')).toContainText('Service failure credit');
  await expect(page.getByTestId('gainshare-fee')).toHaveText('₹2,000');
  await rec.getByRole('button', { name: "Client's copy" }).click();
  await expect(rec).not.toContainText(/margin/i);
  // sharing with the client portal (#569) is for the live workspace only: the sandbox never reaches a client
  await expect(rec.getByRole('button', { name: 'Share with the client portal' })).toBeDisabled();
  await expect(page.getByTestId('share-statement')).toContainText('live workspace only');
  await rec.getByRole('button', { name: 'Team view' }).click();
  await rec.getByRole('button', { name: 'Draft the share invoice' }).click();
  await expect(rec).toContainText('Share invoice drafted in Client billing');
  await expect(rec).toContainText(/Billed on INV-/);

  // the share invoice is in client billing, for a person to approve
  await main.getByRole('button', { name: /^Client billing/ }).click();
  await main.getByRole('button', { name: /^INV-KESTRE-/ }).first().click();
  await expect(main).toContainText(/Share of ₹10,000 recovered from carriers/);
  expect(app.errors).toEqual([]);
});

test('practice recoveries, ageing, a chase draft and the value view', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await app.open('audit');
  await page.locator('main').getByRole('button', { name: 'Recoveries', exact: true }).click();
  const rec = page.getByTestId('recoveries');
  await rec.getByRole('button', { name: 'Add practice recoveries' }).click();
  await expect(rec).toContainText('practice');
  await rec.getByRole('button', { name: /^Ageing and chases/ }).click();
  await expect(rec).toContainText('Open cases by carrier and age');
  const draft = page.getByTestId('chase-draft');
  await expect(draft).toContainText('Practice data: this case is simulated');
  await rec.getByRole('button', { name: 'Value', exact: true }).click();
  await expect(page.getByTestId('recovery-value')).toContainText('Recovered against freight spend');
  await expect(rec).toContainText('never added to recoveries');
  expect(app.errors).toEqual([]);
});
