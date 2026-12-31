// Cargo sensors (issue #186): temperature, humidity, shock, light and door readings from trackers travelling
// with the goods, the limits they are judged against, and the excursions that raise exceptions and back claims.
//
// Readings are facts, so they live in the event log (rule 1): one SENSOR_READINGS event per upload from one
// device, its readings stored as columns (t[], tempC[], …) so a long reefer voyage stays small. The id comes
// from the device and the readings, so a re-sent upload is harmless. Limits a person sets are an event too,
// per shipment (on the shipment) or per client (shipmentId `_sensor`, held like a client's SLA). An excursion
// is derived, never stored: the rules in rules.ts read the shipment's readings and limits each time, so the
// app, the scheduled worker and the alert links all see the same exceptions.
//
// With no limits set, nothing is an excursion: a limit is never guessed (rule 7). Readings never enter the
// client-safe copy of the log (client_safe() is an allowlist and does not name them).
import type { ShipmentState } from './types';
import { evtId, rng } from './ids';
import type { FamilyId } from './eventfamily';

const MIN = 60_000,
  H = 36e5;

export type SensorMetric = 'temp' | 'humidity' | 'shock' | 'door';
export const SENSOR_RULE: Record<SensorMetric, string> = { temp: 'SENSOR_TEMP', humidity: 'SENSOR_HUMIDITY', shock: 'SENSOR_SHOCK', door: 'SENSOR_DOOR' };
export const SENSOR_RULE_NAME: Record<SensorMetric, string> = {
  temp: 'Temperature outside its limits',
  humidity: 'Humidity above its limit',
  shock: 'Shock above its limit',
  door: 'Opened in transit',
};

/** One upload's readings as columns: every array has the same length as t; null where the device sent nothing. */
export interface ReadingColumns {
  t: number[];
  tempC?: (number | null)[];
  humidityPct?: (number | null)[];
  shockG?: (number | null)[];
  lux?: (number | null)[];
  /** 1 open, 0 closed */
  door?: (0 | 1 | null)[];
  lat?: (number | null)[];
  lon?: (number | null)[];
}
export const COLUMNS = ['tempC', 'humidityPct', 'shockG', 'lux', 'door', 'lat', 'lon'] as const;
export type Column = (typeof COLUMNS)[number];

export interface SensorLimits {
  tempMinC?: number;
  tempMaxC?: number;
  humidityMaxPct?: number;
  shockMaxG?: number;
  /** light above this inside the unit counts as opened */
  lightMaxLux?: number;
  /** true: any door-open reading while a leg is under way is an excursion */
  doorAlarm?: boolean;
  /** minutes temperature or humidity may stay outside before it counts; 15 when not set */
  graceMin?: number;
}

export type SensorEvent =
  | { type: 'SENSOR_READINGS'; deviceId: string; provider: string; readings: ReadingColumns }
  | { type: 'SENSOR_LIMITS_SET'; scope: 'shipment' | 'client'; key: string; limits: SensorLimits | null };

/** Security-pack family of each SensorEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const SENSOR_EVENT_FAMILY: Record<SensorEvent['type'], FamilyId> = {
  SENSOR_READINGS: 'sensors',
  SENSOR_LIMITS_SET: 'sensors',
};

/** At most this many readings in one event, so one document stays far below the store's limits. */
export const MAX_READINGS = 2000;
export const DEFAULT_GRACE_MIN = 15;

// ---------- limits ----------

/** Client limits, set from SENSOR_LIMITS_SET events by applySensorLimits (called from applySla with the team's events). */
export const CLIENT_SENSOR_LIMITS: Record<string, SensorLimits> = {};

