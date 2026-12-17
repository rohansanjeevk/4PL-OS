// Yard and gate twin (#177): a peak day at a site with sample dock records shows waiting and detention with
// ranges, and a what-if changes them.
import { test, expect, loadDemo } from './fixtures';

test('yard twin: a peak day with ranges, and what-ifs that change it', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Docks', exact: true }).click();
  const docks = page.getByLabel('Dock appointments');
  await docks.getByRole('button', { name: 'Use sample dock records' }).click();
  await expect(page.getByRole('table', { name: 'Day at the docks' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('tab', { name: 'Yard twin' }).click();
  const view = page.getByLabel('Yard twin', { exact: true });
  await expect(view).toContainText('Simulated, never measured');
  await expect(page.getByTestId('yard-basis')).toContainText('A peak day');
  await expect(page.getByTestId('yard-summary')).toContainText(/Waiting per truck \d/);
  await expect(page.getByTestId('yard-summary')).toContainText(/Detention [\d.]+ h/);
  const table = page.getByRole('table', { name: 'Yard what-ifs' });
  await expect(table.getByRole('row')).toHaveCount(7);
  await expect(table).toContainText('Another door');
  await expect(table).toContainText('Tighter arrival windows');
  // checked against recorded days (#252): the sample gate times are practice data
  const bt = page.getByLabel('Twin against recorded days', { exact: true });
  await expect(bt).toContainText('Practice data');
  await expect(page.getByTestId('yard-bt-summary')).toContainText(/Not enough recorded days|inside the twin’s range on \d+ of \d+ days \(\d+% to \d+%\)/);
  const before = await page.getByTestId('yard-summary').innerText();
  await view.getByLabel('Trucks on the day').fill('80');
  await expect(page.getByTestId('yard-summary')).not.toHaveText(before);
  await view.getByRole('button', { name: 'Edit the yard' }).click();
  await view.getByLabel('yard spots').fill('1');
  await view.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(view).toContainText('Yard set up at');
  await expect(view).toContainText('1 spots');
  expect(app.errors).toEqual([]);
});
