// The guide (#118): every step of every tour opens its screen and finds what it points at, the picker lists the
// tours with progress, and progress is kept.
import { test, expect, loadDemo } from './fixtures';

// Drawing the 3D maps without a graphics card took over 20 s on one step on the test machines (#879). The app has flat
// versions for browsers without 3D, and the tours point at the same parts there; the maps have their own tests.
test.use({ launchOptions: { args: ['--disable-3d-apis'] } });
const no3d = (e: string) => /THREE\.WebGLRenderer: .*(context could not be created|Error creating WebGL context)/.test(e);

test('every step of every tour finds what it points at', async ({ app }) => {
  const { page } = app;
  test.setTimeout(600_000);
  await loadDemo(app);
  await page.getByRole('button', { name: 'Guided demo' }).click();
  const bar = page.getByRole('region', { name: 'Guided demo' });
  await bar.getByRole('button', { name: 'All tours' }).click();
  const titles = await page.getByRole('list', { name: 'Tours' }).getByRole('listitem').evaluateAll((els) => els.map((e) => e.querySelector('span')?.textContent ?? ''));
  expect(titles.length).toBeGreaterThanOrEqual(8);
  const missing: string[] = [];
  for (const title of titles) {
    if (!(await page.getByRole('list', { name: 'Tours' }).isVisible())) await bar.getByRole('button', { name: 'All tours' }).click();
    await page.getByRole('list', { name: 'Tours' }).getByRole('listitem').filter({ hasText: title }).first().click();
    for (;;) {
      const head = await bar.locator('span.text-ai').first().innerText();
      const step = await bar.locator('span.text-\\[14px\\]').first().innerText();
      // the story's action steps change the world; this test only checks the guide finds its targets
      // the guide looks for up to 3 s for each part, so wait for its answer, not a fixed time (#879)
      await expect(bar).not.toHaveAttribute('data-step', 'looking', { timeout: 20_000 });
      if ((await bar.getAttribute('data-step')) === 'missing') missing.push(`${head} — ${step}`);
      const nextBtn = bar.getByRole('button', { name: 'Next', exact: true });
      if (!(await nextBtn.count())) break;
      await nextBtn.click();
    }
  }
  expect(missing, `steps whose target was not found:\n${missing.join('\n')}`).toEqual([]);
  await bar.getByRole('button', { name: 'All tours' }).click();
  await expect(page.getByRole('list', { name: 'Tours' })).toContainText('Done');
  expect(app.errors.filter((e) => !no3d(e))).toEqual([]);
});
