// A viewer's sample-data buttons in Network (#1432): off, with the reason, instead of a press that fails in silence.
import { test, expect } from './fixtures';

const TABS = [
  ['Docks', 'Use sample dock records'],
  ['Warehouse twin', 'Use sample layouts'],
  ['Partners', 'Use sample documents'],
] as const;

test('sample buttons are off for a viewer and on for an admin', async ({ app }) => {
  const { page } = app;
  const each = async (check: (name: string) => Promise<void>) => {
    await app.open('network');
    for (const [tab, name] of TABS) {
      await page.locator('main').getByRole('button', { name: tab, exact: true }).click();
      await check(name);
    }
  };
  const button = (name: string) => page.locator('main').getByRole('button', { name, exact: true });
  await each(async (name) => expect(button(name)).toBeEnabled());
  await page.evaluate(() => localStorage.setItem('fourpl-role-preview', 'viewer'));
  await page.reload();
  await each(async (name) => {
    await expect(button(name)).toBeDisabled();
    await expect(button(name)).toHaveAttribute('title', 'Your role can read this, not change it');
  });
  expect(app.errors).toEqual([]);
});
