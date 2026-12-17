// Quotes (#121): draft a quote on a lane with an entered cost, approve it, win it; the client's copy has no cost.
import { test, expect, loadDemo } from './fixtures';

test('a quote is drafted, approved and won', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Quotes', exact: true }).click();
  await page.getByRole('button', { name: 'New quote' }).click();
  const form = page.getByRole('region', { name: 'New quote' });
  await form.getByLabel('Freight cost a shipment').fill('80000');
  await form.getByRole('button', { name: 'Add lane' }).click();
  await form.getByRole('button', { name: 'Save the draft' }).click();
  const quote = page.getByRole('region', { name: 'Quote', exact: true });
  await expect(quote).toContainText('Draft');
  // 80,000 ÷ (1 − 12%) = 90,909
  await expect(page.getByTestId('client-copy')).toContainText('₹90,909');
  await expect(page.getByTestId('client-copy')).not.toContainText(/80,000|margin/i);
  await quote.getByRole('button', { name: 'Approve and mark as sent' }).click();
  await expect(quote.getByRole('button', { name: 'Won' })).toBeEnabled();
  await quote.getByRole('button', { name: 'Won' }).click();
  await expect(page.getByTestId('win-rate')).toContainText('Won 1 of 1 decided');
  await quote.getByRole('button', { name: 'Make these the client’s rates' }).click();
  await expect(quote).toContainText('rates on these lanes');
  expect(app.errors).toEqual([]);
});
