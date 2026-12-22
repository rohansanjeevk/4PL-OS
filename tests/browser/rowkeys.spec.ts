// Rows that open something work from the keyboard (#1068): they take focus, and Enter or Space opens them.
import { test, expect } from './fixtures';

test('a table row opens with Enter and Space, and an empty screen has a heading', async ({ app }) => {
  const { page } = app;
  await app.open('evolution');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Versions', exact: true }).click();
  for (const [name, key] of [
    ['Built-in ETA drift warning', 'Enter'],
    ['Built-in carried-delay predictor', 'Space'],
  ]) {
    await expect(main.getByRole('heading', { name, exact: true })).toHaveCount(0);
    const row = main.getByRole('row').filter({ hasText: name });
    await row.focus();
    await expect(row).toBeFocused();
    await page.keyboard.press(key);
    await expect(main.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  await app.open('audit');
  await main.getByRole('button', { name: 'Claims', exact: true }).click();
  await expect(main.getByRole('heading', { name: 'No claims yet' })).toBeVisible();
  expect(app.errors).toEqual([]);
});
