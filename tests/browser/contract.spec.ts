// The contract reader turns the sample contract into terms beside their passages, lists the clauses it will
// not turn into numbers, catches text addressed to an automated reader, and publishes only on approval.
import { test, expect } from './fixtures';

test('a carrier contract becomes rate cards only after approval', async ({ app }) => {
  const { page } = app;
  await app.open('audit');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Rate cards/ }).click();
  await main.getByRole('button', { name: 'Read a contract' }).click();
  const reader = main.locator('section[aria-label="Contract reader"]');
  await reader.getByRole('button', { name: 'Use the sample contract' }).click();
  // no AI in the test page: Claude is tried, and the rule-based reader is used and said so
  await reader.getByRole('button', { name: 'Read with Claude' }).click();
  await expect(reader).toContainText('the rule-based reader was used');
  await expect(reader).toContainText(/\d+ terms read by the rule-based reader/);
  await expect(reader.locator('mark').first()).toBeVisible();
  await expect(reader).toContainText('Base rate: USD 1,790 per 40GP');
  await expect(reader).toContainText('Demurrage: 5 days free');
  await expect(reader).toContainText('Not turned into terms');
  await expect(reader).toContainText('Peak season surcharge');
  await expect(reader).toContainText('addressed to an automated reader');
  await expect(reader).toContainText('Maersk · Nhava Sheva');
  // nothing published yet
  await expect(main.getByRole('button', { name: /^Rate cards \(0\)/ })).toBeVisible();
  // leaving out the carrier term blocks publishing until one is chosen
  await reader.getByLabel('Use Carrier: Maersk').uncheck();
  await expect(reader.getByRole('button', { name: /Approve and publish/ })).toBeDisabled();
  await expect(reader).toContainText('supply the carrier');
  await reader.getByLabel('Use Carrier: Maersk').check();
  await reader.getByRole('button', { name: /Approve and publish 1 rate card/ }).click();
  await expect(reader).toContainText('Published 1 rate card');
  await expect(main.getByRole('button', { name: /^Rate cards \(1\)/ })).toBeVisible();
  await reader.getByRole('button', { name: 'Close' }).click();
  await expect(main).toContainText('from Sample service contract');
  expect(app.errors).toEqual([]);
});
