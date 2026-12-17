// Readings from cargo trackers (issue #186), behind the "sensors" Edge Function. A tracker platform posts one
// device's readings in the generic format below with the team's ingest key; they become one SENSOR_READINGS
// event (or several, past MAX_READINGS) on the live shipment the device is linked to. Readings from a device
// linked to nothing go to the intake queue: they are never put on a shipment by guesswork (rule 7).
//
//   POST /functions/v1/sensors
//   Authorization: Bearer sk_…
//   { "deviceId": "TRK-0042", "provider": "acme",
//     "readings": [ { "at": "2026-12-18T10:00:00Z", "tempC": 5.2, "humidityPct": 41, "shockG": 0.3,
//                     "lux": 0, "door": "closed", "lat": 19.07, "lon": 72.88 } ] }
//
// Readings denser than two per 10 minutes are thinned on arrival (see thin()), so a shipment's archive stays
// within the store's 1 MB a document however often a tracker reports.
//
// Every field of a reading but `at` is optional. `door` is "open" or "closed" (or true / false). No vendor's own
// format is read yet: a platform that cannot send this shape needs an adapter written against its documentation.
import { hash } from '../../src/kernel/ids';
import type { StagingItem } from '../../src/kernel/intake';
import type { KernelEvent } from '../../src/kernel/types';
import { MAX_READINGS, readingColumns, readingsId, type Reading } from '../../src/kernel/sensors';

export interface SensorStore {
  /** the team of a live ingest key (by its SHA-256), recording the use; null when unknown or revoked */
  keyTeam(keyHash: string, now: number): Promise<string | null>;
  /** the shipment a device is linked to now */
  device(teamId: string, deviceId: string): Promise<string | null>;
  insertEvents(teamId: string, events: KernelEvent[]): Promise<void>;
  insertStaging(teamId: string, item: StagingItem & { ws: 'live' }): Promise<void>;
}

export const SENSOR_KEY = /^sk_[A-Za-z0-9_-]{43}$/;
/** Readings in one request, at most: a day of one-minute readings. */
export const MAX_PER_REQUEST = 1440 * 2;
const DEVICE = /^[A-Za-z0-9_.:-]{1,80}$/;
const fin = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);

export type Upload = { deviceId: string; provider: string; readings: Reading[] };

/** The upload, checked; a string says what is wrong with it. Readings more than a day ahead of now are refused. */
export function parseUpload(body: unknown, now: number): Upload | string {
  if (!body || typeof body !== 'object') return 'send a JSON object';
  const b = body as { deviceId?: unknown; provider?: unknown; readings?: unknown };
  if (typeof b.deviceId !== 'string' || !DEVICE.test(b.deviceId)) return 'deviceId: letters, digits and . _ : - only, up to 80';
  const provider = typeof b.provider === 'string' && /^[A-Za-z0-9_. -]{1,40}$/.test(b.provider) ? b.provider : 'generic';
  if (!Array.isArray(b.readings) || !b.readings.length) return 'readings: a non-empty list';
  if (b.readings.length > MAX_PER_REQUEST) return `readings: at most ${MAX_PER_REQUEST} in one request`;
  const out: Reading[] = [];
  for (let i = 0; i < b.readings.length; i++) {
    const x = b.readings[i] as Record<string, unknown>;
    if (!x || typeof x !== 'object') return `readings[${i}]: an object`;
    const t = typeof x.at === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(x.at) ? Date.parse(x.at) : typeof x.at === 'number' && x.at > 1e12 ? x.at : NaN;
    if (!Number.isFinite(t)) return `readings[${i}].at: an ISO time with its zone, or epoch milliseconds`;
    if (t > now + 864e5) return `readings[${i}].at is more than a day in the future`;
    const door = x.door === 'open' || x.door === true ? 1 : x.door === 'closed' || x.door === false ? 0 : undefined;
    const r: Reading = { t, deviceId: b.deviceId };
    const set = <K extends keyof Reading>(k: K, v: Reading[K] | undefined) => {
      if (v !== undefined) r[k] = v;
    };
    set('tempC', fin(x.tempC, -100, 100));
    set('humidityPct', fin(x.humidityPct, 0, 100));
    set('shockG', fin(x.shockG, 0, 1000));
    set('lux', fin(x.lux, 0, 200000));
    set('door', door as 0 | 1 | undefined);
    set('lat', fin(x.lat, -90, 90));
    set('lon', fin(x.lon, -180, 180));
    out.push(r);
  }
  return { deviceId: b.deviceId, provider, readings: out };
}

