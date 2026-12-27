// The most all agents could spend alone in a day (#1382): nothing at first, said before a limit is saved, added up with the
// actions that reach it, and the ops room's own limit for the day in it (#1395). The figure is proved in exposuretest.ts.
import { test, expect, loadDemo } from './fixtures';

test('worst day: a limit says what it does before it is saved, and the ops room needs a limit for the day', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await loadDemo(app);
  await app.open('ops');
  await page.getByRole('button', { name: /^Everyday work/ }).click();
  const worst = page.getByRole('region', { name: 'The most agents could spend alone in a day' });
  await expect(worst).toContainText('Nothing: as the settings stand');

  // the freight audit may approve alone: the line comes before the save, and nothing has changed until then
  await page.getByRole('button', { name: /^Freight audit/ }).click();
  await page.getByRole('group', { name: 'Mode of Freight audit' }).getByRole('button', { name: 'Acts alone' }).click();
  const limits = page.getByRole('group', { name: 'Limits of Freight audit' });
  await limits.getByLabel('Actions').fill('10');
  await limits.getByLabel('Most for one action (₹)').fill('25000');
  await limits.getByLabel('Most together (₹)').fill('90000');
  await expect(limits.getByRole('status', { name: 'Effect on the worst day' })).toContainText('goes from ₹0 to ₹90,000');
  await expect(worst).toContainText('Nothing: as the settings stand');
  await limits.getByRole('button', { name: 'Save limits' }).click();
  await expect(worst).toContainText('At most ₹90,000');
  await worst.getByRole('button', { name: 'How it adds up' }).click();
  await expect(worst.getByRole('list', { name: 'What may act alone' })).toContainText('3 invoices at ₹25,000 and 1 at ₹15,000, ₹90,000 together');
  await expect(worst).toContainText('It has not earned acting alone yet');
  await expect(worst.getByRole('status', { name: 'Second check' })).toContainText('a separate solver (HiGHS) finds the same', { timeout: 30_000 });
  const rules = worst.getByLabel('Rules');
  await expect(rules).toContainText('The most one action may cost is ₹25,000');
  await worst.getByLabel('Amount (₹)').fill('20000');
  await expect(rules).toContainText('1 invoice at ₹25,000');

  // the ops room may not act alone without a limit for the day, which adds to the figure
  await page.getByRole('button', { name: 'Incidents' }).click();
  const room = page.getByLabel('Autonomy', { exact: true });
  await room.getByRole('group', { name: 'Autonomy level' }).getByRole('button', { name: 'Act alone' }).click();
  await room.getByLabel('Limit for acting alone per move').fill('15000');
  await expect(room).toContainText('Set the most it may order alone in 24 hours to save this');
  await expect(room.getByRole('button', { name: 'Save limits' })).toBeDisabled();
  await room.getByLabel('Limit for acting alone in 24 hours').fill('40000');
  await expect(room.getByRole('status', { name: 'Effect on the worst day' })).toContainText('goes from ₹90,000 to ₹1,30,000');
  await room.getByRole('button', { name: 'Save limits' }).click();
  await expect(room.getByLabel('Acting alone', { exact: true })).toContainText('₹40,000 in any 24 hours. ₹0 used in the last 24 hours');
  await page.getByRole('status', { name: 'Limit for acting alone changed' }).getByRole('button', { name: 'The most in a day' }).click();
  await expect(worst).toBeInViewport();
  await expect(worst).toContainText('At most ₹1,30,000');
  await worst.getByRole('button', { name: 'How it adds up' }).click();
  await expect(worst.getByRole('list', { name: 'What may act alone' })).toContainText('2 moves at ₹15,000 and 1 at ₹10,000, ₹40,000 together');
  await expect(worst.getByRole('status', { name: 'Second check' })).toContainText('finds the same', { timeout: 30_000 });
  expect(app.errors).toEqual([]);
});
