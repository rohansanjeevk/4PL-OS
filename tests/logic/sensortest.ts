// Cargo sensors (#186): readings as events, limits per shipment or client, excursions that raise exceptions,
// readings as claim evidence, the upload format and the ingest step behind the "sensors" Edge Function.
import { ok, done } from './_ok';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { applySla } from '../../src/kernel/sla';
import { deriveExceptions } from '../../src/kernel/rules';
import { evidenceFor } from '../../src/kernel/claims';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { CLIENT_SENSOR_LIMITS, MAX_READINGS, SAMPLE_LIMITS, cleanLimits, excursions, limitsOf, readingColumns, readingsId, readingsOf, sampleReadings, sensorHits, type Reading, type SensorLimits } from '../../src/kernel/sensors';
import { WINDOW_MS, ingest, parseUpload, thin, type SensorStore } from '../../server/sensors/sensors';
import type { StagingItem } from '../../src/kernel/intake';

const MIN = 60_000,
  H = 36e5,
  D = 864e5;
const now = Date.UTC(2026, 11, 18, 12);

// one delivered shipment for the cold-chain client, with real reported steps
const base = (() => {
  const p = makePlan(3, 5150, now, 40);
  const plan = { ...p.plan, clientId: 'AUR' };
  const out: KernelEvent[] = [creationEvent('SENS1', plan, p.createdAt)];
  let st = project(out, now).get('SENS1')!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 4; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    out.push(...due);
    st = project(out, now).get('SENS1')!;
  }
  return out;
})();
const ship0 = project(base, now).get('SENS1')!;
const start = ship0.legs[0].milestones[0].act!;
ok('the fixture shipment has started', start != null && start < now);

let n = 0;
const readingsEv = (rows: Partial<Reading>[], deviceId = 'TRK-1'): KernelEvent => {
  const c = readingColumns(rows.map((r) => ({ deviceId, t: 0, ...r }) as Reading))!;
  return { id: readingsId('SENS1', deviceId, c), type: 'SENSOR_READINGS', aggregateId: 'SENS1', shipmentId: 'SENS1', occurredAt: c.t[c.t.length - 1], recordedAt: start + ++n, source: 'sensor', actor: `sensor:${deviceId}`, deviceId, provider: 'test', readings: c } as KernelEvent;
};
const limitsEv = (scope: 'shipment' | 'client', key: string, limits: SensorLimits | null, at = start): KernelEvent =>
  ({ id: `lim-${scope}-${key}-${at}-${++n}`, type: 'SENSOR_LIMITS_SET', aggregateId: scope === 'shipment' ? key : '_sensor', shipmentId: scope === 'shipment' ? key : '_sensor', occurredAt: at, recordedAt: at, source: 'manual', actor: 'ana', scope, key, limits }) as KernelEvent;
const shipWith = (extra: KernelEvent[]): ShipmentState => project([...base, ...extra], now).get('SENS1')!;
// a reading every 5 minutes from `from` for `count` readings at temperature f(i)
const series = (from: number, count: number, f: (i: number) => Partial<Reading>) => Array.from({ length: count }, (_, i) => ({ t: from + i * 5 * MIN, ...f(i) }));

// ---------- limits ----------
ok('limits outside sane ranges are dropped', cleanLimits({ tempMinC: 2, tempMaxC: 8, humidityMaxPct: 150 })?.humidityMaxPct === undefined);
ok('a band upside down is refused', cleanLimits({ tempMinC: 8, tempMaxC: 2 }) === null);
ok('grace alone is not a limit', cleanLimits({ graceMin: 10 }) === null);
const t0 = start + 2 * H;
const warm = readingsEv(series(t0, 24, (i) => ({ tempC: i >= 6 && i < 12 ? 10.5 : 5 })));
ok('no limits, no excursions, however warm', excursions(shipWith([warm]), now).length === 0);
ok('the readings are on the shipment all the same', readingsOf(shipWith([warm])).length === 24);

