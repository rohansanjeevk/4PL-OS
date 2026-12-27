// Recorded robots (#281): the sample VDA 5050 recording replays in the automated warehouse's 3D view, says it is made
// up, and a file with nothing usable is refused with the reason.
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('recorded robots: the sample replays, labelled, and a bad file is refused', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Warehouse twin', exact: true }).click();
  await page.locator('[aria-label="Warehouse twin"].scroll-y').getByRole('button', { name: 'Use sample layouts' }).click();
  await expect(page.getByTestId('wh-base')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('tab', { name: 'Automated (3D)' }).click();
  const panel = page.getByTestId('recorded-robots');
  await panel.getByRole('button', { name: 'Replay the sample recording' }).click();
  const summary = page.getByTestId('recorded-robots-summary');
  await expect(summary).toContainText('Sample recording, made up for practice', { timeout: 30_000 });
  await expect(summary).toContainText('from 4 robots');
  await expect(summary).toContainText('10 minutes');
  const observations = panel.getByRole('region', { name: 'Recorded movement observations' });
  await expect(observations).toContainText('simulated sample');
  await expect(observations).toContainText('AMR-01');
  await expect(observations).toContainText('No model setting changes');
  const view = page.getByLabel('Automated warehouse', { exact: true });
  await expect(view.locator('canvas').or(view.getByText('The 3D view could not start'))).toBeVisible({ timeout: 30_000 });
  await panel.getByLabel('Recorded robot messages file').setInputFiles({ name: 'bad.jsonl', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}\nnot json') });
  await expect(panel.getByRole('alert')).toContainText('needs a serial number, a timestamp and a position');
  await panel.getByRole('button', { name: 'Stop the replay' }).click();
  await expect(summary).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