const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
/** Only the known fields, each in a sane range; null when nothing usable is left. */
export function cleanLimits(l: unknown): SensorLimits | null {
  if (!l || typeof l !== 'object') return null;
  const x = l as Record<string, unknown>;
  const out: SensorLimits = {};
  if (num(x.tempMinC, -100, 100)) out.tempMinC = x.tempMinC as number;
  if (num(x.tempMaxC, -100, 100)) out.tempMaxC = x.tempMaxC as number;
  if (out.tempMinC != null && out.tempMaxC != null && out.tempMinC >= out.tempMaxC) return null;
  if (num(x.humidityMaxPct, 0, 100)) out.humidityMaxPct = x.humidityMaxPct as number;
  if (num(x.shockMaxG, 0, 1000)) out.shockMaxG = x.shockMaxG as number;
  if (num(x.lightMaxLux, 0, 200000)) out.lightMaxLux = x.lightMaxLux as number;
  if (x.doorAlarm === true) out.doorAlarm = true;
  if (num(x.graceMin, 0, 24 * 60)) out.graceMin = x.graceMin as number;
  const judged = ['tempMinC', 'tempMaxC', 'humidityMaxPct', 'shockMaxG', 'lightMaxLux', 'doorAlarm'].some((k) => k in out);
  return judged ? out : null;
}

export function applySensorLimits(events: { type: string }[]) {
  for (const k of Object.keys(CLIENT_SENSOR_LIMITS)) delete CLIENT_SENSOR_LIMITS[k];
  for (const e0 of events) {
    if (e0.type !== 'SENSOR_LIMITS_SET') continue;
    const e = e0 as unknown as Extract<SensorEvent, { type: 'SENSOR_LIMITS_SET' }>;
    if (e.scope !== 'client' || !e.key) continue;
    const l = cleanLimits(e.limits);
    if (l) CLIENT_SENSOR_LIMITS[e.key] = l;
    else delete CLIENT_SENSOR_LIMITS[e.key];
  }
}

/** Which clients’ limits the by-client list shows (#1982, part of #564): by what is judged. */
export type ClientLimitsQueue = 'temp' | 'humidity' | 'shock' | 'door' | 'all';
/** The by-client limits in one queue, by the same fields each row states. A grace period on its own judges
 *  nothing, so it puts a client in no queue but all. */
export function filterClientLimits(entries: [string, SensorLimits][], queue: ClientLimitsQueue): [string, SensorLimits][] {
  if (queue === 'all') return entries;
  if (queue === 'temp') return entries.filter(([, l]) => l.tempMinC != null || l.tempMaxC != null);
  if (queue === 'humidity') return entries.filter(([, l]) => l.humidityMaxPct != null);
  if (queue === 'shock') return entries.filter(([, l]) => l.shockMaxG != null);
  return entries.filter(([, l]) => l.doorAlarm === true || l.lightMaxLux != null);
}

/** The limits a shipment is judged against: its own, when set, otherwise its client's; null when neither. */
// The four sensor rules each ask this for every shipment on every exceptions pass (#1472), and
// finding a shipment’s own limits meant scanning all its events each time. That scan is cached
// per shipment object, checked against its event list; the client’s limits are looked up fresh,
// because applySensorLimits can change them under the same shipment.
const ownLimits = new WeakMap<ShipmentState, { events: ShipmentState['events']; n: number; own: SensorLimits | null | undefined }>();
export function limitsOf(s: ShipmentState): { limits: SensorLimits; from: 'shipment' | 'client' } | null {
  let hit = ownLimits.get(s);
  if (!hit || hit.events !== s.events || hit.n !== s.events.length) {
    let own: SensorLimits | null | undefined;
    for (const e of s.events) {
      if (e.type !== 'SENSOR_LIMITS_SET' || e.scope !== 'shipment' || e.key !== s.id) continue;
      own = cleanLimits(e.limits); // the latest wins; a cleared one falls back to the client's
    }
    hit = { events: s.events, n: s.events.length, own };
    ownLimits.set(s, hit);
  }
  if (hit.own) return { limits: hit.own, from: 'shipment' };
  const c = CLIENT_SENSOR_LIMITS[s.plan.clientId];
  return c ? { limits: c, from: 'client' } : null;
}

