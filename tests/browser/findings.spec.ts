// More recovery types (#567): practice findings in the sandbox, each with its evidence, a case opened from one for a
// person to raise, and the GST matching report labelled as such.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('practice findings, a case opened from one, and the GST matching report', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'audit'));
  await sampleRateCards(page);
  await main.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible({
    timeout: 20_000,
  });
  await main.getByRole('button', { name: 'Recoveries', exact: true }).click();
  const rec = page.getByTestId('recoveries');
  await rec.getByRole('button', { name: 'Findings', exact: true }).click();
  const box = page.getByTestId('recovery-findings');
  await expect(box).toContainText('A finding is not raised');
  await expect(page.getByTestId('gst-matching')).toContainText('not tax advice');

  await box.getByRole('button', { name: 'Add practice findings' }).click();
  await expect(box).toContainText(/practice events written/, {
    timeout: 30_000,
  });
  const detail = page.getByTestId('finding-detail');
  await expect(detail).toBeVisible({ timeout: 30_000 });
  await expect(detail).toContainText('Evidence');
  await expect(detail).toContainText('Simulated');
  const title = (await detail.locator('div.text-\\[14px\\]').first().textContent()) ?? '';

  await detail.getByRole('button', { name: 'Open recovery case' }).click();
  await expect(box).toContainText('Case opened for');
  await expect(box).not.toContainText(title.slice(0, 40));
  await rec.getByRole('button', { name: /^Ledger/ }).click();
  await expect(page.getByTestId('recovery-case')).toContainText('Raised');
  expect(app.errors).toEqual([]);
});
