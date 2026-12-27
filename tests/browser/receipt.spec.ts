// A receipt for one proposal (#1383): opened from its card, saved, and checked by the separate checker with the digest the
// page shows; a client's copy leaves lines out and still passes. The same for a move the ops room proposed (#1451); a booking's is in
// bookingagent.spec.ts. What must be left out is proved in tests/logic/receipttest.ts and spendreceipttest.ts.
import { test, expect, loadDemo } from './fixtures';
import { checkBothCopies } from './receiptfile';

test('receipt: opened from a proposal, saved, and checked without the app', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await loadDemo(app);
  await app.open('ops');
  await page.getByRole('button', { name: /^Everyday work/ }).click();
  await page.getByRole('button', { name: /^Exceptions queue/ }).click();
  await page.getByRole('group', { name: 'Mode of Exceptions queue' }).getByRole('button', { name: 'Proposes' }).click();
  await expect(page.getByRole('region', { name: 'Changes to the agents' })).toContainText('Shadow to Proposes');
  await page.getByRole('button', { name: 'Look now' }).click();
  const waiting = page.getByRole('region', { name: 'Waiting for a person' });
  await waiting.getByRole('button', { name: /^Receipt/ }).first().click();

  const dialog = page.getByRole('dialog', { name: /^Receipt/ });
  const lines = dialog.getByLabel('Lines of the receipt');
  await expect(lines).toContainText('Practice data: everything here is simulated');
  await expect(lines).toContainText('Nobody has decided yet');
  await expect(dialog).toContainText('That the decision was a good one.');
  // a fact after the last seal could be changed unseen: the page says so, and seals it
  await dialog.getByRole('button', { name: 'Seal the history' }).click();
  await expect(dialog.getByRole('button', { name: 'Seal the history' })).toHaveCount(0, { timeout: 30_000 });
  await expect(lines).toContainText('The seal on the shipment’s history');

  await checkBothCopies(page);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('receipt: a move the ops room proposed shows the limits, and who let it through', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'ops'));
  const convene = main.getByRole('button', { name: /Convene the room|Convene again/ }).first();
  await expect(convene).toBeVisible({ timeout: 60_000 });
  await convene.click();
  const approve = main.getByRole('button', { name: /^Approve \d+ move/ });
  await expect(approve).toBeVisible({ timeout: 90_000 });
  const dialog = page.getByRole('dialog', { name: /^Receipt/ });
  const lines = dialog.getByLabel('Lines of the receipt');
  const open = main.getByRole('button', { name: /^Receipt: / }).first();
  // before anybody decides
  await open.click();
  await expect(lines).toContainText('None: it waits for a person. Acting alone was off');
  await expect(lines).toContainText('₹0 in 24 hours');
  await page.keyboard.press('Escape');
  await approve.click();
  await expect(main.getByTestId('plan-review')).toBeVisible({ timeout: 30_000 });
  await open.click();
  await expect(lines).toContainText('None: a person decided. Acting alone was off');
  await expect(lines).toContainText('A person approved it');
  expect(await checkBothCopies(page)).toContain('Decided by a person, not by the limits.');
  expect(app.errors).toEqual([]);
});
