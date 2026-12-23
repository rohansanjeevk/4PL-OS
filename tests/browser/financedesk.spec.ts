// Finance desk (#1183): in shadow it shows no answer; once it proposes, a dispute is approved by a person, the simulated
// carrier replies, and the recovery is followed to its matched credit note. Rules and limits are in tests/logic/financeaudittest.ts.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('a disputed invoice is followed to its credit note', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await expect(page.locator('li button').filter({ hasText: 'over contract' }).first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Finance desk', exact: true }).click();
  const desk = page.getByTestId('finance-desk');
  await desk.getByRole('button', { name: 'Check the invoices now' }).click();
  await expect(desk).toContainText('Its answers stay hidden until you have decided', { timeout: 30_000 });
  await expect(desk.getByTestId('finance-proposal')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('desk-shadow.png') });

  await desk.getByRole('button', { name: 'Let it propose' }).click();
  const proposal = desk.getByTestId('finance-proposal');
  await expect(proposal).toBeVisible({ timeout: 30_000 });
  const waiting = desk.getByRole('list', { name: 'Steps waiting' });
  await waiting.getByRole('button', { name: /^Dispute/ }).first().click();
  await expect(proposal).toContainText('Asked back');
  await proposal.getByText('Message to the carrier').click();
  await expect(proposal).toContainText(/Practice data/);
  const ref = (await waiting.locator('button[aria-pressed="true"] .mono').textContent())!;
  await page.screenshot({ path: test.info().outputPath('desk-proposal.png') });
  await proposal.getByRole('button', { name: 'Dispute', exact: true }).click();
  const row = desk.getByTestId('finance-followed').filter({ hasText: ref });
  await expect(row).toBeVisible({ timeout: 30_000 });

  // agree, or refuse once and then agree; then the credit note: each reply leads to one step for a person
  for (let i = 0; i < 4 && !(await row.getByText(/^Approved for/).isVisible()); i++) {
    await row.getByRole('button', { name: 'Simulate a reply' }).click();
    await expect(row.getByText(/Received .*simulated/)).toBeVisible();
    await desk.getByRole('button', { name: 'Check the invoices now' }).click();
    const mine = waiting.getByRole('button', { name: /^(Answer the carrier|Record the agreement|Match the credit note)/ }).filter({ hasText: ref });
    await mine.click({ timeout: 30_000 });
    await proposal.getByRole('button', { name: /^(Answer the carrier|Record the agreement|Match the credit note)$/ }).click();
    await expect(mine).toHaveCount(0, { timeout: 30_000 });
  }
  await expect(row).toContainText(/Approved for .* after a credit of/);
  await expect(row.getByRole('list')).toContainText(/Credit note matched.*CN-SIM-/);
  await row.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('desk-followed.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: test.info().outputPath('desk-phone.png') });
  await proposal.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('desk-phone-proposal.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: test.info().outputPath('desk-dark.png') });
  expect(app.errors).toEqual([]);
});
