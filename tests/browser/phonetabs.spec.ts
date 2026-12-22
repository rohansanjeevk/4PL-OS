// On a phone an app's tabs are one drop-down (#922). A tour still opens the tab each step names and finds what it
// points at, and a stage on the Processes hub opens its tab.
import { test, expect, loadDemo } from './fixtures';

test('tours and process stages open tabs from the drop-down on a phone', async ({ app }) => {
  const { page } = app;
  test.setTimeout(300_000);
  await loadDemo(app);
  await page.setViewportSize({ width: 390, height: 844 });
  const main = page.locator('main');
  const pick = main.getByLabel('Tab', { exact: true });
  const bar = page.getByRole('region', { name: 'Guided demo' });
  const missing: string[] = [];
  const opened: Record<string, string[]> = {};
  for (const [name, route] of [['Twin', 'twin'], ['Network', 'network'], ['Client updates', 'clients'], ['Audit', 'audit']]) {
    await page.getByRole('button', { name: 'Academy', exact: true }).click();
    await main.getByRole('region', { name: 'Tours of each app' }).getByRole('button', { name: `Tour of ${name}`, exact: true }).click();
    const seen = (opened[route] = [] as string[]);
    for (;;) {
      await page.waitForTimeout(900);
      const step = await bar.locator('span.text-\\[14px\\]').first().innerText();
      if (await bar.getByText('The part this step describes is not on screen yet').count()) missing.push(`${name}: ${step}`);
      if (await pick.isVisible()) seen.push(await pick.inputValue());
      const next = bar.getByRole('button', { name: 'Next', exact: true });
      if (!(await next.count())) break;
      await next.click();
    }
    await bar.getByRole('button', { name: /^(Exit|Close|Done|Finish)/ }).first().click();
  }
  expect(missing).toEqual([]);
  expect(opened.twin).toEqual(expect.arrayContaining(['whatif', 'stress', 'design']));
  expect(opened.network).toEqual(expect.arrayContaining(['master', 'partners', 'risk']));
  expect(opened.clients).toEqual(expect.arrayContaining(['notices', 'weekly', 'review']));

  await page.evaluate(() => (location.hash = 'processes'));
  await main.getByRole('button', { name: 'Open stage: Write the playbook', exact: true }).click();
  await expect(page).toHaveURL(/#network$/);
  await expect(pick).toHaveValue('risk');
  expect(app.errors).toEqual([]);
});
