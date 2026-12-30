// Early payment for carriers (#515, sandbox part): approved carrier invoices can be offered to the simulated lender,
// whose offer is labelled made up; accepting it routes the payment run to the lender.
import { test, expect, loadDemo, movableClock, sampleRateCards } from './fixtures';

test('early payment: the simulated lender answers, labelled, and an accepted offer repays the lender', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('audit');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await main.getByRole('button', { name: /^Invoices/ }).click();
  await main.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  const approve = main.getByRole('button', { name: /^Approve \d+ clean$/ });
  await expect(approve).toBeEnabled({ timeout: 30_000 });
  await approve.click();
  await main.getByRole('button', { name: 'Payables & cash' }).click();
  const panel = main.getByTestId('earlypay');
  await expect(panel).toContainText('Simulated lender and made-up terms');
  await expect(panel.getByTestId('earlypay-row').first()).toBeVisible();
  const ask = panel.getByRole('button', { name: 'Ask the simulated lender' });
  if ((await ask.count()) === 0) {
    // every simulated invoice is due too soon or already paid: each row says why
    await expect(panel.getByTestId('earlypay-row').first()).toContainText(/due in under|already/);
  } else {
    const number = (await panel.getByTestId('earlypay-row').filter({ has: page.getByRole('button', { name: 'Ask the simulated lender' }) }).first().locator('td').first().innerText()).trim();
    const row = panel.getByTestId('earlypay-row').filter({ has: page.getByRole('cell', { name: number, exact: true }) });
    await row.getByRole('button', { name: 'Ask the simulated lender' }).click();
    await expect(row).toContainText(/offer waiting|refused/);
    if (await row.getByRole('button', { name: 'Accept for the carrier' }).count()) {
      await expect(row).toContainText('The lender pays the carrier');
      await row.getByRole('button', { name: 'Accept for the carrier' }).click();
      await expect(row).toContainText('accepted: the payment run repays the lender');
    }
  }
  expect(app.errors).toEqual([]);
});


test('a practice offer expires on the open page when its clock advances', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await movableClock(page);
  await loadDemo(app);
  await app.open('audit');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await main.getByRole('button', { name: /^Invoices/ }).click();
  await main.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  const approve = main.getByRole('button', { name: /^Approve \d+ clean$/ });
  await expect(approve).toBeEnabled({ timeout: 30_000 });
  await approve.click();
  await main.getByRole('button', { name: 'Payables & cash' }).click();
  const panel = main.getByTestId('earlypay');
  const eligible = panel.getByTestId('earlypay-row').filter({ has: page.getByRole('button', { name: 'Ask the simulated lender' }) }).first();
  test.skip(await eligible.count() === 0, 'This practice run has no eligible invoice.');
  const number = (await eligible.locator('td').first().innerText()).trim();
  const row = panel.getByTestId('earlypay-row').filter({ has: page.getByRole('cell', { name: number, exact: true }) });
  await row.getByRole('button', { name: 'Ask the simulated lender' }).click();
  await expect(row).toContainText(/offer waiting|refused/);
  test.skip(await row.getByRole('button', { name: 'Accept for the carrier' }).count() === 0, 'The simulated lender refused this invoice.');
  await page.clock.fastForward(49 * 60 * 60 * 1000);
  await expect(row).toContainText('offer expired');
  await expect(row.getByRole('button', { name: 'Accept for the carrier' })).toHaveCount(0);
});