// ---------- readings ----------

export interface Reading {
  t: number;
  deviceId: string;
  tempC?: number;
  humidityPct?: number;
  shockG?: number;
  lux?: number;
  door?: 0 | 1;
  lat?: number;
  lon?: number;
}

/** Every reading on a shipment up to `now`, oldest first; the same device and time once. */
export function readingsOf(s: ShipmentState, now = Infinity): Reading[] {
  const seen = new Map<string, Reading>();
  for (const e of s.events) {
    if (e.type !== 'SENSOR_READINGS') continue;
    const c = e.readings;
    if (!c || !Array.isArray(c.t)) continue;
    for (let i = 0; i < c.t.length; i++) {
      const t = c.t[i];
      if (!Number.isFinite(t) || t > now) continue;
      const r: Reading = { t, deviceId: e.deviceId };
      for (const k of COLUMNS) {
        const v = c[k]?.[i];
        if (v != null && Number.isFinite(v)) (r as unknown as Record<string, number>)[k] = v;
      }
      seen.set(`${e.deviceId}|${t}`, r);
    }
  }
  return [...seen.values()].sort((a, b) => a.t - b.t || (a.deviceId < b.deviceId ? -1 : 1));
}

/** The leg under way at a time: the last leg whose first step was reported by then; the first leg before that. */
export function legAt(s: ShipmentState, t: number): number {
  let seq = s.legs[0]?.seq ?? 1;
  for (const l of s.legs) {
    const first = l.milestones[0]?.act;
    if (first != null && first <= t) seq = l.seq;
  }
  return seq;
}

/** The window readings are judged in: from the first reported step to delivery (or now); null before it starts.
 *  A tracker relinked from an earlier trip, or left running at the client's dock, says nothing about this one. */
export function journeyOf(s: ShipmentState, now = Infinity): { from: number; to: number } | null {
  const from = s.legs[0]?.milestones[0]?.act ?? s.legs.flatMap((l) => l.milestones).find((m) => m.act != null)?.act;
  if (from == null) return null;
  return { from, to: Math.min(now, s.actualDelivery ?? Infinity) };
}

/** Readings within the journey, grouped by device, each oldest first. */
function journeyReadings(s: ShipmentState, now: number): Reading[][] {
  const j = journeyOf(s, now);
  if (!j) return [];
  const by = new Map<string, Reading[]>();
  for (const r of readingsOf(s, now)) {
    if (r.t < j.from || r.t > j.to) continue;
    let a = by.get(r.deviceId);
    if (!a) by.set(r.deviceId, (a = []));
    a.push(r);
  }
  return [...by.values()];
}

/** Whether a leg is under way at a time: after its first reported step and before its last. */
function underWay(s: ShipmentState, t: number): boolean {
  const l = s.legs.find((x) => x.seq === legAt(s, t));
  if (!l) return false;
  const first = l.milestones[0]?.act;
  const last = l.milestones[l.milestones.length - 1]?.act;
  return first != null && first < t && (last == null || t < last);
}

// ---------- excursions ----------

export interface Excursion {
  metric: SensorMetric;
  legSeq: number;
  from: number;
  /** the first reading back inside the limit, or the last reading when it never came back */
  to: number;
  ongoing: boolean;
  /** the furthest value from the limit, in the metric's unit */
  peak: number;
  limit: string;
  readings: number;
  deviceId: string;
}

const UNIT: Record<SensorMetric, string> = { temp: '°C', humidity: '%', shock: 'g', door: '' };
const r1 = (v: number) => Math.round(v * 10) / 10;
export const fmtDur = (ms: number) => (ms >= 2 * H ? `${r1(ms / H)} h` : `${Math.max(1, Math.round(ms / MIN))} min`);

