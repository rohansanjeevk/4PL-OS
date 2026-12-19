// Demurrage and detention (ported from smoke20.py): clocks on the rate cards' terms (the sandbox comes with
// sample cards, #430; default terms are in tests/logic/dndtest.ts); recording an empty return; free-time
// exceptions on the exceptions list.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('demurrage and detention clocks, returns and exceptions', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'audit'));
  await main.getByRole('button', { name: /^Invoices/ }).click();
  await sampleRateCards(page);
  await main.getByRole('button', { name: /^Demurrage and detention/ }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  const returns = main.getByRole('button', { name: 'Empty returned' });
  const n = await returns.count();
  if (n > 0) {
    await returns.first().click();
    await expect(returns).toHaveCount(n - 1);
  }
  await main.getByRole('button', { name: /^Closed with charges \(\d+\)/ }).click();
  await page.evaluate(() => (location.hash = 'exceptions'));
  await main.getByLabel('Rule').selectOption({ label: 'Container free time' });
  await expect(main.getByLabel('Rule')).toHaveValue('FREE_TIME');
  expect(app.errors).toEqual([]);
});