applySla([limitsEv('client', 'AUR', { tempMinC: 2, tempMaxC: 8 })]);
ok('client limits are held from the team’s events', CLIENT_SENSOR_LIMITS.AUR?.tempMaxC === 8);
const s1 = shipWith([warm]);
ok('a shipment takes its client’s limits', limitsOf(s1)?.from === 'client');
const x1 = excursions(s1, now);
ok('a warm spell longer than the grace is one excursion', x1.length === 1 && x1[0].metric === 'temp' && x1[0].peak === 10.5 && x1[0].readings === 6, JSON.stringify(x1));
ok('it runs from the first warm reading to the first one back in range', x1[0].from === t0 + 30 * MIN && x1[0].to === t0 + 60 * MIN && !x1[0].ongoing);
const short = readingsEv(series(t0, 24, (i) => ({ tempC: i >= 6 && i < 8 ? 10.5 : 5 })));
ok('a spell shorter than the grace is not', excursions(shipWith([short]), now).length === 0);
const own = shipWith([warm, limitsEv('shipment', 'SENS1', { tempMinC: 2, tempMaxC: 12 })]);
ok('the shipment’s own limits win over the client’s', limitsOf(own)?.from === 'shipment' && excursions(own, now).length === 0);
const cleared = shipWith([warm, limitsEv('shipment', 'SENS1', { tempMinC: 2, tempMaxC: 12 }), limitsEv('shipment', 'SENS1', null, start + 1)]);
ok('clearing the shipment’s limits falls back to the client’s', limitsOf(cleared)?.from === 'client' && excursions(cleared, now).length === 1);
const still = readingsEv(series(t0, 12, (i) => ({ tempC: i >= 6 ? 11 : 5 })));
ok('a spell still going is marked so', excursions(shipWith([still]), now)[0]?.ongoing === true);
ok('a resent upload counts once', readingsOf(shipWith([warm, { ...warm }])).length === 24 && excursions(shipWith([warm, { ...warm, id: 'other-id' }]), now).length === 1);
ok('readings later than now are not judged yet', excursions(shipWith([warm]), t0 + 40 * MIN).length === 0 && excursions(shipWith([warm]), t0 + 50 * MIN).length === 1);

// two loggers on one shipment: one warm, one in range, interleaved
const logA = readingsEv(series(t0, 24, (i) => ({ tempC: i >= 4 && i < 16 ? 9.5 : 5 })), 'LOG-A');
const logB = readingsEv(series(t0 + 2 * MIN, 24, () => ({ tempC: 5 })), 'LOG-B');
const two = excursions(shipWith([logA, logB]), now);
ok('a second logger reading in range does not hide the first one’s warm spell', two.length === 1 && two[0].deviceId === 'LOG-A', JSON.stringify(two));
// outside the journey
const before = readingsEv(series(start - 6 * H, 24, () => ({ tempC: 12 })), 'OLD');
ok('readings from before the first reported step are not judged', excursions(shipWith([before]), now).length === 0);
const deliveredAt = ship0.actualDelivery;
ok('the fixture shipment is delivered', deliveredAt != null);
const after = readingsEv(series(deliveredAt! + H, 24, () => ({ tempC: 12 })), 'DOCK');
ok('readings after delivery are not judged', excursions(shipWith([after]), now).length === 0);
ok('nor are they evidence', !evidenceFor(shipWith([after]), ship0.legs[ship0.legs.length - 1].seq, 'damage').some((e) => /DOCK/.test(e.what)));

// ---------- exceptions ----------
applySla([limitsEv('client', 'AUR', { tempMinC: 2, tempMaxC: 8, shockMaxG: 5, humidityMaxPct: 70, doorAlarm: true })]);
const knock = readingsEv([{ t: t0 + 3 * H, shockG: 9.2 }], 'TRK-1');
const ships = project([...base, warm, knock], now);
const exc = deriveExceptions(ships, [...base, warm, knock], now);
const temp = exc.find((e) => e.rule === 'SENSOR_TEMP');
const shock = exc.find((e) => e.rule === 'SENSOR_SHOCK');
ok('a temperature excursion raises an exception', !!temp && /Temperature outside 2–8 °C/.test(temp.title) && /reached 10.5 °C/.test(temp.detail), temp?.title);
ok('a shock raises a separate exception on the same leg', !!shock && shock.id !== temp?.id && /9.2 g/.test(shock.detail));
ok('the exception opens when the grace ran out', temp!.openedAt === t0 + 30 * MIN + 15 * MIN);
ok('a short warm spell is high, a long one critical', temp!.severity === 'high' && sensorHits(shipWith([readingsEv(series(t0, 40, (i) => ({ tempC: i >= 2 && i < 30 ? 9 : 5 })))]), 'temp', now)[0]?.severity === 'critical');
ok('a big deviation is critical however short', sensorHits(shipWith([readingsEv(series(t0, 10, (i) => ({ tempC: i >= 2 && i < 6 ? 15 : 5 })))]), 'temp', now)[0]?.severity === 'critical');

