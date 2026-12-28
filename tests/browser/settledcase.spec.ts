// A recovery case after its dispute is settled on the invoice (#1605): a part credit leaves it open for the rest and says so, and
// a case is not chased for money that came. The rules are in tests/logic/settledcasestest.ts.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('a part credit on the invoice leaves the case open for the rest', async ({ app }) => {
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
  const number = /^\s*Invoice ([^,]+),/.exec(await ready.filter({ hasText: /: overcharge ₹[\d,]+\s*Open case$/ }).first().innerText())![1];
  const invoice = async (list: string) => {
    await tab(/^Invoices/);
    await main.getByRole('button', { name: list, exact: true }).click();
    await main.getByRole('listitem').getByRole('button').filter({ hasText: number }).click();
  };
  await invoice('To review');
  await main.getByRole('button', { name: /^Dispute \d+ line/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record dispute' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await tab(/^Recoveries/);
  await ready.filter({ hasText: number }).getByRole('button', { name: 'Open case' }).click();
  await expect(main.getByText('1 case raised.')).toBeVisible();

  await invoice('Disputed');
  const credit = main.getByLabel(/^Credit received/);
  const asked = Number(await credit.inputValue());
  const part = Math.floor(asked / 2);
  await credit.fill(String(part));
  await expect(main.getByLabel('Credit note number, optional')).toHaveValue('');
  await main.getByRole('button', { name: /^Settle and approve/ }).click();
  await expect(credit).toHaveCount(0);

  await tab(/^Recoveries/);
  const kase = main.getByTestId('recovery-case');
  await expect(kase.getByTestId('case-settled')).toContainText('credit note number not recorded. This case is for the rest.');
  const num = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  await expect(kase).toContainText(`Asked ${num(+(asked - part).toFixed(2))} INR`);
  await main.getByRole('button', { name: 'All', exact: true }).click();
  await expect(main.getByRole('listitem').filter({ hasText: 'Realised' })).toHaveCount(1);
  expect(app.errors).toEqual([]);
});
