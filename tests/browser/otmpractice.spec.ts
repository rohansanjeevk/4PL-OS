import { test, expect } from '@playwright/test';
import { build } from 'esbuild';

test('OTM practice transmissions match simulated shipments and refuse incomplete records', async ({ page }) => {
  const bundle = await build({ entryPoints: ['src/kernel/otmpractice.ts'], bundle: true, format: 'iife', globalName: 'otmPractice', write: false });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const out = await page.evaluate(() => {
    const otm = (window as unknown as { otmPractice: typeof import('../../src/kernel/otmpractice') }).otmPractice;
    const sample = otm.otmPracticeSample('sandbox').text;
    const ship = { id: 'S1', plan: { ref: 'SAMPLE-REF', refs: {}, sim: { seed: 1, profile: 'practice' } }, events: [], legs: [{ seq: 1, details: {}, milestones: [{ code: 'DELIVERED', locationId: 'INNSA', act: null }] }] } as unknown as import('../../src/kernel/types').ShipmentState;
    const ships = new Map([[ship.id, ship]]), now = Date.UTC(2026, 11, 16, 7);
    const read = (xml = sample) => otm.readOtmPractice('sandbox', xml, ships, now);
    const duplicate = { ...ship, id: 'S2' }, ambiguous = new Map([[ship.id, ship], [duplicate.id, duplicate]]);
    let live = false; try { otm.readOtmPractice('live', sample, ships, now); } catch { live = true; }
    return { good: read(), again: read(), missingRef: read(sample.replaceAll('SAMPLE-REF', '')), missingZone: read(sample.replace('<TZOffset>+00:00</TZOffset>', '')), invalidDate: read(sample.replace('20261216060000', '20260230060000')), unknown: read(sample.replace('<Xid>D1</Xid>', '<Xid>NOPE</Xid>')), missingStop: read(sample.replace('<LocationName>INNSA</LocationName>', '')), ambiguous: otm.readOtmPractice('sandbox', sample, ambiguous, now), malformed: read('<Transmission>'), dtd: read('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><Transmission/>'), live };
  });
  expect(out.good.shipments).toEqual([{ reference: 'SAMPLE-REF', shipmentId: 'S1', simulated: true }]);
  expect(out.good.events).toHaveLength(1); expect(out.good.events[0]).toMatchObject({ type: 'MILESTONE', source: 'sim', shipmentId: 'S1', code: 'DELIVERED' });
  expect(out.again.events[0].id).toBe(out.good.events[0].id);
  for (const result of [out.missingRef, out.missingZone, out.invalidDate, out.unknown, out.missingStop, out.ambiguous]) { expect(result.refused.length).toBeGreaterThan(0); expect(result.events).toHaveLength(0); }
  expect(out.dtd.error).toBeTruthy(); expect(out.malformed.error).toBeTruthy(); expect(out.live).toBe(true);
});
