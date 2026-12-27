// Where the live version goes wrong, and a round aimed at it (#841). Claude is replaced by a stand-in that keeps the
// prompts it was sent, so the test can see that the aim reached it.
import { test, expect } from './fixtures';

test('a weak spot or a person’s own words can aim a round, and the panel fits a phone', async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await page.addInitScript(() => {
    const w = window as any;
    w.__prompts = [];
    w.claude = {
      use: async (cap: string) => {
        if (cap !== 'sample') throw new Error('not available in this test');
        const json = async (...a: unknown[]) => {
          w.__prompts.push(JSON.stringify(a));
          const n = w.__prompts.length;
          return { candidates: [{ title: `Aimed try ${n}`, rationale: 'A stand-in.', code: JSON.stringify(a).includes('predictClearanceH') ? `function predictClearanceH(f) {\n  return f.customs.plannedH + ${n};\n}` : `function predictDelayH(f) {\n  return f.carriedDelayH + ${n};\n}` }] };
        };
        return { json, limits: async () => ({}) };
      },
    };
  });
  await app.open('evolution');
  await page.getByRole('button', { name: 'Test data', exact: true }).click();
  await page.getByLabel('World size').selectOption({ label: '90 days · ~2,300 shipments' });
  await page.getByRole('button', { name: /Generate (the|a new) world/ }).click();
  await expect(page.getByText('Built in')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Versions', exact: true }).click();
  const weak = page.getByTestId('weak');
  await expect(weak).toContainText(/Biggest loss: .+, \d+% of all hours of error, \d+\.\d times the average/, { timeout: 120_000 });
  const rows = weak.getByRole('table', { name: 'Weak spots' }).getByRole('row');
  expect(await rows.count()).toBeGreaterThan(1);

  await weak.getByRole('button', { name: 'Work on this' }).first().click();
  await expect(page.getByText(/Rewriting the ETA predictor: done/)).toBeVisible({ timeout: 60_000 });
  const prompts = () => page.evaluate(() => (window as any).__prompts as string[]);
  expect((await prompts())[0]).toContain('AIM OF THIS ROUND');
  expect((await prompts())[0]).toContain('loses most on');
  await page.getByRole('row', { name: /Aimed try 1/ }).click();
  await expect(page.getByText(/^Asked for: /)).toBeVisible();

  await weak.getByLabel('What should get better?').fill('ocean arrivals in the monsoon');
  await weak.getByRole('button', { name: 'Ask Claude' }).click();
  await expect.poll(async () => (await prompts()).length, { timeout: 60_000 }).toBeGreaterThan(1);
  expect((await prompts())[1]).toContain('ocean arrivals in the monsoon');
  await expect(page.getByText(/Rewriting the ETA predictor: done/)).toBeVisible({ timeout: 60_000 });

  await weak.getByRole('button', { name: 'Early warnings' }).click();
  await expect(weak).toContainText(/of all wrong calls|No group is clearly worse/, { timeout: 60_000 });
  await weak.getByRole('button', { name: 'Arrival times' }).click();
  await expect(weak).toContainText('Biggest loss');

  // customs clearance (#1072): its own groups, and a round aimed at one of them
  await weak.getByRole('button', { name: 'Customs clearance' }).click();
  await expect(weak).toContainText(/times the average per clearance/, { timeout: 60_000 });
  const before = (await prompts()).length;
  await weak.getByRole('button', { name: 'Work on this' }).first().click();
  await expect.poll(async () => (await prompts()).length, { timeout: 60_000 }).toBeGreaterThan(before);
  expect((await prompts())[before]).toContain('AIM OF THIS ROUND');
  expect((await prompts())[before]).toContain('predictClearanceH');
  await expect(page.getByText(/customs clearance.*: done/i)).toBeVisible({ timeout: 60_000 });

  for (const [width, height] of [[1024, 768], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await weak.scrollIntoViewIfNeeded();
    const go = (await weak.getByRole('button', { name: 'Work on this' }).first().boundingBox())!;
    expect(go.x + go.width, `the button is on screen at ${width} px`).toBeLessThanOrEqual(width);
    const box = (await weak.boundingBox())!;
    expect(box.x, `${width} px`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${width} px`).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  expect(app.errors).toEqual([]);
});
