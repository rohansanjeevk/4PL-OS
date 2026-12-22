// Narrated tours for every app (#544): "Start here" remembers the role and orders the tours for it, and every step
// of every app tour opens its app and finds the control it points at, with no errors.
import { test, expect, loadDemo } from './fixtures';

// Drawing the 3D maps without a graphics card took over 20 s on one step on the test machines (#879). The app has flat
// versions for browsers without 3D, and the tours point at the same parts there; the maps have their own tests.
test.use({ launchOptions: { args: ['--disable-3d-apis'] } });
const no3d = (e: string) => /THREE\.WebGLRenderer: .*(context could not be created|Error creating WebGL context)/.test(e);

test('start here orders the tours, and every app tour finds what it points at', async ({ app }) => {
  const { page } = app;
  test.setTimeout(600_000);
  await loadDemo(app);

  // Start here, in the Academy
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  const main = page.locator('main');
  const roles = main.getByRole('radiogroup', { name: 'Your role' });
  await roles.getByRole('radio', { name: /^Finance/ }).click();
  await expect(roles.getByRole('radio', { name: /^Finance/ })).toHaveAttribute('aria-checked', 'true');
  const tours = main.getByRole('region', { name: 'Tours of each app' });
  await expect(tours).toContainText('in order for finance');
  const order = await tours.getByRole('button').allInnerTexts();
  expect(order.slice(0, 2)).toEqual(['Tower', 'Audit']);
  expect(order.at(-1)).toBe('Academy');

  // remembered after a reload
  await page.reload();
  await page.getByRole('button', { name: 'Academy', exact: true }).click();
  await expect(main.getByRole('radiogroup', { name: 'Your role' }).getByRole('radio', { name: /^Finance/ })).toHaveAttribute('aria-checked', 'true');

  // an app tour opens from the Academy
  await main.getByRole('region', { name: 'Tours of each app' }).getByRole('button', { name: 'Tour of Tower', exact: true }).click();
  const bar = page.getByRole('region', { name: 'Guided demo' });
  await expect(bar).toContainText('Tower · 1 of');

  // walk every app tour
  await bar.getByRole('button', { name: 'All tours' }).click();
  const list = page.getByRole('list', { name: 'Apps, one tour each' });
  const titles = await list.getByRole('listitem').evaluateAll((els) => els.map((e) => e.querySelector('span')?.textContent ?? ''));
  expect(titles.length).toBeGreaterThanOrEqual(17);
  expect(titles[1]).toBe('Audit');
  const missing: string[] = [];
  const practise: string[] = [];
  for (const title of titles) {
    if (!(await list.isVisible())) await bar.getByRole('button', { name: 'All tours' }).click();
    await list.getByRole('listitem').filter({ has: page.locator('span', { hasText: new RegExp(`^${title}$`) }) }).first().click();
    for (;;) {
      const head = await bar.locator('span.text-ai').first().innerText();
      const step = await bar.locator('span.text-\\[14px\\]').first().innerText();
      // the guide looks for up to 3 s for each part, so wait for its answer, not a fixed time (#879)
      await expect(bar).not.toHaveAttribute('data-step', 'looking', { timeout: 20_000 });
      if ((await bar.getAttribute('data-step')) === 'missing') missing.push(`${head} — ${step}`);
      const nextBtn = bar.getByRole('button', { name: 'Next', exact: true });
      if (!(await nextBtn.count())) break;
      await nextBtn.click();
    }
    if (await bar.getByRole('button', { name: /^Practise it:/ }).count()) practise.push(title);
  }
  expect(missing, `steps whose target was not found:\n${missing.join('\n')}`).toEqual([]);
  expect(practise).toEqual(expect.arrayContaining(['Tower', 'Shipments', 'Exceptions', 'Client updates', 'Audit', 'Analytics']));
  expect(app.errors.filter((e) => !no3d(e))).toEqual([]);
});
