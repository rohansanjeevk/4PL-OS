// Client handling instructions (#133): sample instructions with ticks give missed counts with ranges, a new
// instruction is saved and removed, and a shipment shows its instructions at their steps with a tick.
import { test, expect, loadDemo } from './fixtures';

test('handling instructions: written down, counted when missed, ticked on the shipment', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Handling instructions', exact: true }).click();
  const view = page.getByLabel('Handling instructions desk');
  await view.getByRole('button', { name: 'Add sample instructions' }).click();
  await expect(view).toContainText('Includes sample instructions and ticks: practice data, not real.', { timeout: 30_000 });
  await expect(page.getByRole('table', { name: 'Instructions in force' })).toContainText('No double stacking');
  await expect(page.getByTestId('hi-Missed, 90 days')).toHaveText(/\d+(\.\d)?%/);
  await expect(view).toContainText(/\d+(\.\d)?% to \d+(\.\d)?%; \d+ of \d+ steps/);
  await expect(page.getByRole('table', { name: 'Missed by step' })).toContainText(/ of \d/);

  const form = page.getByRole('form', { name: 'New instruction' });
  await form.getByLabel('Step').selectOption('LOADED');
  await form.getByLabel('Instruction').fill('Strap every pallet before loading');
  await form.getByRole('button', { name: 'Save instruction' }).click();
  await expect(view.getByRole('status')).toContainText('Instruction saved');
  const table = page.getByRole('table', { name: 'Instructions in force' });
  const row = table.getByRole('row', { name: /Strap every pallet/ });
  await expect(row).toContainText('At loading');
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(view.getByRole('status')).toContainText('Instruction removed');
  await expect(table).not.toContainText('Strap every pallet');

  // a shipment with a missed instruction shows it at its step
  const misses = page.getByRole('list', { name: 'Latest misses' }).getByRole('button');
  await expect(misses.first()).toBeVisible();
  await misses.first().click();
  const panel = page.getByRole('complementary', { name: /^Shipment / }).getByLabel('Handling instructions', { exact: true });
  await expect(panel).toContainText('Missed');
  await expect(panel).toContainText(/\d+ of \d+ followed/);
  const name = await panel.getByRole('checkbox', { checked: false }).first().getAttribute('aria-label');
  const box = panel.getByRole('checkbox', { name: name! }).first();
  // the box is checked once the tick is recorded, which is a moment after the click
  await box.click();
  await expect(box).toBeChecked({ timeout: 15_000 });
  expect(app.errors).toEqual([]);
});