/** Every excursion on a shipment against its limits, as known at `now`. None without limits. */
// Cached per shipment for one `now` (#1472): the four sensor rules ask for the same excursions
// in one exceptions pass, and each ask rescanned the readings. The entry is checked against the
// event list and the limits object, so a new reading or changed limits miss the cache.
const excursionCache = new WeakMap<ShipmentState, { events: ShipmentState['events']; n: number; now: number; lim: SensorLimits; out: Excursion[] }>();
export function excursions(s: ShipmentState, now = Infinity): Excursion[] {
  const lim = limitsOf(s)?.limits;
  if (!lim) return [];
  const hit = excursionCache.get(s);
  if (hit && hit.events === s.events && hit.n === s.events.length && hit.now === now && hit.lim === lim) return hit.out.slice();
  const out: Excursion[] = [];
  // each device is its own series: a second logger reading in range must not close the first one's warm spell
  for (const rs of journeyReadings(s, now)) scan(s, lim, rs, out);
  out.sort((a, b) => a.from - b.from || (a.deviceId < b.deviceId ? -1 : 1));
  excursionCache.set(s, { events: s.events, n: s.events.length, now, lim, out });
  return out.slice();
}

function scan(s: ShipmentState, lim: SensorLimits, rs: Reading[], out: Excursion[]) {
  const grace = (lim.graceMin ?? DEFAULT_GRACE_MIN) * MIN;

  // temperature and humidity: a run outside the band that lasts at least the grace period
  const band = (metric: 'temp' | 'humidity', val: (r: Reading) => number | undefined, lo: number | undefined, hi: number | undefined, label: string) => {
    if (lo == null && hi == null) return;
    const outside = (v: number) => (lo != null && v < lo) || (hi != null && v > hi);
    const dist = (v: number) => (lo != null && v < lo ? lo - v : hi != null && v > hi ? v - hi : 0);
    let run: Reading[] = [];
    const close = (back: Reading | null) => {
      if (!run.length) return;
      const from = run[0].t;
      const to = back?.t ?? run[run.length - 1].t;
      if (to - from >= grace) {
        const worst = run.reduce((a, b) => (dist(val(b)!) > dist(val(a)!) ? b : a));
        out.push({ metric, legSeq: legAt(s, from), from, to, ongoing: !back, peak: r1(val(worst)!), limit: label, readings: run.length, deviceId: run[0].deviceId });
      }
      run = [];
    };
    for (const r of rs) {
      const v = val(r);
      if (v == null) continue;
      if (outside(v)) run.push(r);
      else close(r);
    }
    close(null);
  };
  band('temp', (r) => r.tempC, lim.tempMinC, lim.tempMaxC, lim.tempMinC != null && lim.tempMaxC != null ? `${lim.tempMinC}–${lim.tempMaxC} °C` : lim.tempMaxC != null ? `at most ${lim.tempMaxC} °C` : `at least ${lim.tempMinC} °C`);
  band('humidity', (r) => r.humidityPct, undefined, lim.humidityMaxPct, `at most ${lim.humidityMaxPct} %`);

  // shock: each reading over the limit is an event of its own
  if (lim.shockMaxG != null)
    for (const r of rs)
      if (r.shockG != null && r.shockG > lim.shockMaxG)
        out.push({ metric: 'shock', legSeq: legAt(s, r.t), from: r.t, to: r.t, ongoing: false, peak: r1(r.shockG), limit: `at most ${lim.shockMaxG} g`, readings: 1, deviceId: r.deviceId });

  // opened in transit: a door-open reading, or light inside the unit, while a leg is under way
  if (lim.doorAlarm || lim.lightMaxLux != null) {
    let run: Reading[] = [];
    const opened = (r: Reading) => (lim.doorAlarm && r.door === 1) || (lim.lightMaxLux != null && r.lux != null && r.lux > lim.lightMaxLux);
    const known = (r: Reading) => (lim.doorAlarm && r.door != null) || (lim.lightMaxLux != null && r.lux != null);
    const close = (back: Reading | null) => {
      if (!run.length) return;
      out.push({ metric: 'door', legSeq: legAt(s, run[0].t), from: run[0].t, to: back?.t ?? run[run.length - 1].t, ongoing: !back, peak: run.length, limit: lim.doorAlarm ? 'door closed in transit' : `light at most ${lim.lightMaxLux} lux`, readings: run.length, deviceId: run[0].deviceId });
      run = [];
    };
    for (const r of rs) {
      if (!known(r)) continue;
      if (opened(r) && underWay(s, r.t)) run.push(r);
      else close(r);
    }
    close(null);
  }
}

