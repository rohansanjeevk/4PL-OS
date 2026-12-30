// Prediction quality: carrier estimates are scored against actual steps (a day ahead or more), the OS's
// predicted delivery is replayed from the log as it stood before the planned delivery (#1447), and a
// lean is called only when the middle half agrees.
import { ok, done } from './_ok';
import { carrierErrors, group, osErrors, stats, carrierLabel, MIN_N } from '../../src/kernel/quality';
import { project } from '../../src/kernel/projector';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const H = 3600_000,
  D = 24 * H;
const t0 = Date.UTC(2026, 10, 1);
ok('stats', (() => {
  const s = stats([-10, -20, -30, 5, -40]);
  return s.n === 5 && s.biasH === -20 && s.maeH === 20 && s.within === 0.4;
})());
// stats sorts once now (#1472): the same picks as sorting afresh for each figure, on empty,
// single, even, odd and repeated errors
ok('stats picks match the sort-each-time figures', (() => {
  const med = (xs: number[]) => {
    const a = [...xs].sort((x, y) => x - y);
    return a.length ? (a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : NaN;
  };
  const quant = (xs: number[], p: number) => {
    const a = [...xs].sort((x, y) => x - y);
    return a.length ? a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))] : NaN;
  };
  let seed = 1472;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296 - 0.5) * 200;
  for (let n = 0; n < 60; n++) {
    const xs = Array.from({ length: n }, () => Math.round(rnd() / 7) * 7); // repeats on purpose
    const s = stats(xs);
    const want = { n, biasH: med(xs), q1: quant(xs, 0.25), q3: quant(xs, 0.75), maeH: med(xs.map(Math.abs)), within: n ? xs.filter((e) => Math.abs(e) <= 12).length / n : NaN };
    if (JSON.stringify(s) !== JSON.stringify(want)) return false;
  }
  return true;
})());
// build shipments by hand: one leg, one milestone ARR, carrier estimates
const mk = (i: number, party: string, estErrH: number, leadH: number): ShipmentState => {
  const act = t0 + i * D + 10 * D;
  const est: KernelEvent = { id: `e${i}`, aggregateId: `s${i}`, shipmentId: `s${i}`, type: 'MILESTONE', classifier: 'EST', code: 'ARRIVED', legSeq: 1, at: act + estErrH * H, locationId: 'INNSA', occurredAt: act - leadH * H, recordedAt: act - leadH * H, source: 'sim', actor: 'sim' } as KernelEvent;
  return { id: `s${i}`, plan: { ref: `s${i}`, clientId: 'KES', origin: 'CNSHA', destination: 'INNSA', incoterm: 'FOB', refs: {}, legs: [], weightKg: 1, pieces: 1 }, createdAt: t0, legs: [{ seq: 1, mode: 'ocean', partyId: party, from: 'CNSHA', to: 'INNSA', details: {}, status: 'done', milestones: [{ code: 'ARRIVED', plannedAt: act, locationId: 'INNSA', act }] }], status: 'Delivered', currentLeg: 1, plannedEta: act, predictedEta: act, driftH: 0, lastEventAt: act, modes: ['ocean'], events: [est], disruptions: [], podUploaded: false } as unknown as ShipmentState;
};
const ships = [...Array.from({ length: 10 }, (_, i) => mk(i, 'MAEU', -30 - i, 72)), ...Array.from({ length: 10 }, (_, i) => mk(20 + i, 'HLCU', i % 2 ? 6 : -6, 72)), mk(40, 'CMDU', -5, 12)];
const errs = carrierErrors(ships);
ok('estimates under a day ahead are not scored', !errs.some((e) => e.who === 'CMDU') && errs.length === 20);
ok('error is estimate minus actual', errs.find((e) => e.sid === 's0')!.errH === -30);
const rows = group(errs, (e) => e.who, carrierLabel);
const m = rows.find((r) => r.key === 'MAEU')!;
const hl = rows.find((r) => r.key === 'HLCU')!;
ok('a carrier whose steps always happen later than it said is called optimistic', m.verdict === 'optimistic' && m.st.biasH < -30);
ok('a carrier that errs both ways is about right', hl.verdict === 'about right' && hl.st.within === 1);
ok('too few estimates: nothing claimed', group(errs.slice(0, MIN_N - 1), (e) => e.who, carrierLabel)[0].verdict === 'too few');
ok('carrier names are shown', m.label === 'Maersk');