export const WINDOW_MS = 10 * 60_000;
/** At most two readings per device per 10-minute window: the coolest and the warmest, as read. The window's
 *  highest shock, light and humidity, and a door-open, are carried on the first of them, so no excursion is lost;
 *  readings already two or fewer per window pass unchanged. */
export function thin(rows: Reading[]): Reading[] {
  const by = new Map<string, Reading[]>();
  for (const r of rows) {
    const k = `${r.deviceId}|${Math.floor(r.t / WINDOW_MS)}`;
    let a = by.get(k);
    if (!a) by.set(k, (a = []));
    a.push(r);
  }
  const out: Reading[] = [];
  for (const w of by.values()) {
    if (w.length <= 2) {
      out.push(...w);
      continue;
    }
    const temps = w.filter((r) => r.tempC != null);
    const lo = temps.length ? temps.reduce((a, b) => (b.tempC! < a.tempC! ? b : a)) : w[0];
    const hi = temps.length ? temps.reduce((a, b) => (b.tempC! > a.tempC! ? b : a)) : w[w.length - 1];
    const keep = (lo === hi ? [lo] : [lo, hi]).sort((a, b) => a.t - b.t).map((r) => ({ ...r }));
    const max = (k: 'shockG' | 'lux' | 'humidityPct') => {
      const v = w.map((r) => r[k]).filter((x): x is number => x != null);
      if (v.length) keep[0][k] = Math.max(...v);
    };
    max('shockG');
    max('lux');
    max('humidityPct');
    if (w.some((r) => r.door === 1)) keep[0].door = 1;
    out.push(...keep);
  }
  return out.sort((a, b) => a.t - b.t);
}

async function sha256(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export type IngestResult = { ok: true; linked: true; shipmentId: string; events: number; readings: number; received: number } | { ok: true; linked: false; staged: string; readings: number } | { ok: false; status: number; reason: string };

export async function ingest(store: SensorStore, key: string | undefined, body: unknown, now: number): Promise<IngestResult> {
  if (!key || !SENSOR_KEY.test(key)) return { ok: false, status: 401, reason: 'Send the team’s sensor key as "Authorization: Bearer sk_…".' };
  const team = await store.keyTeam(await sha256(key), now);
  if (!team) return { ok: false, status: 401, reason: 'That sensor key is not valid or was revoked.' };
  const u = parseUpload(body, now);
  if (typeof u === 'string') return { ok: false, status: 400, reason: u };
  const shipmentId = await store.device(team, u.deviceId);
  const all = readingColumns(u.readings)!;
  if (!shipmentId) {
    // one queue item per device per day (UTC), so a tracker posting every few minutes does not flood the queue
    const day = new Date(now).toISOString().slice(0, 10);
    const id = `stg_sensor_${hash(`${u.deviceId}|${day}`)}`;
    await store.insertStaging(team, {
      id,
      source: 'sensor',
      label: `Sensor readings from ${u.deviceId}`,
      createdAt: now,
      createdBy: 'system',
      status: 'pending',
      candidates: [],
      raw: { summary: `Readings from device ${u.deviceId} (${u.provider}), which is not linked to a shipment, first on ${day}. Link the device to its shipment; later readings will go onto it.` },
      extracted: { deviceId: u.deviceId, provider: u.provider, readings: all },
      ws: 'live',
    });
    return { ok: true, linked: false, staged: id, readings: all.t.length };
  }
  const sorted = thin(u.readings);
  const events: KernelEvent[] = [];
  for (let i = 0; i < sorted.length; i += MAX_READINGS) {
    const c = readingColumns(sorted.slice(i, i + MAX_READINGS))!;
    events.push({
      id: readingsId(shipmentId, u.deviceId, c),
      type: 'SENSOR_READINGS',
      aggregateId: shipmentId,
      shipmentId,
      occurredAt: c.t[c.t.length - 1],
      recordedAt: now,
      source: 'sensor',
      actor: `sensor:${u.deviceId}`,
      ws: 'live',
      deviceId: u.deviceId,
      provider: u.provider,
      readings: c,
    } as KernelEvent);
  }
  await store.insertEvents(team, events);
  return { ok: true, linked: true, shipmentId, events: events.length, readings: sorted.length, received: u.readings.length };
}