const fmtT = (t: number) => new Date(t).toUTCString().slice(5, 22) + ' UTC';

export function describe(x: Excursion): string {
  if (x.metric === 'shock') return `Shock of ${x.peak} g at ${fmtT(x.from)} (limit ${x.limit})`;
  if (x.metric === 'door') return `Opened in transit at ${fmtT(x.from)}${x.to > x.from ? ` for ${fmtDur(x.to - x.from)}` : ''} (${x.readings} reading${x.readings === 1 ? '' : 's'})`;
  const what = x.metric === 'temp' ? 'Temperature' : 'Humidity';
  return `${what} reached ${x.peak} ${UNIT[x.metric]} at ${fmtT(x.from)}, outside ${x.limit} for ${fmtDur(x.to - x.from)}${x.ongoing ? ' and still outside' : ''} (${x.readings} readings)`;
}

export interface SensorHit {
  legSeq: number;
  openedAt: number;
  severity: 'medium' | 'high' | 'critical';
  title: string;
  detail: string;
}

/** The exceptions one metric raises on a shipment: one per leg, naming every excursion on it. */
export function sensorHits(s: ShipmentState, metric: SensorMetric, now: number): SensorHit[] {
  const xs = excursions(s, now).filter((x) => x.metric === metric);
  if (!xs.length) return [];
  const lim = limitsOf(s)!.limits;
  const grace = metric === 'temp' || metric === 'humidity' ? (lim.graceMin ?? DEFAULT_GRACE_MIN) * MIN : 0;
  const byLeg = new Map<number, Excursion[]>();
  for (const x of xs) byLeg.set(x.legSeq, [...(byLeg.get(x.legSeq) ?? []), x]);
  const hits: SensorHit[] = [];
  for (const [legSeq, list] of byLeg) {
    const longest = Math.max(...list.map((x) => x.to - x.from));
    const dev = metric === 'temp' ? Math.max(...list.map((x) => Math.max((lim.tempMinC ?? x.peak) - x.peak, x.peak - (lim.tempMaxC ?? x.peak)))) : 0;
    const severity: SensorHit['severity'] = metric === 'humidity' ? 'medium' : metric === 'temp' && (longest >= 2 * H || dev >= 5) ? 'critical' : 'high';
    const first = list[0];
    const title =
      metric === 'temp' ? `Temperature outside ${first.limit} on leg ${legSeq}` : metric === 'humidity' ? `Humidity above ${lim.humidityMaxPct} % on leg ${legSeq}` : metric === 'shock' ? `Shock over ${lim.shockMaxG} g on leg ${legSeq}` : `Opened in transit on leg ${legSeq}`;
    const more = list.length > 3 ? ` And ${list.length - 3} more.` : '';
    hits.push({ legSeq, openedAt: first.from + grace, severity, title, detail: `${list.slice(0, 3).map(describe).join('. ')}.${more} Readings from device ${first.deviceId}.` });
  }
  return hits;
}

