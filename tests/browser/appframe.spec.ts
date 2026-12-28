// The app frame (#1073): the welcome in an empty sandbox, the command palette's recent items and preview, the mark on
// the rail, and motion that never holds a click up and is off when the person asks for less.
import { test, expect } from './fixtures';

test('the welcome says what the product does, loads the practice network, and comes back from the palette', async ({ app }) => {
  const { page } = app;
  await app.open();
  const main = page.locator('main');
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Find what carriers overcharged, and what is running late.');
  for (const door of [/Check freight invoices/, /See a late shipment/, /Watch agents/, /Look around/]) await expect(main.getByRole('button', { name: door })).toBeVisible();
  await expect(main.getByText('Everything in the sandbox is simulated.')).toBeVisible();
  await main.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(main.getByText('Active shipments', { exact: true })).toBeVisible({ timeout: 60_000 });

  await page.keyboard.press('Control+k');
  const pal = page.getByRole('dialog', { name: 'Command palette' });
  await pal.getByLabel('Search').fill('welcome');
  await pal.getByRole('button', { name: 'Show the welcome' }).click();
  await expect(main.getByRole('button', { name: 'Generate 100 simulated shipments' })).toHaveCount(0);
  await main.getByRole('button', { name: 'Open the Tower' }).click();
  await expect(main.getByText('Active shipments', { exact: true })).toBeVisible();
  expect(app.errors).toEqual([]);
});

test('the palette opens on what was used last, previews it, and follows the arrows', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.locator('main').getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.locator('main').getByText('Active shipments', { exact: true })).toBeVisible({ timeout: 60_000 });
  const rail = page.getByRole('navigation', { name: 'Apps' });
  await rail.getByRole('button', { name: 'Radar' }).click();
  await expect(rail.locator('[aria-current="page"]')).toContainText('Radar');
  await rail.getByRole('button', { name: 'Shipments' }).click();
  await page.locator('main tbody tr').first().click();
  const ref = await page.locator('aside[aria-label^="Shipment "] .mono').first().innerText();
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+k');
  const pal = page.getByRole('dialog', { name: 'Command palette' });
  const rows = pal.locator('ul').first().getByRole('button');
  await expect(rows.nth(0)).toContainText(ref);
  await expect(rows.nth(1)).toContainText('Go to Radar');
  const preview = pal.getByRole('complementary', { name: 'Preview' });
  await expect(preview).toContainText(ref);
  await expect(preview).toContainText('simulated');
  await expect(preview.getByRole('list', { name: 'Legs' })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(preview).toContainText('drifting from their normal');
  // the chosen row stays in view all the way down
  for (let i = 0; i < 18; i++) await page.keyboard.press('ArrowDown');
  await expect(pal.locator('li[data-at]')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(pal).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('a screen can be used while it is still arriving, and nothing moves with reduced motion', async ({ app }) => {
  const { page } = app;
  await app.open();
  // hold every animation at its first frames: a click must land all the same
  await page.addStyleTag({ content: '* { animation-duration: 30s !important; }' });
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  const at = (await page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: 'Shipments' }).boundingBox())!;
  const back = (await page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: 'Tower' }).boundingBox())!;
  await page.mouse.click(at.x + 20, at.y + 20);
  await expect(page).toHaveURL(/#shipments$/);
  await page.mouse.click(back.x + 20, back.y + 20);
  await expect(page).toHaveURL(/#tower$/);
  const b = (await page.locator('main').getByRole('button', { name: 'Take the tour' }).boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.getByRole('button', { name: 'Exit the guided demo' })).toBeVisible();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('body').press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(app.errors).toEqual([]);
});
