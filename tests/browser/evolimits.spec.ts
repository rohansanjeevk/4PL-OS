// The two limits on Live (#908), in the app: a version proven only on a simulated world runs in the sandbox and not in
// Live; it is then tested on Live's own deliveries and approved, and a practice check cannot take it out. Claude is a
// stand-in with one fixed candidate, and the "real" deliveries are made up here and written as Live's.
import { test, expect } from './fixtures';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { creationEvent, makePlan, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { D, H } from '../../src/kernel/ids';

const KEY = 'fourpl-os-local-v1';
const NOW = new Date('2026-12-22T09:00:00Z');
/** Deliveries that always slip two days at the very end, which the version the OS came with cannot foresee. */
function deliveries(n: number, ws?: 'live') {
  const now = Math.floor(NOW.getTime() / D) * D;
  const W = new World(DEFAULT_WORLD);
  const docs: Record<string, unknown> = {};
  for (let i = 0; i < n; i++) {
    const { id, plan, createdAt } = makePlan(i, 977, now - 5 * D, 90);
    const evs = [creationEvent(id, plan, createdAt), ...script(id, plan, [], W)];
    const end = project(evs, now + 400 * D).get(id)!.actualDelivery!;
    const events = evs.map((e) => (e.occurredAt >= end ? { ...e, occurredAt: e.occurredAt + 48 * H, recordedAt: e.recordedAt + 48 * H, ...(e.type === 'MILESTONE' ? { at: e.at + 48 * H } : {}) } : e)).filter((e) => e.recordedAt <= now);
    docs[`events/${ws ? 'live_' : ''}b${i}`] = { kind: 'batch', events: ws ? events.map((e) => ({ ...e, ws })) : events };
  }
  return docs;
}

test('Live runs only what passed on real deliveries, and practice cannot take it out', async ({ app }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await page.clock.install({ time: NOW }); // the simulated year depends on the date, and so does whether the stand-in passes
  await page.addInitScript(
    ([key, docs]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, docs);
      // on a busy network it uses what others met; on a quiet one it adds the two days Live's deliveries always slip
      const code = 'function predictDelayH(f) {\n  const busy = f.route.reduce((a, r) => a + r.netN, 0) >= 6;\n  return f.carriedDelayH + (busy ? 0.3 * f.route.reduce((a, r) => a + (r.net7dH || 0), 0) : 44);\n}';
      (window as any).claude = {
        use: async (cap: string) => {
          if (cap !== 'sample') throw new Error('not available in this test');
          return { json: async () => ({ candidates: [{ title: 'Delay others met', rationale: 'Adds what others met on the steps ahead.', code }] }), limits: async () => ({}) };
        },
      };
    },
    [KEY, JSON.stringify(deliveries(150, 'live'))] as const,
  );
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const over = page.getByTestId('evo-overview');
  await app.open('evolution');

  // proven on a simulated world, and approved, in the sandbox
  await button('Test data').click();
  await page.getByLabel('World size').selectOption({ label: '1 year · ~9,000 shipments' });
  await page.getByRole('button', { name: /Generate (the|a new) world/ }).click();
  await expect(page.getByText('Built in')).toBeVisible({ timeout: 90_000 });
  await button('Versions').click();
  await button('Rewrite the ETA predictor').click();
  await expect(page.getByText(/Rewriting the ETA predictor: done/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('row', { name: /Delay others met/ }).click();
  await button('Approve and ship live').click();
  await expect(page.getByText(/Watching: \d+ of 6 deliveries/)).toBeVisible({ timeout: 30_000 });

  // Live does not run it
  await button('Live').click();
  await page.evaluate(() => (location.hash = 'evolution'));
  await button('Overview').click();
  await expect(over).toContainText('Nothing yet. The OS runs the predictor and the warning rule it came with.');
  const list = over.getByRole('region', { name: 'Needs real deliveries' });
  await expect(list).toContainText('Delay others met');
  await list.getByRole('button', { name: 'Open' }).click();
  const proof = page.getByTestId('real-proof');
  await expect(proof).toContainText('Not yet proven on your real deliveries.');
  await expect(button('Approve and ship live')).toBeDisabled();
  for (const [width, height] of [[390, 844], [1280, 720]] as const) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width} px`).toBeLessThanOrEqual(0);
  }

  // it passes on real deliveries, and a person approves it
  await button('Test on real deliveries').click();
  await expect(proof).toContainText('it can run in Live', { timeout: 60_000 });
  await button('Approve and ship live').click();
  await expect(page.getByText(/Watching: \d+ of 6 deliveries/)).toBeVisible({ timeout: 30_000 });
  await button('Overview').click();
  await expect(page.getByTestId('descent')).toContainText(/Delay others met.*Live now/s);

  // practice shipments find it worse: the sandbox drops it, Live keeps it
  await page.waitForTimeout(500); // the local store saves 300 ms after a write
  await page.evaluate((key) => {
    const docs = JSON.parse(localStorage.getItem(key)!);
    const id = Object.values<any>(docs).flatMap((d) => d.event ?? []).find((e: any) => e.type === 'MODULE_PROMOTED').moduleId;
    const t = Date.now();
    const base = { aggregateId: 'evolve', shipmentId: '_evolve', occurredAt: t, recordedAt: t, source: 'manual', actor: 'system', moduleId: id };
    docs['events/w1'] = { kind: 'event', event: { ...base, id: 'w1', type: 'WATCH_CLOSED', expectedLift: 0.1, realizedLift: -0.3, n: 6, verdict: 'rolled_back', harness: 2 } };
    docs['events/w2'] = { kind: 'event', event: { ...base, id: 'w2', type: 'MODULE_ROLLED_BACK', kind: 'eta', reason: 'Worse on practice shipments', auto: true } };
    localStorage.setItem(key, JSON.stringify(docs));
  }, KEY);
  await page.reload();
  await button('Overview').click();
  await expect(page.getByTestId('descent')).toContainText(/Delay others met.*Live now/s);
  await expect(page.getByTestId('descent')).not.toContainText('Rolled back');
  await button('Sandbox').click();
  await page.evaluate(() => (location.hash = 'evolution'));
  await button('Overview').click();
  await expect(page.getByTestId('descent')).toContainText('Worse on practice shipments');
  expect(app.errors).toEqual([]);
});

test('practice deliveries never stand in for real ones after a switch to Live', async ({ app }) => {
  const { page } = app;
  await page.clock.install({ time: NOW });
  const code = 'function predictDelayH(f) {\n  return f.carriedDelayH + 44;\n}';
  const t = NOW.getTime() - H;
  const base = { aggregateId: 'evolve', shipmentId: '_evolve', occurredAt: t, source: 'manual', actor: 'me' };
  const met = (score: number) => ({ score, higherIsBetter: false, label: 'Mean error (hours)', n: 400, errors: 0, ms: 1, detail: { Bench: 'Live history' } });
  const docs = {
    ...deliveries(150),
    'events/p1': { kind: 'event', event: { ...base, id: 'p1', recordedAt: t, type: 'MODULE_PROPOSED', module: { id: 'mod_p', kind: 'eta', version: 1, title: 'Good in practice', code, parentId: 'mod_eta_seed', author: 'claude', strategyVersion: 1, rationale: 'Adds two days.' } } },
    'events/p2': { kind: 'event', event: { ...base, id: 'p2', recordedAt: t + 1, type: 'MODULE_EVALUATED', moduleId: 'mod_p', metrics: met(10), baseline: met(40), passed: true, margin: 0.03, harness: 2 } },
  };
  await page.addInitScript(([key, d]) => localStorage.getItem(key) || localStorage.setItem(key, d), [KEY, JSON.stringify(docs)] as const);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await app.open('evolution');
  // the sandbox has replayed its practice deliveries, and they are in memory when the workspace changes
  await expect(page.getByTestId('evo-overview')).toContainText('From delivered practice shipments.', { timeout: 30_000 });
  await button('Live').click();
  await page.evaluate(() => (location.hash = 'evolution'));
  await button('Versions').click();
  await expect(page.getByRole('heading', { name: 'Good in practice' })).toBeVisible();
  await button('Test on real deliveries').click();
  await expect(page.getByRole('status').filter({ hasText: 'Too few real deliveries to test it: 0 so far.' })).toBeVisible();
  await expect(button('Approve and ship live')).toBeDisabled();
  expect(app.errors).toEqual([]);
});
