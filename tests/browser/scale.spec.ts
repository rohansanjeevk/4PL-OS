// Scale (#100): add simulated shipments with history through the scale test, then open every screen and time it.
// CI adds 1,000; set SCALE_N=10000 locally for the full test (timings are printed and recorded in STATUS).
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

const ROUTES = ['tower', 'mywork', 'globe', 'radar', 'twin', 'ops', 'shipments', 'exceptions', 'intake', 'network', 'data', 'orders', 'audit', 'analytics', 'evolution'];
const N = Number(process.env.SCALE_N ?? 1000);

test(`every screen opens with ${N} shipments`, async ({ app }) => {
  const { page } = app;
  test.setTimeout(Math.max(240_000, N * 60));
  await app.open('data');
  const t0 = Date.now();
  await page.getByRole('group', { name: 'Scale test' }).getByRole('button', { name: `+${N.toLocaleString('en-IN')}` }).click();
  await expect(page.getByText(new RegExp(`${N.toLocaleString('en-IN')} simulated shipments added`))).toBeVisible({ timeout: N * 50 });
  const loadMs = Date.now() - t0;
  await expect(page.getByTestId('perf')).toContainText(/Last projection: [\d,]+ shipments/, { timeout: 60_000 });
  const perf = await page.getByTestId('perf').innerText();
  const times: string[] = [`load ${loadMs} ms`, perf];
  for (const r of ROUTES) {
    const t = Date.now();
    await page.evaluate((h) => (location.hash = h), r);
    await expect(page.locator('main')).toBeVisible();
    await page.waitForFunction(() => new Promise((res) => requestAnimationFrame(() => setTimeout(() => res(true), 0))));
    const ms = Date.now() - t;
    times.push(`${r} ${ms} ms`);
    expect(ms, `${r} opened within 15 s`).toBeLessThan(15_000);
  }
  console.log(times.join('\n'));
  expect(app.errors).toEqual([]);
});
