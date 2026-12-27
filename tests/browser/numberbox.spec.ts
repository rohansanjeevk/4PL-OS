// Typing a decimal, key by key, into the money boxes of Audit (#1545): the point used to vanish, so 52000.75 became 5200075.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('an invoice amount and a rate keep their decimals as typed', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await loadDemo(app);
  await app.open('audit');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await main.getByRole('button', { name: 'Edit', exact: true }).first().click();
  const rate = main.locator('label').filter({ hasText: /^per / }).locator('input').first();
  await rate.fill('');
  await rate.pressSequentially('4.62');
  await expect(rate).toHaveValue('4.62');

  await main.getByRole('button', { name: 'Should-cost', exact: true }).click();
  const margin = main.getByRole('region', { name: 'Inputs' }).locator('input').first();
  await margin.fill('');
  await margin.pressSequentially('1.35');
  await expect(margin).toHaveValue('1.35');

  await main.getByRole('button', { name: /^Invoices/ }).click();
  await main.getByRole('button', { name: 'Enter invoice' }).click();
  const form = page.getByRole('dialog');
  const amount = form.getByLabel('Line 1 amount');
  await amount.fill('');
  await amount.pressSequentially('52000.75');
  await expect(amount).toHaveValue('52000.75');
  await expect(form).toContainText('Total ₹52,001');
  // rupee totals are shown to the whole rupee; the amounts keep their paise
  // a line taken away: the next one moves up with its own amount
  await form.getByRole('button', { name: '+ Line' }).click();
  await form.getByLabel('Line 2 amount').fill('1,250.50');
  await expect(form).toContainText('Total ₹53,251');
  await form.getByRole('button', { name: 'Remove line' }).first().click();
  await expect(form.getByLabel('Line 1 amount')).toHaveValue('1250.5');
  await expect(form).toContainText('Total ₹1,251');
  expect(app.errors).toEqual([]);
});
