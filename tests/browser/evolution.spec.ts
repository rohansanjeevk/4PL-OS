// Evolution beyond the ETA rewrite (ported from smoke7.py and smoke8.py): Claude rewrites the early-warning rule on a
// simulated world, the version waits for a person with its held-out verdict, the autonomous switch turns on and off
// (and the rail says when it is on), and a view Claude writes is built, pinned to Analytics and unpinned. Claude is
// replaced by a stand-in with fixed replies, so no network is used. The ETA rewrite and final set are in
// finalset.spec.ts, evoimpact.spec.ts and evosearch.spec.ts.
import { test, expect } from './fixtures';

test('a rewritten warning rule waits for approval, autonomy toggles, and a written view is pinned', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    const rule = {
      title: 'Warn on carried delay',
      rationale: 'Warns once the carried delay passes most of the late threshold.',
      code: "function warn(f) {\n  var d = f.carriedDelayH || 0;\n  if (d > (f.lateThresholdH || 24) * 0.8) return { severity: 'medium', title: 'Likely late delivery', detail: 'Carried delay ' + Math.round(d) + ' h' };\n  return null;\n}",
    };
    const eta = { title: 'Damped carried delay', rationale: 'Shrink the carried delay slightly.', code: 'function predictDelayH(f) {\n  return (f.carriedDelayH || 0) * 0.98 + 0.1;\n}' };
    const view = {
      title: 'Shipments by mode',
      rationale: 'Counts shipments by mode.',
      code: "function view(data) {\n  var m = {};\n  data.shipments.forEach(function (s) { var k = String(s.mode || 'other'); m[k] = (m[k] || 0) + 1; });\n  var bars = Object.keys(m).map(function (k) { return { label: k, value: m[k] }; });\n  return { kind: 'bar', title: 'Shipments by mode', bars: bars, note: 'Practice shipments' };\n}",
    };
    (window as any).claude = {
      use: async (cap: string) => {
        if (cap !== 'sample') throw new Error('not available in this test');
        return {
          json: async (p: string) => {
            if (p.includes('function view(data)')) return view;
            if (p.includes('function warn(f) -> null')) return { candidates: [rule] };
            if (p.includes('function predictDelayH(f) -> number')) return { candidates: [eta] };
            throw new Error('not handled by the stand-in');
          },
          limits: async () => ({}),
        };
      },
    };
  });
  await app.open();
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.getByRole('button', { name: 'Generate 100 simulated shipments' })).toBeHidden({ timeout: 60_000 });
  const main = page.locator('main');

  // the early-warning rule, rewritten on a simulated world
  await page.evaluate(() => (location.hash = 'evolution'));
  await page.getByRole('button', { name: 'Test data', exact: true }).click();
  await page.getByRole('button', { name: 'Simulated world' }).click();
  await page.getByLabel('World size').selectOption({ label: '90 days · ~2,300 shipments' });
  await page.getByRole('button', { name: /Generate (the|a new) world/ }).click();
  await expect(page.getByText('Built in', { exact: true })).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Versions', exact: true }).click();
  await page.getByRole('button', { name: 'Rewrite the early-warning rule' }).click();
  await expect(page.getByText(/Rewriting the early-warning rule: done/)).toBeVisible({ timeout: 90_000 });
  await page.getByRole('row', { name: /Warn on carried delay/ }).click();
  const approve = main.getByRole('button', { name: 'Approve and ship live' });
  await expect(approve).toBeVisible();
  const verdict = main.getByText(/(Passed|Did not pass) on held-out data/);
  await expect(verdict).toBeVisible();
  if (/Did not pass/.test(await verdict.innerText())) await expect(approve).toBeDisabled();

  // the autonomous switch, and the rail's mark while it is on
  const auto = main.getByRole('checkbox', { name: /Autonomous evolution/ });
  const mark = page.locator('[title="Autonomous evolution is on"]');
  await auto.check();
  await expect(main.getByText(/\d+ rounds left this session/)).toBeVisible();
  await expect(mark).not.toHaveCount(0);
  await auto.uncheck();
  await expect(auto).not.toBeChecked();
  await expect(mark).toHaveCount(0);

  // a view Claude writes, pinned to Analytics, then unpinned
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: 'Generated views', exact: true }).click();
  await expect(main.getByText('No pinned views yet.')).toBeVisible();
  await main.getByPlaceholder(/^e\.g\. Which lanes/).fill('How many shipments go by each mode?');
  await main.getByRole('button', { name: 'Build view' }).click();
  await expect(main.getByText('Shipments by mode').first()).toBeVisible({ timeout: 30_000 });
  await main.getByRole('button', { name: 'Pin to Analytics' }).click();
  await expect(main.getByText('How many shipments go by each mode?')).toBeVisible();
  await expect(main.getByText('No pinned views yet.')).toHaveCount(0);
  await main.getByRole('button', { name: 'Unpin' }).click();
  await expect(main.getByText('No pinned views yet.')).toBeVisible();
  expect(app.errors).toEqual([]);
});
