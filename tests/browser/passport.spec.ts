// Battery passport preparation file (#1037): from the lesson's practice case to the file, its gap, the missing list and
// the export, and back into the record from its own reference and link.
import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures';

test('a practice battery shipment gets a passport preparation file that its reference reopens', async ({ app }) => {
  const { page } = app;
  await app.open('academy');
  await page.evaluate(() => localStorage.setItem('fourpl-academy-lesson', 'battery-passport'));
  await page.reload();
  await page.getByRole('button', { name: 'Start the lesson' }).click();
  await expect(page.getByTestId('lesson-step')).toContainText('Open your practice shipment');
  const ref = /LSN-[A-Z0-9]+/.exec(await page.getByTestId('lesson-step').innerText())![0];
  const search = page.getByRole('dialog', { name: 'Command palette' });
  await page.keyboard.press('Control+k');
  await search.getByRole('combobox').or(search.locator('input')).first().fill(ref);
  await expect(search.getByText(ref).first()).toBeVisible();
  await page.keyboard.press('Enter');
  const aside = page.locator('aside');
  await expect(aside).toContainText(ref);
  // Enter in the search box must not also press the button that gets the focus back
  await expect(page.getByRole('region', { name: 'Lesson' })).toContainText(`practice case ${ref}`);
  await aside.getByRole('button', { name: /^Documents/ }).click();
  const box = aside.getByRole('region', { name: 'Battery passport' });
  await box.getByRole('button', { name: 'Prepare passport file' }).click();
  const file = box.getByTestId('passport-file');
  await expect(box.getByTestId('passport-label')).toContainText('Preparation file, not a registered passport');
  await expect(box.getByTestId('passport-label')).toContainText('Simulated data');
  await expect(file.getByRole('region', { name: 'Gaps in the custody chain' })).toContainText('Leg 2: no recorded time of handing the goods on');
  await expect(file.getByRole('region', { name: 'Who held it' })).toContainText('kg CO₂e (');
  await expect(file.getByRole('region', { name: 'What others must supply' }).getByRole('listitem').filter({ hasText: 'Chemistry' })).toContainText('Missing');

  const [download] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: 'Passport JSON' }).click()]);
  const saved = JSON.parse(readFileSync(await download.path(), 'utf8'));
  expect(saved.file.label).toBe('Preparation file, not a registered passport');
  expect(saved.file.missing.every((p: { value: unknown }) => p.value === null)).toBe(true);

  // the reference typed into the search box, as a hand scanner would
  await aside.getByRole('button', { name: 'Timeline' }).click();
  await page.keyboard.press('Control+k');
  await search.locator('input').first().fill(saved.file.reference);
  await expect(search.getByText('Open the passport preparation file')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(file).toBeVisible();

  // the QR code's link, opened fresh
  const link = (await file.getByRole('img', { name: /^QR code/ }).getAttribute('aria-label'))!.replace('QR code ', '');
  expect(link).toContain('#passport=');
  await page.evaluate(() => localStorage.removeItem('fourpl-academy-lesson'));
  await page.goto('about:blank');
  await page.goto(link);
  await expect(file).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await box.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  expect(app.errors).toEqual([]);
});
