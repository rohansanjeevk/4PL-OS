// Settling a dispute (#1590): a credit above the bill, an empty box and no number are refused with a reason beside the box, one above
// what is in dispute is asked about, and the button always says what will be approved.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('a credit is never more than its bill, and more than is in dispute is asked about', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  const main = page.locator('main');
  await sampleRateCards(page);
  await main.getByRole('button', { name: /^Invoices/ }).first().click();
  await main.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await main.getByRole('button', { name: 'To review', exact: true }).click();
  const flagged = main.getByRole('listitem').filter({ hasText: /₹[\d,]+ over contract/ }).getByRole('button').first();
  await flagged.click();
  await main.getByRole('button', { name: /^Dispute \d+ line/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record dispute' }).click();
  await main.getByRole('button', { name: 'Disputed', exact: true }).click();

  const credit = main.getByLabel(/^Credit received/);
  const settle = main.getByRole('button', { name: /^Settle and approve/ });
  const asked = Number(await credit.inputValue());
  await expect(settle).toHaveText(/^Settle and approve [^-−]*[\d,.]+$/);
  for (const [typed, says] of [
    ['99999999', /more than the bill, /],
    ['', /Enter the credit/],
    ['12x', /not an amount/],
    ['0', /With no credit/],
  ] as const) {
    await credit.fill(typed);
    await expect(main.getByRole('alert').filter({ hasText: says })).toBeVisible();
    await expect(credit).toHaveAttribute('aria-invalid', 'true');
    await expect(settle).toBeDisabled();
  }
  // more than is in dispute, less than the bill: said plainly, and only a second yes approves it
  await credit.fill((asked + 1000.5).toLocaleString('en-IN', { minimumFractionDigits: 2 }));
  const pays = (await settle.innerText()).replace(/^Settle and approve |…$/g, '');
  await settle.click();
  const ask = page.getByRole('alertdialog', { name: 'The credit is more than what is in dispute' });
  await expect(ask).toContainText(/so it is .*1,000\.50 more/);
  await expect(ask).toContainText(`${pays} will be approved to pay`);
  await ask.getByRole('button', { name: 'Change the credit' }).click();
  await expect(settle).toBeFocused();
  await settle.click();
  await ask.getByRole('button', { name: `Approve ${pays}` }).click();
  await expect(credit).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
