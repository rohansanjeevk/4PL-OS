// A shipment as a journey (#1075): the chart on a shipment, picking a mark by pointer and keyboard, what it opens,
// the arrival as dots, replay, and a phone.
import { test, expect, loadDemo } from './fixtures';

test('a shipment in transit: plan against actual, arrival dots, and marks that open the record', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('shipments');
  await page.getByRole('row').filter({ hasText: /In transit|At port|In customs/ }).first().click();
  const j = page.getByTestId('journey');
  await expect(j.getByRole('heading')).toContainText(/Expected/);
  await expect(j.getByTestId('journey-dots').locator('circle')).toHaveCount(20);
  await expect(j.getByText(/Arrival: estimated from \d+ past predictions, simulated/)).toBeVisible();

  // the keyboard walks the marks, and Enter opens the step in the timeline
  const chart = j.getByRole('listbox');
  await chart.focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await expect(j.getByRole('option', { selected: true })).toHaveCount(1);
  await expect(j.getByTestId('journey-readout')).toContainText(/Planned/);
  await page.keyboard.press('Escape');
  await expect(j).toBeVisible();
  await expect(j.getByRole('option', { selected: true })).toHaveCount(0);

  // pointing at the dots says how many fall by then
  const dots = (await j.getByTestId('journey-dots').boundingBox())!;
  const dot = (await j.getByTestId('journey-dots').locator('circle').nth(15).boundingBox())!;
  expect(dots.height).toBeGreaterThan(10);
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await expect(j.getByTestId('journey-readout')).toContainText(/\d+ of 20 dots fall by/);

  // the same facts as a table
  await j.getByRole('button', { name: 'Show as a table' }).click();
  await expect(j.getByTestId('journey-table')).toContainText('Lost in this stretch');
  await expect(j.getByTestId('journey-table')).toContainText('Half of the arrival dots by then, an estimate');
  await j.getByRole('button', { name: 'Hide the table' }).click();

  // replayed: the present moment moves back
  await page.locator('#replay').fill(await page.locator('#replay').evaluate((e: HTMLInputElement) => String((Number(e.min) + Number(e.max)) / 2)));
  await expect(j.getByText('As of', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to live' }).click();

  await chart.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(page.locator('[id^="step-"]').last()).toBeInViewport();
  expect(app.errors).toEqual([]);
});

test('on a phone the journey fits the screen', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.setViewportSize({ width: 390, height: 844 });
  await app.open('shipments');
  await page.getByText(/^(In transit|At port|In customs)$/).filter({ visible: true }).first().click();
  const j = page.getByTestId('journey');
  await expect(j.getByRole('listbox')).toBeVisible();
  // the drawer slides in from the right, so its place counts once it has stopped (#879)
  await expect(async () => {
    const box = (await j.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
  }).toPass({ timeout: 10_000 });
  expect(await j.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  expect(app.errors).toEqual([]);
});
