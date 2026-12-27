// The arrivals river on the Tower (#1074): it opens the screen, a stretch of days filters the list by drag and by
// keyboard, a status narrows it, and a row opens the shipment.
import { test, expect } from './fixtures';

test('the river opens the Tower and filters the deliveries due', async ({ app }) => {
  const { page } = app;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  const river = main.getByRole('region', { name: 'Arrivals river' });
  await expect(river).toBeVisible({ timeout: 60_000 });
  await expect(river).toContainText('Simulated: sandbox data');
  const list = main.getByTestId('deliveries-due');
  await expect(list.locator('tbody tr').first()).toBeVisible();

  // by keyboard: a day, then Shift and an arrow for a stretch, then Escape
  const row = river.getByRole('group', { name: /^Days due/ });
  const count = async (d: number) => Number(/(\d+) due/.exec((await row.locator(`[data-day="${d}"]`).getAttribute('aria-label')) ?? '')?.[1] ?? 0);
  await row.locator('[data-day="0"]').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(row.locator('[aria-pressed="true"]')).toHaveCount(3);
  const n = (await count(1)) + (await count(2)) + (await count(3));
  await expect(list).toContainText(` · ${n}`);
  await page.keyboard.press('Escape');
  await expect(row.locator('[aria-pressed="true"]')).toHaveCount(0);

  // by dragging across the picture
  const pic = river.getByRole('img', { name: /^Arrivals over the next two weeks/ });
  const box = (await pic.boundingBox())!;
  const x = (d: number) => box.x + 124 + ((box.width - 124) / 14) * (d + 0.5);
  await page.mouse.move(x(2), box.y + 4);
  await page.mouse.down();
  await page.mouse.move(x(4), box.y + 4, { steps: 4 });
  await page.mouse.move(x(6), box.y + 4, { steps: 4 });
  await page.mouse.up();
  await expect(row.locator('[aria-pressed="true"]')).toHaveCount(5);
  await river.getByRole('button', { name: 'Show all days' }).click();

  // a status, on its own
  const late = river.getByRole('group', { name: 'Show by status' }).getByRole('button', { name: /^Late/ });
  const nLate = Number(/\d+/.exec(await late.innerText())![0]);
  await late.click();
  await expect(list).toContainText(`late only · ${nLate}`);
  if (nLate) await expect(list.locator('tbody tr').first()).toContainText('Late');
  await list.getByRole('button', { name: 'Clear' }).click();

  // a row opens its shipment
  const ref = (await list.locator('tbody .mono').first().innerText()).trim();
  await list.locator('tbody button').first().click();
  await expect(page.getByRole('dialog').or(page.locator('aside')).filter({ hasText: ref }).first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
