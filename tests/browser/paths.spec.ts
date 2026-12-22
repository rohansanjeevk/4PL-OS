// Paths: views by job (#729). A new user picks Finance and sees only finance apps and a finance home, tabs outside
// the path sit behind "More", they switch to Operations in one click, and an admin sets Planning as the default for
// a role, which a person with that role then gets.
import { test, expect } from './fixtures';

test('pick Finance, switch to Operations, and an admin default for a role', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open();
  const rail = page.getByRole('navigation', { name: 'Apps' });
  const main = page.locator('main');
  const pathButton = page.getByRole('button', { name: 'Choose a path' });

  // nothing chosen yet: every app, as before
  await expect(pathButton).toContainText('Everything');
  await expect(rail.getByRole('button', { name: /^Shipments/ })).toBeVisible();

  // pick Finance from the top bar
  await pathButton.click();
  await page.getByRole('menu', { name: 'Paths' }).getByRole('menuitemradio', { name: /^Finance/ }).click();
  await expect(pathButton).toContainText('Finance');
  await expect(rail.getByRole('button')).toHaveText([/Home/, /Audit/, /Analytics/, /Orders/, /Keys/]);

  // the finance home
  await rail.getByRole('button', { name: /^Home/ }).click();
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Finance');
  await expect(main.getByRole('region', { name: 'What needs you now' })).toBeVisible();
  await expect(main.getByRole('region', { name: 'Screens in this path' }).getByRole('button', { name: 'Audit', exact: true })).toBeVisible();
  await expect(main.getByRole('region', { name: 'Learn this path' })).toContainText('Money');

  // inside Audit, compliance is not a finance tab: it sits behind More
  await rail.getByRole('button', { name: /^Audit/ }).click();
  await expect(main.getByRole('button', { name: /^Invoices/ })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Compliance', exact: true })).toHaveCount(0);
  await main.getByRole('button', { name: /^More \(\d+\)/ }).click();
  await page.getByRole('menu', { name: 'More tabs' }).getByRole('menuitem', { name: 'Compliance' }).click();
  await expect(main.getByRole('button', { name: 'Compliance', exact: true })).toBeVisible();

  // the command palette still reaches a screen outside the path
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await palette.getByLabel('Search').fill('twin');
  await palette.getByRole('button', { name: 'Go to Twin' }).click();
  await expect(page).toHaveURL(/#twin$/);

  // add Operations as a second path, then switch in one click
  await page.keyboard.press('g');
  await page.keyboard.press('h');
  const choose = main.getByRole('region', { name: 'Choose your paths' });
  await expect(choose.getByRole('checkbox', { name: 'Finance', exact: true })).toBeChecked();
  await choose.getByRole('checkbox', { name: 'Operations', exact: true }).check();
  await choose.getByRole('button', { name: 'Save my paths' }).click();
  await expect(choose.getByRole('status')).toContainText('Finance, Operations');
  const mine = page.getByRole('group', { name: 'Your path' });
  await mine.getByRole('button', { name: 'Operations', exact: true }).click();
  await expect(mine.getByRole('button', { name: 'Operations', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(rail.getByRole('button', { name: /^Exceptions/ })).toBeVisible();
  await expect(rail.getByRole('button', { name: /^Audit/ })).toHaveCount(0);
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Operations');
  await mine.getByRole('button', { name: 'Finance', exact: true }).click();
  await expect(rail.getByRole('button', { name: /^Audit/ })).toBeVisible();

  // an admin sets Planning as the default for the Management role
  const defaults = main.getByRole('region', { name: 'Default paths for the team' });
  await defaults.getByLabel('Default for').selectOption('role');
  await defaults.getByLabel('Role').selectOption('management');
  await defaults.getByRole('group', { name: 'Default paths' }).getByRole('checkbox', { name: 'Planning' }).check();
  await defaults.getByRole('button', { name: 'Save default' }).click();
  await expect(defaults.getByRole('status')).toContainText('Planning for Management');
  await expect(defaults.getByRole('table', { name: 'Defaults set' })).toContainText('Role: Management');

  // a person who follows the default and says they work in management gets Planning
  await choose.getByRole('button', { name: 'Use the team default' }).click();
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  await main.getByRole('radiogroup', { name: 'Your role' }).getByRole('radio', { name: /^Management/ }).click();
  await expect(pathButton).toContainText('Planning');
  await expect(rail.getByRole('button', { name: /^Twin/ })).toBeVisible();
  await expect(rail.getByRole('button', { name: /^Shipments/ })).toHaveCount(0);

  // Everything is still one pick away
  await pathButton.click();
  await page.getByRole('menu', { name: 'Paths' }).getByRole('menuitemradio', { name: /^Everything/ }).click();
  await expect(rail.getByRole('button', { name: /^Shipments/ })).toBeVisible();

  expect(app.errors).toEqual([]);
});
