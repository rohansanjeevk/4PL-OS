// Exceptions on a phone and a tablet (#1546): one tap opens the exception, Back returns to the list, and it can be resolved.
import { test, expect, loadDemo } from './fixtures';

test('a tap opens an exception on a narrow screen', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await loadDemo(app);
  // the simulator stays still: it resolves exceptions itself, now and then the one being tapped (#879)
  await page.evaluate(() => localStorage.setItem('fourpl.autoSim', '0'));
  await page.reload();
  for (const [width, height] of [
    [390, 844],
    [820, 1180],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => (location.hash = 'exceptions'));
    const main = page.locator('main');
    const row = main.getByRole('option').getByRole('button').first();
    const back = main.getByRole('button', { name: 'Back to the list' });
    await expect(back).toBeHidden();
    await row.click();
    await expect(back).toBeInViewport();
    await expect(back).toBeFocused();
    const ack = main.getByRole('button', { name: 'Acknowledge', exact: true });
    if (width === 390) {
      await ack.click();
      await expect(ack).toBeHidden();
    }
    // what it covers is out of reach of the keyboard too
    const filter = main.getByRole('combobox').first();
    await expect(filter).toBeHidden();
    if (width === 390) await back.click();
    else await page.keyboard.press('Escape');
    await expect(back).toBeHidden();
    await expect(filter).toBeVisible();
    await expect(row).toBeFocused();
    // resolved, it leaves the list and the list is back
    await row.click();
    await main.getByRole('button', { name: /^Resolve…/ }).click();
    await main.getByRole('button', { name: 'Resolve', exact: true }).click();
    await expect(back).toBeHidden();
    await expect(row).toBeVisible();
    await expect(row, 'the keyboard is on the list, not lost with the one resolved').toBeFocused();
    // one that leaves the list by itself closes without Back: acknowledged, where only those not acknowledged are listed
    await main.getByRole('button', { name: /^Not acknowledged/ }).click();
    await row.click();
    await expect(back).toBeFocused();
    await page.keyboard.press('e');
    await expect(back).toBeHidden();
    await expect(row, 'the keyboard is on the list, not on the hidden Back').toBeFocused();
    await main.getByRole('button', { name: /^Open \d/ }).click();
  }
  // wide: the detail stays beside the list
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.locator('main').getByRole('button', { name: /^Resolve…/ })).toBeVisible();
  await expect(page.locator('main').getByRole('option').getByRole('button').first()).toBeVisible();
  await expect(page.locator('main').getByRole('button', { name: 'Back to the list' })).toBeHidden();
  expect(app.errors).toEqual([]);
});
