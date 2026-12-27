// EU carbon surcharges (#1034): the practice case gives a finding, a question and a flagged leg; a finding opens a
// recovery case; an allowance price needs its source; and the screen fits a phone.
import { test, expect, loadDemo } from './fixtures';

test('practice case, a recovery case from a finding, a question, and a price with its source', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'audit'));
  await page.getByRole('button', { name: 'EU carbon', exact: true }).click();
  const box = page.getByTestId('eu-carbon');
  await box.getByRole('button', { name: 'Add a practice case' }).click();
  await expect(box).toContainText('Practice case added', { timeout: 30_000 });
  const detail = page.getByTestId('carbon-detail');

  await box.getByRole('button', { name: /EU ETS Outside the contract.*Rotterdam/ }).click();
  await expect(detail).toContainText('Estimate');
  await detail.getByText('How the estimate was worked out').click();
  await expect(detail).toContainText('Our assumption, not a rule');
  await page.screenshot({ path: test.info().outputPath('eucarbon-desktop.png') });
  await detail.getByRole('button', { name: /^Open a recovery case/ }).click();
  await expect(detail).toContainText('Already in a recovery case');

  await box.getByRole('button', { name: /EU ETS Ask the carrier/ }).click();
  await detail.getByRole('button', { name: 'Draft the question' }).click();
  await expect(detail.getByLabel('Question to the carrier')).toHaveValue(/do not send[\s\S]*not a dispute/);

  await box.getByRole('button', { name: /Shanghai.*Leg outside the EU/ }).click();
  await expect(detail).toContainText('Neither port is in the EU or EEA');

  const totals = page.getByTestId('carbon-totals');
  await expect(totals).toContainText('never added');
  const px = page.getByTestId('eua-prices');
  await px.getByLabel('Price date').fill('2026-01-05');
  await px.getByLabel('€ per tonne').fill('75.5');
  await px.getByRole('button', { name: 'Save the price' }).click();
  await expect(px).toContainText('Say where the price was read');
  await px.getByLabel('Price source').fill('Made up for this test');
  await px.getByRole('button', { name: 'Save the price' }).click();
  await expect(px).toContainText('Saved 1 price');
  await page.getByTestId('carbon-rules').getByText(/^Show \d+ dated rules/).click();
  await expect(page.getByTestId('carbon-rules')).toContainText('2026/2562');
  await page.getByTestId('carbon-totals').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('eucarbon-lower.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await box.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: test.info().outputPath('eucarbon-phone.png') });
  await detail.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('eucarbon-phone-detail.png') });
  expect(app.errors).toEqual([]);
});
