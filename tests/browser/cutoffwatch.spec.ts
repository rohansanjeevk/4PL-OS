// Cut-off watch (#2354): recorded cut-offs below the Shipments list, soonest
// first, passed / due soon / ok split, a leg with none recorded not checked
// rather than safe, the 24-hour due-soon line stated as an assumption,
// labelled simulated, and a person recording a cut-off there — writing a
// CUT_OFF_SET event and nothing filed, submitted, booked or contacted.
import { test, expect } from './fixtures';

const H = 3600_000;
test('recorded cut-offs show below the shipments list and one can be recorded', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const E = (x: object, id: string) => ({ id: `co${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 48 * H + n, recordedAt: now - 48 * H + n, source: 'sim', actor: 'sim', ...x });
  const ms = (code: string, h: number, locationId: string) => ({ code, plannedAt: now + h * H, locationId });
  const ship = (id: string, ref: string, leg: object, origin: string, destination: string) =>
    E({ type: 'SHIPMENT_CREATED', plan: { ref, refs: {}, clientId: 'KES', incoterm: 'FOB', origin, destination, pieces: 10, weightKg: 1000, legs: [leg] } }, id);
  const ocean = (depH: number) => ({ seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'INNSA', to: 'NLRTM', details: {}, milestones: [ms('RECEIVED', depH - 24, 'INNSA'), ms('DEPARTED', depH, 'INNSA'), ms('ARRIVED', depH + 480, 'NLRTM'), ms('DELIVERED', depH + 528, 'NLRTM')] });
  const events = [
    // Document cut-off already behind us, leg not left: passed as recorded.
    ship('co-passed', 'CO-PASSED', ocean(72), 'INNSA', 'NLRTM'),
    E({ type: 'CUT_OFF_SET', legSeq: 1, kind: 'document', cutoffAt: now - 2 * H }, 'co-passed'),
    // Air leg, VGM cut-off inside the assumed 24-hour line: due soon, and
    // the departure basis is the latest estimate, labelled as such.
    ship(
      'co-soon',
      'CO-SOON',
      { seq: 1, mode: 'air', partyId: 'EK', from: 'BOM', to: 'DXB', details: {}, milestones: [ms('RECEIVED', 6, 'BOM'), ms('DEPARTED', 30, 'BOM'), ms('ARRIVED', 36, 'DXB'), ms('DELIVERED', 60, 'DXB')] },
      'BOM',
      'DXB',
    ),
    E({ type: 'MILESTONE', classifier: 'EST', code: 'DEPARTED', legSeq: 1, at: now + 28 * H, locationId: 'BOM' }, 'co-soon'),
    E({ type: 'CUT_OFF_SET', legSeq: 1, kind: 'vgm', cutoffAt: now + 10 * H }, 'co-soon'),
    // Gate cut-off with time in hand.
    ship('co-ok', 'CO-OK', ocean(120), 'INNSA', 'NLRTM'),
    E({ type: 'CUT_OFF_SET', legSeq: 1, kind: 'gate', cutoffAt: now + 72 * H }, 'co-ok'),
    // No cut-off recorded: not checked, not safe — until one is recorded below.
    ship('co-none', 'CO-NONE', ocean(96), 'INNSA', 'NLRTM'),
  ];
  await page.addInitScript(
    ([key, v]) => {
      localStorage.setItem('fourpl.autoSim', '0');
      if (!localStorage.getItem(key)) localStorage.setItem(key, v);
    },
    ['fourpl-os-local-v1', JSON.stringify({ 'events/cutoffwatch': { kind: 'batch', source: 'sim', label: 'Practice cut-off watch', events } })] as const,
  );

  await app.open('shipments');
  const main = page.locator('main');
  const panel = main.locator('section[aria-label="Cut-off watch"]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('1 passed, 1 due soon, 1 with time in hand; 1 leg not checked');
  await expect(panel).toContainText('simulated');
  // Starts collapsed below the list, rows a list not a table, so the
  // Shipments table stays the first table in main.
  await expect(panel.locator('table')).toHaveCount(0);
  await expect(panel).not.toContainText('CO-PASSED');
  await expect(main.locator('table').first()).toContainText('CO-PASSED');
  await panel.getByRole('button', { name: 'Show cut-off watch' }).click();
  await expect(panel.locator('table')).toHaveCount(0);
  await expect(panel).toContainText('CO-PASSED');
  await expect(panel).toContainText('Document cut-off');
  await expect(panel).toContainText('passed');
  await expect(panel).toContainText('CO-SOON');
  await expect(panel).toContainText('VGM cut-off');
  await expect(panel).toContainText('due soon');
  await expect(panel).toContainText('(estimate)');
  await expect(panel).toContainText('CO-OK');
  await expect(panel).toContainText('Gate cut-off');
  await expect(panel.locator('li')).not.toContainText(['CO-NONE']);
  await expect(panel).toContainText('never assumed from the departure time');
  await expect(panel).toContainText('not checked, not safe');
  await expect(panel).toContainText('Under 24 hours is called due soon');
  await expect(panel).toContainText('24-hour line is an assumption, not a carrier rule');
  await expect(panel).toContainText('nothing is filed, submitted, booked, rebooked or contacted');

  const actedTypes = () =>
    page.evaluate(() => {
      const docs = JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { kind?: string; event?: { type?: string }; events?: { type?: string }[] }>;
      return Object.values(docs)
        .flatMap((d) => (d.kind === 'batch' ? (d.events ?? []) : d.event ? [d.event] : []))
        .map((e) => e.type ?? '');
    });
  const before = await actedTypes();

  // A person records a gate cut-off for the leg that had none.
  const at = new Date(now + 48 * H);
  const local = new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  await panel.getByLabel('Cut-off shipment and leg').selectOption('co-none|1');
  await panel.getByLabel('Cut-off kind').selectOption('gate');
  await panel.getByLabel('Cut-off time').fill(local);
  await panel.getByLabel('Cut-off note').fill('Carrier stated by phone');
  await panel.getByRole('button', { name: 'Record cut-off' }).click();
  await expect(panel).toContainText('Recorded: gate cut-off for CO-NONE');
  await expect(panel).toContainText('CO-NONE');
  await expect(panel).toContainText('1 passed, 1 due soon, 2 with time in hand; 0 legs not checked');

  // Recording writes the cut-off and nothing filed, submitted, booked or
  // contacted. (Prediction keeping may flush on load, so event types are
  // compared, not stored length.)
  await page.waitForTimeout(600); // let the debounced storage flush land before comparing
  const after = await actedTypes();
  const count = (xs: string[], t: string) => xs.filter((x) => x === t).length;
  const added = [...new Set(after)].filter((t) => count(after, t) > count(before, t));
  expect(count(after, 'CUT_OFF_SET')).toBe(count(before, 'CUT_OFF_SET') + 1);
  expect(added.filter((t) => /FILED|SUBMIT|BOOK|TENDER|MESSAGE|CONTACT|REBOOK/.test(t))).toEqual([]);
  expect(app.errors).toEqual([]);
});