// opened in transit: only while a leg is under way
const leg = ship0.legs[0];
const legEnd = leg.milestones[leg.milestones.length - 1].act!;
const midLeg = leg.milestones[0].act! + (legEnd - leg.milestones[0].act!) / 2;
const opened = readingsEv([{ t: midLeg, door: 1 }, { t: midLeg + 10 * MIN, door: 0 }]);
const atDoor = readingsEv([{ t: leg.milestones[0].act! - 30 * MIN, door: 1 }, { t: leg.milestones[0].act! - 20 * MIN, door: 0 }], 'TRK-2');
ok('a door opened mid-leg is an excursion', excursions(shipWith([opened]), now).some((x) => x.metric === 'door'));
ok('a door opened before the leg set off is not', !excursions(shipWith([atDoor]), now).some((x) => x.metric === 'door'));

// ---------- claims ----------
const ev = evidenceFor(ships.get('SENS1')!, ships.get('SENS1')!.legs.find((l) => l.seq === temp!.legSeq)!.seq, 'damage');
ok('a damage claim carries the readings and the excursion', ev.some((e) => /sensor readings on this leg from TRK-1/.test(e.what)) && ev.some((e) => /^Sensor: Temperature reached 10.5 °C/.test(e.what)), JSON.stringify(ev.map((e) => e.what)));
ok('a delay claim does not', !evidenceFor(ships.get('SENS1')!, temp!.legSeq, 'delay').some((e) => /ensor/.test(e.what)));

// ---------- thinning and size ----------
const dense: Reading[] = Array.from({ length: 60 }, (_, i) => ({ t: Math.floor(start / WINDOW_MS) * WINDOW_MS + i * MIN, deviceId: 'D', tempC: i === 13 ? 1.5 : i === 27 ? 9.9 : 5, shockG: i === 41 ? 8.8 : 0.2, door: i === 52 ? 1 : 0, humidityPct: 40 }));
const thinned = thin(dense);
ok('one-minute readings are thinned to at most two per 10 minutes', thinned.length <= 12 && thinned.length >= 6, String(thinned.length));
ok('the coolest and warmest readings are kept as read', thinned.some((r) => r.tempC === 1.5 && r.t === dense[13].t) && thinned.some((r) => r.tempC === 9.9 && r.t === dense[27].t));
ok('the window’s highest shock and a door-open are carried', thinned.some((r) => r.shockG === 8.8) && thinned.some((r) => r.door === 1));
const sparse = series(start, 10, () => ({ tempC: 5 })).map((r) => ({ ...r, t: start + (r.t - start) * 3, deviceId: 'D' }) as Reading);
ok('readings 15 minutes apart pass unchanged', thin(sparse).length === 10);
// the worst a device can leave after thinning: 40 days of one-minute readings, every column, as uploads of MAX_READINGS.
// A doc of this size (about 810 KB as text) was inserted into the local database's docs table; 4 MB was refused.
const rows: Reading[] = thin(Array.from({ length: 40 * 1440 }, (_, i) => ({ t: start + i * MIN, deviceId: 'TRK-LONG', tempC: 4 + (i % 7) * 0.3, humidityPct: 45, shockG: 0.4, door: 0 as const, lat: 19.07123, lon: 72.88456 })));
const chunks: KernelEvent[] = [];
for (let i = 0; i < rows.length; i += MAX_READINGS) chunks.push(readingsEv(rows.slice(i, i + MAX_READINGS), 'TRK-LONG'));
const archiveBytes = JSON.stringify({ kind: 'batch', events: [...base, ...chunks] }).length;
ok('40 days at the densest rate kept stay within what the store accepted', archiveBytes < 830_000, `${Math.round(archiveBytes / 1024)} KB`);
ok('one upload stays under the 256 KB document limit', Math.max(...chunks.map((c) => JSON.stringify(c).length)) < 256_000);

