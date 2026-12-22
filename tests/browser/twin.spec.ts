// The digital twin's What if (ported from smoke11.py): a preset runs the strike through the twin and the headline
// says what it would do to deliveries in flight, and scoring the twin against what happened gives its skill.
import { test, expect } from './fixtures';

test('a what-if preset changes the headline, and the twin can be scored', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open();
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.getByRole('button', { name: 'Generate 100 simulated shipments' })).toBeHidden({ timeout: 60_000 });
  await page.evaluate(() => (location.hash = 'twin'));
  const main = page.locator('main');
  await expect(main.getByRole('tab', { name: 'What if' })).toHaveAttribute('aria-selected', 'true');
  const headline = main.getByRole('heading', { level: 1 }).first();
  await expect(headline).toHaveText(/As things stand|A port strike at/, { timeout: 60_000 });

  const preset = main.getByRole('button', { name: 'Nhava Sheva strike, starting now' });
  await expect(preset).toBeEnabled({ timeout: 60_000 });
  await preset.click();
  await expect(headline).toContainText(/port strike at Nhava Sheva/i, { timeout: 60_000 });
  await expect(headline).toContainText(/would (barely touch your freight|make about [\d.]+ more deliveries late)/);
  await expect(main.getByText('How many deliveries end up late')).toBeVisible();

  const score = main.getByRole('button', { name: 'Score the twin' });
  await expect(score).toBeEnabled({ timeout: 60_000 });
  await score.click();
  await expect(main.getByText(/Forecasts made 10 days ago, \d+ shipments/)).toBeVisible({ timeout: 90_000 });
  await expect(main.getByText(/Forecasts made 21 days ago, \d+ shipments/)).toBeVisible();
  await expect(main.getByText('Better than guessing the average').first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
