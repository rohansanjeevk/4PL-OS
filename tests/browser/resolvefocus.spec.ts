// Resolving an exception by keyboard (#1550): r and the button both move the keyboard into the form, and its boxes are named.
import { test, expect, loadDemo } from './fixtures';

test('r opens the resolve form with the keyboard in it', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'exceptions'));
  const main = page.locator('main');
  const reason = main.getByRole('combobox', { name: 'Resolution reason' });
  const note = main.getByRole('textbox', { name: 'Note for the audit trail, optional' });
  const button = main.getByRole('button', { name: 'Resolve…' });
  await expect(button).toBeVisible();
  await page.locator('body').press('r');
  await expect(reason).toBeFocused();
  // the r that opened it did not also pick a reason
  expect(await reason.evaluate((el: HTMLSelectElement) => el.selectedIndex)).toBe(0);
  await page.keyboard.press('Tab');
  await expect(note).toBeFocused();
  await page.keyboard.type('Carrier confirmed');
  await expect(note).toHaveValue('Carrier confirmed');

  // already open: r from the page goes back into it, and the note is kept
  await note.blur();
  await page.locator('body').press('r');
  await expect(reason).toBeFocused();
  await expect(note).toHaveValue('Carrier confirmed');

  await button.click();
  await expect(reason).toBeHidden();
  await button.click();
  await expect(reason).toBeFocused();

  await main.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(main.getByRole('textbox', { name: 'Comment', exact: true })).toBeFocused();
  expect(app.errors).toEqual([]);
});
