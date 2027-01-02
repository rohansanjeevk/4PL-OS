// Connection watch (#2343): hand-overs between legs still to come above the
// Shipments list, tightest first, each time labelled actual, estimate or plan,
// the 12-hour tight line stated as an assumption, labelled simulated, and
// opening a shipment writes nothing.
import { test, expect } from './fixtures';

const H = 3600_000;
test('tight and missed hand-overs show above the shipments in flight', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const E = (x: object, id: string) => ({ id: `cw${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 48 * H + n, recordedAt: now - 48 * H + n, source: 'sim', actor: 'sim', ...x });
  const ms = (code: string, h: number, locationId: string) => ({ code, plannedAt: now + h * H, locationId });
  const ship = (id: string, ref: string, legs: object[]) =>
    E(
      {
        type: 'SHIPMENT_CREATED',
        plan: { ref, refs: {}, clientId: 'KES', incoterm: 'DAP', origin: 'BHW', destination: 'DEL', pieces: 10, weightKg: 1000, legs },
      },
      id,
    );
  const legs = (mid: string, inH: number, outH: number) => [
    { seq: 1, mode: 'road', partyId: 'VRL', from: 'BHW', to: mid, details: {}, milestones: [ms('PICKED_UP', -30, 'BHW'), ms('ARRIVED', inH, mid)] },
    { seq: 2, mode: 'road', partyId: 'VRL', from: mid, to: 'DEL', details: {}, milestones: [ms('DEPARTED', outH, mid), ms('DELIVERED', outH + 30, 'DEL')] },
  ];
  const events = [
    // Planned slack 12h, but the inbound estimate slips 6h: 6h left, tight.
    ship('cw-ship-1', 'CW-TIGHT', legs('GGN', 24, 36)),
    E({ type: 'MILESTONE', classifier: 'EST', code: 'ARRIVED', legSeq: 1, at: now + 30 * H, locationId: 'GGN' }, 'cw-ship-1'),
    // Inbound now expected after the outbound leg leaves: missed as planned.
    ship('cw-ship-2', 'CW-MISSED', legs('GGN', 24, 36)),
    E({ type: 'MILESTONE', classifier: 'EST', code: 'ARRIVED', legSeq: 1, at: now + 40 * H, locationId: 'GGN' }, 'cw-ship-2'),
    // Legs meet at different places: counted apart, never judged.
    ship('cw-ship-3', 'CW-ELSEWHERE', [
      { seq: 1, mode: 'road', partyId: 'VRL', from: 'BHW', to: 'GGN', details: {}, milestones: [ms('PICKED_UP', -30, 'BHW'), ms('ARRIVED', 24, 'GGN')] },
      { seq: 2, mode: 'road', partyId: 'VRL', from: 'DEL', to: 'BHW', details: {}, milestones: [ms('DEPARTED', 26, 'DEL'), ms('DELIVERED', 56, 'BHW')] },
    ]),
  ];
  await page.addInitScript(
    ([key, v]) => {
      localStorage.setItem('fourpl.autoSim', '0');
      if (!localStorage.getItem(key)) localStorage.setItem(key, v);
    },
    ['fourpl-os-local-v1', JSON.stringify({ 'events/connectionwatch': { kind: 'batch', source: 'sim', label: 'Practice connection watch', events } })] as const,
  );

  await app.open('shipments');
  const main = page.locator('main');
  const panel = main.locator('section[aria-label="Connection watch"]');
  await expect(panel).toBeVisible();
  // Starts collapsed, rows a list not a table, so the Shipments table stays
  // the first table in main and opening the first shipment row still works.
  await expect(panel.locator('table')).toHaveCount(0);
  await expect(panel).not.toContainText('CW-TIGHT');
  await panel.getByRole('button', { name: 'Show connection watch' }).click();
  await expect(panel.locator('table')).toHaveCount(0);
  await expect(panel).toContainText('simulated');
  await expect(panel).toContainText('nothing is rebooked or contacted');
  await expect(panel).toContainText('1 missed as planned, 1 tight, 0 with room to spare');
  await expect(panel).toContainText('Under 12 hours is called tight');
  await expect(panel).toContainText('12-hour line is an assumption, not a carrier’s minimum connect time');
  await expect(panel).toContainText('meets at different places and is not judged');
  await expect(panel).toContainText('CW-MISSED');
  await expect(panel).toContainText('CW-TIGHT');
  await expect(panel).not.toContainText('CW-ELSEWHERE');
  await expect(panel).toContainText('(estimate)');
  await expect(panel).toContainText('(plan)');
  await expect(panel).toContainText('missed as planned');
  await expect(panel).toContainText('tight');

  await panel.getByRole('button', { name: 'CW-TIGHT' }).click();

  // Opening a shipment from the watch writes no booking, tender or message.
  // (Prediction keeping may flush on load, so event types are compared, not
  // stored length.)
  const actedTypes = () =>
    page.evaluate(() => {
      const docs = JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { kind?: string; event?: { type?: string }; events?: { type?: string }[] }>;
      return Object.values(docs)
        .flatMap((d) => (d.kind === 'batch' ? (d.events ?? []) : d.event ? [d.event] : []))
        .map((e) => e.type ?? '')
        .filter((t) => /BOOK|TENDER|MESSAGE|REBOOK/.test(t));
    });
  expect(await actedTypes()).toEqual([]);
  expect(app.errors).toEqual([]);
});
