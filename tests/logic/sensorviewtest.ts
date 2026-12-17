// Cargo sensor screens (#197): readings arranged for the charts, the limits form, and who may set a client's limits.
import { ok, done } from './_ok';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { applySla } from '../../src/kernel/sla';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { CLIENT_SENSOR_LIMITS, SAMPLE_LIMITS, legAt, readingColumns, readingsId, sampleReadings, type Reading, type SensorLimits } from '../../src/kernel/sensors';
import { EMPTY_FORM, formOf, limitsFromForm, limitsText, sensorView, thin, type SeriesPoint } from '../../src/kernel/sensorview';
import { allowsEvent, refused, RoleError, roleForEvent } from '../../src/kernel/roles';

const MIN = 60_000,
  H = 36e5;
const now = Date.UTC(2026, 11, 18, 12);

const base = (() => {
  const p = makePlan(3, 5150, now, 40);
  const plan = { ...p.plan, clientId: 'AUR' };
  const out: KernelEvent[] = [creationEvent('SV1', plan, p.createdAt)];
  let st = project(out, now).get('SV1')!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 4; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    out.push(...due);
    st = project(out, now).get('SV1')!;
  }
  return out;
})();
const ship0 = project(base, now).get('SV1')!;
const start = ship0.legs[0].milestones[0].act!;
ok('the fixture shipment has started', start != null && start < now);

let n = 0;
const readingsEv = (rows: Partial<Reading>[], deviceId = 'TRK-1'): KernelEvent => {
  const c = readingColumns(rows.map((r) => ({ deviceId, t: 0, ...r }) as Reading))!;
  return { id: readingsId('SV1', deviceId, c), type: 'SENSOR_READINGS', aggregateId: 'SV1', shipmentId: 'SV1', occurredAt: c.t[0], recordedAt: start + ++n, source: 'sensor', actor: `sensor:${deviceId}`, deviceId, provider: 'test', readings: c } as KernelEvent;
};
const limitsEv = (scope: 'shipment' | 'client', key: string, limits: SensorLimits | null): KernelEvent =>
  ({ id: `lim-${scope}-${key}-${++n}`, type: 'SENSOR_LIMITS_SET', aggregateId: key, shipmentId: scope === 'shipment' ? key : '_sensor', occurredAt: start, recordedAt: start + n, source: 'manual', actor: 'ana', scope, key, limits }) as KernelEvent;
const shipWith = (extra: KernelEvent[]): ShipmentState => project([...base, ...extra], now).get('SV1')!;
const series = (from: number, count: number, f: (i: number) => Partial<Reading>) => Array.from({ length: count }, (_, i) => ({ t: from + i * 5 * MIN, ...f(i) }));

// ---------- the view ----------
applySla([]);
ok('no readings, no view', sensorView(ship0, now) === null);
const t0 = start + 2 * H;
const warm = readingsEv(series(t0, 24, (i) => ({ tempC: i >= 6 && i < 12 ? 10.5 : 5, humidityPct: 50, door: i === 20 ? 1 : 0 })));
const v0 = sensorView(shipWith([warm]), now)!;
ok('the view counts the readings and names the device', v0.readings === 24 && v0.devices.join() === 'TRK-1');
ok('a measure with values gets a chart, one without none', v0.measures.map((m) => m.spec.key).join() === 'temp,humidity', v0.measures.map((m) => m.spec.key).join());
ok('with no limits there is no band and nothing is marked', v0.measures.every((m) => m.lo == null && m.hi == null && !m.excursions.length) && v0.limits === null && v0.limitsFrom === null);
ok('door-open readings are listed even without a door alarm', v0.doorOpen.length === 1 && v0.openings.length === 0);
ok('the time span runs from the first reading to the last', v0.from === t0 && v0.to === t0 + 23 * 5 * MIN);
ok('the last reading is the newest', v0.last?.t === v0.to);

applySla([limitsEv('client', 'AUR', { tempMinC: 2, tempMaxC: 8, doorAlarm: true })]);
const v1 = sensorView(shipWith([warm]), now)!;
const temp = v1.measures.find((m) => m.spec.key === 'temp')!;
ok('the client limits give the band, and say where they came from', temp.lo === 2 && temp.hi === 8 && v1.limitsFrom === 'client');
ok('the band is inside the drawn range', temp.min <= 2 && temp.max >= 10.5);
ok('the warm spell is marked on the temperature chart', temp.excursions.length === 1 && temp.excursions[0].peak === 10.5);
ok('humidity has no band without a humidity limit', v1.measures.find((m) => m.spec.key === 'humidity')!.hi == null);

const own = limitsEv('shipment', 'SV1', { tempMinC: 2, tempMaxC: 12 });
const v2 = sensorView(shipWith([warm, own]), now)!;
ok("the shipment's own limits win and are named", v2.limitsFrom === 'shipment' && v2.measures[0].hi === 12 && v2.measures[0].excursions.length === 0);
const cleared = limitsEv('shipment', 'SV1', null);
ok('clearing them falls back to the client', sensorView(shipWith([warm, own, cleared]), now)!.limitsFrom === 'client');

// one leg's readings only, for a claim
const s3 = shipWith([warm]);
const leg = legAt(s3, t0);
ok("a leg's view keeps that leg's readings", sensorView(s3, now, leg)!.readings === 24);
ok('another leg with no readings has no view', sensorView(s3, now, leg + 99) === null);

