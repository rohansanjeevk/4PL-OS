// Before paying (#1403): a practice day of invoices goes from arrival in Intake to an outcome, each counted once at every
// step, and what agrees is approved by a person. The rules are in tests/logic/beforepayingtest.ts.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('a day of practice invoices goes from arrival to outcome, each counted once', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await page.getByRole('button', { name: 'Before paying', exact: true }).click();
  const s = page.getByTestId('before-paying');
  await expect(s.getByRole('heading', { level: 1 })).toHaveText('No invoice waits');
  await s.getByRole('button', { name: 'Add a practice day' }).click();
  await expect(s.getByRole('status')).toHaveText('8 practice papers arrived in Intake.', { timeout: 30_000 });

  // eight papers, seven invoices: one was sent twice
  const rows = s.getByTestId('pay-row');
  const count = s.getByTestId('before-paying-count');
  await expect(rows).toHaveCount(7);
  await expect(count).toContainText('7 arrived in all: 5 not checked yet, 2 cannot be checked. Not counted: 1 is a copy of one already here.');
  const ids = async () => (await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-invoice')!))).sort();
  const arrived = await ids();
  expect(new Set(arrived).size).toBe(7);
  await expect(s.getByTestId('pay-cannot')).toContainText('Missing: the charge lines');
  await page.screenshot({ path: test.info().outputPath('before-arrived.png') });

  await s.getByRole('button', { name: 'Check 5 invoices' }).click();
  await expect(s.getByTestId('pay-arrived')).toHaveCount(0, { timeout: 30_000 });
  expect(await ids()).toEqual(arrived);
  await expect(s.getByTestId('pay-doubtful')).toContainText('in doubt');
  await expect(count).toContainText('7 arrived in all');
  await page.screenshot({ path: test.info().outputPath('before-1440-light.png'), fullPage: true });

  // a person completes one that lacked its reference, and it is still the same invoice
  await s.getByTestId('pay-row').filter({ hasText: 'Missing: a container' }).getByRole('button', { name: 'Complete it' }).click();
  const form = page.getByRole('dialog');
  const due = s.getByTestId('pay-row').filter({ hasText: 'Missing: a container' }).getByText(/^(?:Due |\d+ days? past due)/);
  const dueBefore = await due.textContent();
  const refs = form.locator('tbody tr td:nth-child(3) input');
  for (let i = 0; i < (await refs.count()); i++) await refs.nth(i).fill('NOT-A-SHIPMENT');
  await form.getByRole('button', { name: 'Add to audit' }).click();
  await expect(form).toHaveCount(0);
  await expect(s.getByTestId('pay-cannot')).toContainText('No shipment matches');
  await expect(s.getByTestId('pay-row').filter({ hasText: 'No shipment matches' })).toContainText(dueBefore!); // the date it was read with is kept
  expect(await ids()).toEqual(arrived);

  // what agrees is approved, and leaves the list; the rest stays held back
  const agree = await s.getByTestId('pay-agrees').getByTestId('pay-row').count();
  expect(agree).toBeGreaterThan(0);
  await s.getByRole('button', { name: new RegExp(`^Approve ${agree} that agree`) }).click();
  await expect(rows).toHaveCount(7 - agree, { timeout: 30_000 });
  await expect(count).toContainText(`${agree} approved`);
  await expect(count).toContainText('7 arrived in all');
  await s.getByTestId('pay-copies').getByRole('button', { name: 'Put aside' }).click();
  await expect(count).toContainText('1 was put aside by a person');

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath('before-1440-dark.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: test.info().outputPath('before-390-dark.png') });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(500); // the colours change over a moment
  await page.screenshot({ path: test.info().outputPath('before-390-light.png') });
  await s.getByTestId('pay-doubtful').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('before-390-list.png') });

  // Open leads to the invoice itself
  await page.setViewportSize({ width: 1440, height: 1000 });
  const first = s.getByTestId('pay-doubtful').getByTestId('pay-row').first();
  const number = (await first.locator('.mono').textContent())!;
  await first.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByRole('button', { name: /^Dispute \d+ line/ })).toBeVisible();
  await expect(page.locator('main')).toContainText(number);

  // Intake's inbox no longer holds what was entered: only the paper with no charge lines still waits there
  await app.open('intake');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('1 item waiting for review');
  expect(app.errors).toEqual([]);
});
