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
  const simulate = row.getByRole('button', { name: 'Simulate a reply' });
  const approved = row.getByText(/^Approved for/);
  const step = /^(Answer the carrier|Record the agreement|Match the credit note)/;
  const mine = waiting.getByRole('button', { name: step }).filter({ hasText: ref });
  for (let i = 0; i < 4; i++) {
    // the last decision has reached the screen: either the money is matched or the carrier can answer again
    await expect(simulate.or(approved).first()).toBeVisible({ timeout: 30_000 });
    if (await approved.isVisible()) break;
    await simulate.click();
    // the button goes once this reply is on record. An earlier reply's text would already be there
    await expect(simulate).toHaveCount(0, { timeout: 30_000 });
    // a check pressed while the agents are at work on their own is refused, so press again
    await expect(async () => {
      await desk.getByRole('button', { name: 'Check the invoices now' }).click({ timeout: 5_000 });
      await expect(mine).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
    await mine.click();
    await proposal.getByRole('button', { name: step }).click();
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

// The way the app runs it (#1219): invoices arrive, their shipments are compacted into the archive, and Finance looks.
test('an invoice for an archived shipment is audited from the archive, with no question to the carrier', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await expect(page.locator('li button').filter({ hasText: 'over contract' }).first()).toBeVisible({ timeout: 30_000 });

  // Finished shipments are now archived only once they are on a current client invoice (#1488).
  await page.getByRole('button', { name: /^Client billing/ }).click();
  await page.getByRole('button', { name: 'Use sample client rates' }).click();
  const draft = page.getByRole('button', { name: /^Draft invoice \([1-9]\d*\)$/ });
  await expect(draft.first()).toBeVisible({ timeout: 30_000 });
  for (let i = 0; i < 12 && await draft.count(); i++) {
    const before = await draft.count();
    await draft.first().click();
    await expect.poll(() => draft.count(), { timeout: 30_000 }).toBeLessThan(before);
  }

  await page.evaluate(() => (location.hash = 'data'));
  const compact = page.getByRole('button', { name: /^Compact [1-9]\d* finished/ });
  await compact.click({ timeout: 30_000 });
  await expect(page.getByText(/^[1-9]\d* shipments archived\.$/)).toBeVisible({ timeout: 60_000 });

  // an invoice of an archived shipment says so, and its lines are still checked against the contract
  await page.evaluate(() => (location.hash = 'audit'));
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Clean', exact: true }).click();
  const invoices = page.locator('main li button');
  const main = page.locator('main');
  let archived = false;
  for (let i = 0; i < (await invoices.count()) && !archived; i++) {
    await invoices.nth(i).click();
    archived = await main.getByText(', archived').first().isVisible();
  }
  expect(archived, 'a clean invoice of an archived shipment').toBe(true);
  await expect(main).toContainText('Matches');
  await page.screenshot({ path: test.info().outputPath('desk-archived.png') });

  await page.getByRole('button', { name: 'Finance desk', exact: true }).click();
  const desk = page.getByTestId('finance-desk');
  await desk.getByRole('button', { name: 'Let it propose' }).click();
  const waiting = desk.getByRole('list', { name: 'Steps waiting' });
  await expect(waiting.getByRole('button', { name: /^Approve/ }).first()).toBeVisible({ timeout: 30_000 });
  // every shipment billed here is ours, so no question may ask which shipment a line is for
  const asked = waiting.getByRole('button', { name: /^Ask the carrier/ });
  for (let i = 0; i < (await asked.count()); i++) {
    await asked.nth(i).click();
    await expect(desk.getByTestId('finance-proposal')).not.toContainText(/No shipment matches|which shipment is this for/);
  }

  // an admin sets how close a line must be, and the screen says who did
  const tol = desk.getByTestId('audit-tolerance');
  await expect(tol).toContainText('nobody has changed them');
  await tol.getByRole('button', { name: 'Change' }).click();
  await tol.getByLabel('Base freight, percent').fill('50');
  await tol.getByRole('button', { name: 'Save the tolerances' }).click();
  await expect(desk).toContainText('Base freight: the percentage is from 0 to 10');
  await tol.getByLabel('Base freight, percent').fill('4');
  await tol.getByRole('button', { name: 'Save the tolerances' }).click();
  await expect(tol).toContainText(/Set by /, { timeout: 30_000 });
  await expect(tol.getByRole('row', { name: /^Base freight/ })).toContainText('4');
  await tol.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('desk-tolerance.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await tol.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('desk-tolerance-phone.png') });
  expect(app.errors).toEqual([]);
});
