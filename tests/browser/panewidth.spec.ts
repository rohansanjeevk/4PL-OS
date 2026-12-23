// Sim & data beside an open shipment drawer (#1170): the page lays itself out by the width it has, not the window's,
// so no column runs under the next one and every field and Save button can be reached.
import { expect, loadDemo, test, type App } from './fixtures';

/** Fields and buttons in the main pane whose middle is under something else once scrolled to. */
const covered = (app: App) =>
  app.page.locator('main').evaluate((main) => {
    const out: string[] = [];
    for (const e of main.querySelectorAll('button, input, select, textarea')) {
      if (!e.getClientRects().length) continue;
      e.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = e.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (!top || !(e.contains(top) || top.contains(e) || top.closest('label')?.contains(e))) out.push(e.getAttribute('aria-label') ?? e.textContent?.trim() ?? e.tagName);
    }
    return out;
  });

/** Sections of the page whose content is wider than the room they were given, leaving out a box that scrolls sideways. */
const spilling = (app: App) =>
  app.page.locator('main').evaluate((main) =>
    [...main.querySelectorAll('[id^="sd-"], [id^="sd-"] > *')]
      .filter((e) => !e.classList.contains('scroll-x') && e.scrollWidth > e.clientWidth + 1)
      .map((e) => `${e.closest('[id^="sd-"]')!.id}: ${e.scrollWidth} px in ${e.clientWidth}`),
  );

test('Sim & data keeps its columns apart with the shipment drawer open and closed', async ({ app }) => {
  const { page } = app;
  const main = page.locator('main');
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'shipments'));
  await main.locator('tbody tr').first().click();
  const drawer = page.getByRole('complementary', { name: /^Shipment / });
  await expect(drawer).toBeVisible();

  await page.evaluate(() => (location.hash = 'data'));
  await main.getByRole('button', { name: 'Edit thresholds' }).click();
  await main.getByRole('button', { name: 'Edit costs' }).click();
  await expect(main.locator('[data-testid^="sharing-use-"]').first()).toBeAttached();

  // beside the drawer: one column, and the list of sections folds into a drop-down
  expect(await spilling(app)).toEqual([]);
  expect(await covered(app)).toEqual([]);
  await expect(main.getByLabel('Go to section')).toBeVisible();

  // a smaller laptop, where the pane is narrower still and the wide tables scroll inside their own section
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(drawer).toBeVisible();
  expect(await spilling(app)).toEqual([]);

  // the full window again, drawer closed
  await page.setViewportSize({ width: 1440, height: 1000 });
  await drawer.getByRole('button', { name: 'Close (Esc)' }).click();
  await expect(main.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Rules and limits' })).toBeVisible();
  expect(await spilling(app)).toEqual([]);
  expect(await covered(app)).toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await spilling(app)).toEqual([]);
  expect(app.errors).toEqual([]);
});