/** What the readings say about one leg, for a claim's evidence. */
export function sensorEvidence(s: ShipmentState, legSeq: number): { at: number; what: string }[] {
  const out: { at: number; what: string }[] = [];
  const rs = journeyReadings(s, Infinity).flat().filter((r) => legAt(s, r.t) === legSeq).sort((a, b) => a.t - b.t);
  if (rs.length) {
    const devices = [...new Set(rs.map((r) => r.deviceId))];
    const temps = rs.map((r) => r.tempC).filter((v): v is number => v != null);
    const range = temps.length ? `; temperature ${r1(Math.min(...temps))} to ${r1(Math.max(...temps))} °C` : '';
    out.push({ at: rs[0].t, what: `${rs.length} sensor readings on this leg from ${devices.join(', ')}, ${fmtT(rs[0].t)} to ${fmtT(rs[rs.length - 1].t)}${range}` });
  }
  for (const x of excursions(s).filter((x) => x.legSeq === legSeq)) out.push({ at: x.from, what: `Sensor: ${describe(x)}` });
  return out;
}

// ---------- building the event ----------

/** The SENSOR_READINGS payload for one upload, readings sorted by time; null when there is nothing to record. */
export function readingColumns(rows: Reading[]): ReadingColumns | null {
  const rs = [...rows].filter((r) => Number.isFinite(r.t)).sort((a, b) => a.t - b.t);
  if (!rs.length) return null;
  const c: ReadingColumns = { t: rs.map((r) => r.t) };
  for (const k of COLUMNS) if (rs.some((r) => r[k] != null)) (c as unknown as Record<string, unknown>)[k] = rs.map((r) => r[k] ?? null);
  return c;
}

/** A deterministic id: the same device, shipment and readings always give the same event. */
export function readingsId(shipmentId: string, deviceId: string, c: ReadingColumns): string {
  return evtId('sensor', shipmentId, deviceId, c.t[0], c.t[c.t.length - 1], c.t.length, JSON.stringify(c));
}

// ---------- sample readings for the sandbox ----------

/** Practice limits for the sample client that ships cold-chain goods. Sandbox only: callers gate on canSimulate. */
export const SAMPLE_LIMITS: { clientId: string; limits: SensorLimits } = { clientId: 'AUR', limits: { tempMinC: 2, tempMaxC: 8, shockMaxG: 6, doorAlarm: true, graceMin: 15 } };

/** Practice readings every 15 minutes from a tracker on a shipment, from its first reported step to delivery or
 *  now, with the odd warm spell, knock or opening. Sandbox only: callers gate on canSimulate. Batches of at
 *  most a day each, as a tracker would upload them. */
export function sampleReadings(s: ShipmentState, now: number, seed = 1): { deviceId: string; readings: ReadingColumns; recordedAt: number }[] {
  const start = s.legs[0]?.milestones[0]?.act;
  if (start == null) return [];
  const end = Math.min(now, s.actualDelivery ?? now);
  const rand = rng(seed + [...s.id].reduce((a, c) => a + c.charCodeAt(0), 0));
  const deviceId = `SIM-${s.id.slice(-6)}`;
  const warmAt = rand() < 0.3 ? start + rand() * (end - start) : -1;
  const out: { deviceId: string; readings: ReadingColumns; recordedAt: number }[] = [];
  let day: Reading[] = [];
  for (let t = start; t <= end; t += 15 * MIN) {
    const warm = warmAt > 0 && t >= warmAt && t < warmAt + 75 * MIN;
    const r: Reading = { t, deviceId, tempC: r1(warm ? 9 + rand() * 3 : 4 + rand() * 2.5), humidityPct: Math.round(40 + rand() * 15), shockG: r1(rand() < 0.004 ? 7 + rand() * 4 : rand() * 1.5), door: rand() < 0.002 ? 1 : 0 };
    day.push(r);
    if (day.length >= 96) {
      out.push({ deviceId, readings: readingColumns(day)!, recordedAt: day[day.length - 1].t });
      day = [];
    }
  }
  if (day.length) out.push({ deviceId, readings: readingColumns(day)!, recordedAt: day[day.length - 1].t });
  return out;
}
