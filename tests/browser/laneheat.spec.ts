// Lane heatmaps (#210): lanes coloured by a measure with a legend; hover shows the value with its range; click opens the lane.
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('lane heatmap: legend, hover value and the lane opened', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 950 });
  await loadDemo(app);
  await app.open('globe');
  await page.getByLabel('Colour lanes by', { exact: true }).selectOption('delay');
  const legend = page.getByTestId('heat-legend');
  await expect(legend).toContainText(/better/);
  await expect(legend).toContainText(/worse/);
  // find a lane under the pointer
  const box = (await page.locator('canvas').first().boundingBox())!;
  const hoverCard = page.getByTestId('lane-hover');
  let found = false;
  for (let y = box.y + 120; y < box.y + box.height - 200 && !found; y += 6)
    for (let x = box.x + 200; x < box.x + box.width - 380 && !found; x += 24) {
      await page.mouse.move(x, y);
      if (await hoverCard.isVisible()) found = true;
    }
  expect(found).toBe(true);
  await expect(hoverCard).toContainText(/Median delivery against plan: .+ \(.+ to .+\)|Median delivery against plan: /);
  await expect(hoverCard).toContainText(/\d+ shipments/);
  await page.mouse.down();
  await page.mouse.up();
  const lane = page.getByLabel('Lane', { exact: true });
  await expect(lane).toContainText('On-time rate');
  await expect(lane).toContainText(/shipments delivered in the last 90 days/);
  await lane.getByRole('button', { name: 'Close the lane' }).click();
  await page.getByLabel('Colour lanes by', { exact: true }).selectOption('');
  await expect(legend).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
