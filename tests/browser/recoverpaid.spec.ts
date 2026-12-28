// Recoveries after a dispute is settled (#1593): an overcharge that was credited before the bill was paid is not offered again.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('a credited overcharge leaves Ready to open', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  const main = page.locator('main');
  const tab = (name: RegExp) => main.getByRole('button', { name }).first().click();
  await sampleRateCards(page);
  await tab(/^Invoices/);
  await main.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await main.getByRole('button', { name: 'To review', exact: true }).click();
  await expect(main.getByRole('listitem').filter({ hasText: 'over contract' }).first()).toBeVisible({ timeout: 30_000 });
  await tab(/^Recoveries/);
  const ready = main.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Open case' }) });
  const offered = ready.filter({ hasText: /: overcharge ₹[\d,]+\s*Open case$/ }).first();
  const number = /^\s*Invoice ([^,]+),/.exec(await offered.innerText())![1];
  const openInvoice = async (list: string) => {
    await tab(/^Invoices/);
    await main.getByRole('button', { name: list, exact: true }).click();
    await main.getByRole('listitem').getByRole('button').filter({ hasText: number }).click();
  };

  await openInvoice('To review');
  await main.getByRole('button', { name: /^Dispute \d+ line/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record dispute' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await tab(/^Recoveries/);
  await expect(ready.filter({ hasText: number })).toContainText('(disputed)');

  await openInvoice('Disputed');
  await main.getByRole('button', { name: /^Settle and approve/ }).click();
  await expect(main.getByLabel(/^Credit received/)).toHaveCount(0);
  await tab(/^Recoveries/);
  await expect(main.getByRole('button', { name: /^Ledger/ })).toBeVisible();
  await expect(ready.filter({ hasText: number })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