// as known at a past time (the replay slider)
ok('readings after the replay time are left out', sensorView(s3, t0 + 30 * MIN)!.readings === 7);

// ---------- thinning for the chart ----------
const many: SeriesPoint[] = Array.from({ length: 5000 }, (_, i) => ({ t: i, v: i === 2345 ? 99 : 5, deviceId: 'D' }));
const th = thin(many, 200);
ok('a long series is thinned to about the limit', th.length <= 210, String(th.length));
ok('the first and last readings survive', th[0] === many[0] && th[th.length - 1] === many[many.length - 1]);
ok('a single spike survives thinning', th.some((p) => p.v === 99));
ok('the thinned series stays in time order', th.every((p, i) => i === 0 || p.t > th[i - 1].t));
ok('a short series is left alone', thin(many.slice(0, 50)).length === 50);

// ---------- the form ----------
ok('an empty form saves nothing and says why', limitsFromForm(EMPTY_FORM).limits === null && limitsFromForm(EMPTY_FORM).errors.length === 1);
const good = limitsFromForm({ ...EMPTY_FORM, tempMinC: '2', tempMaxC: '8', graceMin: '20', doorAlarm: true });
ok('a filled form gives the limits', good.errors.length === 0 && good.limits?.tempMinC === 2 && good.limits?.tempMaxC === 8 && good.limits?.graceMin === 20 && good.limits?.doorAlarm === true);
ok('a band upside down is refused with a reason', limitsFromForm({ ...EMPTY_FORM, tempMinC: '9', tempMaxC: '8' }).errors.some((e) => /below/.test(e)));
ok('a word is not a number', limitsFromForm({ ...EMPTY_FORM, shockMaxG: 'six' }).errors.some((e) => /number/.test(e)));
ok('humidity over 100 % is refused', limitsFromForm({ ...EMPTY_FORM, humidityMaxPct: '120' }).errors.some((e) => /between 0 and 100/.test(e)));
ok('minutes allowed alone are not a limit', limitsFromForm({ ...EMPTY_FORM, graceMin: '10' }).limits === null);
ok('the door alarm alone is a limit', limitsFromForm({ ...EMPTY_FORM, doorAlarm: true }).limits?.doorAlarm === true);
const round = limitsFromForm(formOf(SAMPLE_LIMITS.limits)).limits;
ok('the form reads back what it was filled from', JSON.stringify(round) === JSON.stringify(SAMPLE_LIMITS.limits), JSON.stringify(round));
ok('an empty form from nothing', JSON.stringify(formOf(null)) === JSON.stringify(EMPTY_FORM));
ok('the limits read in words', limitsText({ tempMinC: 2, tempMaxC: 8, shockMaxG: 6, doorAlarm: true }) === '2 to 8 °C, shock at most 6 g, door closed in transit, 15 min allowed outside');
ok('one-sided limits read in words', limitsText({ tempMaxC: 25 }).startsWith('at most 25 °C') && limitsText({ humidityMaxPct: 70 }).startsWith('humidity at most 70 %'));

// ---------- who may set what ----------
const clientEv = { type: 'SENSOR_LIMITS_SET', scope: 'client', actor: 'ana' };
const shipEv = { type: 'SENSOR_LIMITS_SET', scope: 'shipment', actor: 'ana' };
ok("a client's limits need an admin", roleForEvent(clientEv) === 'admin' && !allowsEvent('contributor', clientEv) && allowsEvent('admin', clientEv));
ok("one shipment's limits need a contributor", roleForEvent(shipEv) === 'contributor' && allowsEvent('contributor', shipEv) && !allowsEvent('viewer', shipEv));
ok('the kernel refuses a contributor writing client limits', refused('contributor', { kind: 'event', event: clientEv })?.type === 'SENSOR_LIMITS_SET');
ok('the kernel lets a contributor write shipment limits', refused('contributor', { kind: 'event', event: shipEv }) === null);
ok('a system write is not checked', refused('viewer', { kind: 'event', event: { ...clientEv, actor: 'system' } }) === null);
ok('the refusal names admin access', new RoleError('SENSOR_LIMITS_SET', 'contributor', roleForEvent(clientEv)).message.includes('admin access'));
ok('other events keep their level', roleForEvent({ type: 'SLA_SET' }) === 'admin' && roleForEvent({ type: 'EXC_ACK' }) === 'contributor');

// ---------- the sandbox sample ----------
const sample = sampleReadings(ship0, now, 1);
const withSample = shipWith(sample.map((b) => ({ id: readingsId('SV1', b.deviceId, b.readings), type: 'SENSOR_READINGS', aggregateId: 'SV1', shipmentId: 'SV1', occurredAt: b.readings.t[0], recordedAt: b.recordedAt, source: 'sensor', actor: `sensor:${b.deviceId}`, deviceId: b.deviceId, provider: 'sample', readings: b.readings }) as KernelEvent));
const vs = sensorView(withSample, now)!;
ok('sample readings come from a device marked as simulated', vs.devices.every((d) => d.startsWith('SIM-')));
ok('sample readings chart temperature, humidity and shock', ['temp', 'humidity', 'shock'].every((k) => vs.measures.some((m) => m.spec.key === k)));
ok('the sample client limits hold for the sample', CLIENT_SENSOR_LIMITS.AUR != null);
const doc = JSON.stringify(sample.slice(0, 10));
ok('ten days of sample readings fit well inside one stored document', doc.length < 200_000, String(doc.length));

done();