// ---------- sample readings ----------
const sample = sampleReadings(ship0, now, 7);
ok('sample readings run from the first step to delivery, uploaded a day at a time', sample.length > 0 && sample.every((b) => b.readings.t.length <= 96) && sample[0].readings.t[0] === start);
ok('sample limits are for the cold-chain client', SAMPLE_LIMITS.clientId === 'AUR' && cleanLimits(SAMPLE_LIMITS.limits) != null);
ok('a shipment that has not started gets no sample readings', sampleReadings({ ...ship0, legs: ship0.legs.map((l) => ({ ...l, milestones: l.milestones.map((m) => ({ ...m, act: undefined })) })) }, now).length === 0);

// ---------- the upload ----------
const up = parseUpload({ deviceId: 'TRK-9', provider: 'acme', readings: [{ at: '2026-12-18T10:00:00Z', tempC: 5.2, door: 'open', humidityPct: 140 }] }, now);
ok('an upload is read in the generic format', typeof up !== 'string' && up.readings[0].t === Date.UTC(2026, 11, 18, 10) && up.readings[0].tempC === 5.2 && up.readings[0].door === 1 && up.provider === 'acme');
ok('a value out of range is left out, not clipped', typeof up !== 'string' && up.readings[0].humidityPct === undefined);
ok('a time without a zone is refused', typeof parseUpload({ deviceId: 'TRK-9', readings: [{ at: 'yesterday' }] }, now) === 'string');
ok('a reading days ahead is refused', typeof parseUpload({ deviceId: 'TRK-9', readings: [{ at: now + 3 * D }] }, now) === 'string');
ok('a device id with odd characters is refused', typeof parseUpload({ deviceId: 'a/b', readings: [{ at: now }] }, now) === 'string');

const KEY = `sk_${'k'.repeat(43)}`;
const written: { team: string; events: KernelEvent[] }[] = [];
const staged: StagingItem[] = [];
const fake = (linked: string | null): SensorStore => ({
  keyTeam: async (h) => (h.length === 64 ? 'team-1' : null),
  device: async () => linked,
  insertEvents: async (team, events) => void written.push({ team, events }),
  insertStaging: async (_t, item) => void staged.push(item),
});
await (async () => {
  const body = { deviceId: 'TRK-9', readings: series(start, 5, () => ({ tempC: 5 })).map((r) => ({ at: new Date(r.t).toISOString(), tempC: r.tempC })) };
  ok('no key, 401', !(await ingest(fake('SENS1'), undefined, body, now)).ok);
  ok('a malformed key, 401 without a lookup', ((await ingest(fake('SENS1'), 'sk_short', body, now)) as { status: number }).status === 401);
  const unknown: SensorStore = { ...fake('SENS1'), keyTeam: async () => null };
  ok('an unknown or revoked key, 401', ((await ingest(unknown, KEY, body, now)) as { status: number }).status === 401);
  const r = await ingest(fake('SENS1'), KEY, body, now);
  ok('a linked device’s readings become one live event on its shipment', r.ok && r.linked && written[0].events.length === 1 && written[0].events[0].ws === 'live' && written[0].events[0].shipmentId === 'SENS1' && written[0].events[0].source === 'sensor');
  const again = await ingest(fake('SENS1'), KEY, body, now + 1000);
  ok('the same upload again has the same id', again.ok && written[1].events[0].id === written[0].events[0].id);
  const big = { deviceId: 'TRK-9', readings: Array.from({ length: MAX_READINGS + 10 }, (_, i) => ({ at: start + i * 6 * MIN, tempC: 5 })) };
  const rb = await ingest(fake('SENS1'), KEY, big, now);
  ok('a large upload is split into events of at most MAX_READINGS', rb.ok && rb.linked && rb.events === 2);
  const rs = await ingest(fake(null), KEY, body, now);
  ok('an unlinked device’s readings go to the intake queue, not a shipment', rs.ok && !rs.linked && staged.length === 1 && staged[0].source === 'sensor' && written.length === 3);
  const rs2 = await ingest(fake(null), KEY, body, now + 10 * MIN);
  ok('one queue item per device per day, however often it posts', rs2.ok && !rs2.linked && rs.ok && !rs.linked && rs2.staged === rs.staged);
  done();
})();