// the OS, replayed from a real projection
const created = { id: 'c', aggregateId: 'z', shipmentId: 'z', type: 'SHIPMENT_CREATED', occurredAt: t0, recordedAt: t0, source: 'sim', actor: 'sim', plan: { ref: 'Z', clientId: 'KES', origin: 'CNSHA', destination: 'INNSA', incoterm: 'FOB', refs: {}, weightKg: 1, pieces: 1, legs: [{ seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', details: {}, milestones: [{ code: 'DEPARTED', plannedAt: t0 + D, locationId: 'CNSHA' }, { code: 'DELIVERED', plannedAt: t0 + 10 * D, locationId: 'INNSA' }] }] } } as unknown as KernelEvent;
const dep = { id: 'd', aggregateId: 'z', shipmentId: 'z', type: 'MILESTONE', classifier: 'ACT', code: 'DEPARTED', legSeq: 1, at: t0 + D, locationId: 'CNSHA', occurredAt: t0 + D, recordedAt: t0 + D, source: 'sim', actor: 'sim' } as KernelEvent;
const del = { id: 'v', aggregateId: 'z', shipmentId: 'z', type: 'MILESTONE', classifier: 'ACT', code: 'DELIVERED', legSeq: 1, at: t0 + 12 * D, locationId: 'INNSA', occurredAt: t0 + 12 * D, recordedAt: t0 + 12 * D, source: 'sim', actor: 'sim' } as KernelEvent;
const now = t0 + 20 * D;
const s = project([created, dep, del], now).get('z')!;
ok('the projection delivered it two days late', s.actualDelivery === t0 + 12 * D);
const osAsOf: number[] = [];
const os = osErrors([s], (evs, asOf) => (osAsOf.push(asOf), [...project(evs, now, asOf).values()][0]));
ok('the OS prediction is replayed at 3 days and 1 day before the planned delivery, not the actual', os.length === 2 && os.every((e) => e.who === 'OS') && os.map((e) => e.leadH).join() === '72,24' && osAsOf.join() === [t0 + 7 * D, t0 + 9 * D].join(), osAsOf.map((t) => (t - t0) / D).join());
ok('with no warning in the log the OS was optimistic too, and that is shown the same way', os.every((e) => e.errH < 0), os.map((e) => e.errH).join());

// the anchor, planted (#1447): planned and actual far apart, so anchoring on the actual
// would replay at different moments and score a different error. The stub replay says
// "planned" whenever it is asked, and reports delivered once the moment reaches the actual.
const stub = (id: string, plannedEta: number, actualDelivery: number | null, createdAt = t0): ShipmentState =>
  ({ id, createdAt, plannedEta, actualDelivery, modes: ['ocean'], legs: [{ seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', milestones: [] }], events: [] }) as unknown as ShipmentState;
const asked: number[] = [];
const replayStub = (plannedEta: number, actualDelivery: number) => (_evs: KernelEvent[], asOf: number) => (asked.push(asOf), { predictedEta: plannedEta, actualDelivery: asOf >= actualDelivery ? actualDelivery : null }) as unknown as ShipmentState;
asked.length = 0;
const late = osErrors([stub('late', t0 + 10 * D, t0 + 20 * D)], replayStub(t0 + 10 * D, t0 + 20 * D));
ok('a late delivery is replayed before its planned date and scored against its actual', asked.join() === [t0 + 7 * D, t0 + 9 * D].join() && late.length === 2 && late.every((e) => e.errH === -240), `${asked.map((t) => (t - t0) / D).join()} ${late.map((e) => e.errH).join()}`);
asked.length = 0;
const early = osErrors([stub('early', t0 + 10 * D, t0 + 8 * D)], replayStub(t0 + 10 * D, t0 + 8 * D));
ok('an early delivery already delivered by the 1-day moment is not scored at that lead', early.length === 1 && early[0].leadH === 72 && early[0].errH === 48, early.map((e) => `${e.leadH}:${e.errH}`).join());
asked.length = 0;
const noPlan = osErrors([stub('nan', NaN, t0 + 10 * D), stub('inf', Infinity, t0 + 10 * D), stub('undelivered', t0 + 10 * D, null)], replayStub(t0 + 10 * D, t0 + 10 * D));
ok('no finite planned date, or no delivery yet: nothing replayed', noPlan.length === 0 && asked.length === 0);
asked.length = 0;
const justCreated = osErrors([stub('new', t0 + 10 * D, t0 + 12 * D, t0 + 7 * D)], replayStub(t0 + 10 * D, t0 + 12 * D));
ok('a moment at or before creation is not replayed', justCreated.length === 1 && justCreated[0].leadH === 24 && asked.join() === String(t0 + 9 * D), asked.map((t) => (t - t0) / D).join());
done();
