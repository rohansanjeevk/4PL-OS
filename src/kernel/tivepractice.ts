// Tive default device data stream: synthetic practice only; no transport, credentials or writes.
// Public field shape: https://developers.tive.com/docs/data-structures
import { readingColumns, readingsId, type Reading } from './sensors';
import type { KernelEvent, ShipmentState } from './types';
import type { Workspace } from './work';

export interface TivePracticeLink { deviceId: string; shipmentId: string; providerShipmentId?: string }
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('Tive practice is available only in the sandbox.'); }
const obj = (v: unknown): Record<string, unknown> | undefined => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const metric = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
function shockTime(v: unknown, now: number) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)) return;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t < 946684800000 || t > now || new Date(t).toISOString().slice(0, 19) !== v.slice(0, 19)) return;
  return t;
}
export function tivePracticeSample(ws: Workspace) {
  sandbox(ws);
  return { simulated: true as const, text: JSON.stringify({ DeviceId: 'SIM-TIVE-001', ShipmentId: 'SIM-PROVIDER-SHIPMENT', EntryTimeEpoch: 1797429600000, Temperature: { Celsius: 5.2 }, Humidity: { Percentage: 48 }, Light: { Lux: 12 }, Shock: { G: 2.5 }, ShockTime: '2026-12-16T06:00:00Z', Location: { Latitude: 19.07, Longitude: 72.88 } }) };
}
export function readTivePractice(ws: Workspace, raw: string, links: readonly TivePracticeLink[], ships: Map<string, ShipmentState>, now: number) {
  sandbox(ws);
  const out: { simulated: true; events: KernelEvent[]; refused: { field: string; reason: string }[] } = { simulated: true, events: [], refused: [] };
  const no = (field: string, reason: string) => out.refused.push({ field, reason });
  if (new TextEncoder().encode(raw).length > 1_000_000) { no('payload', 'Payload is too large.'); return out; }
  let p: Record<string, unknown> | undefined; try { p = obj(JSON.parse(raw)); } catch { no('payload', 'Invalid JSON.'); return out; }
  if (!p) { no('payload', 'Expected a device data object.'); return out; }
  const device = p.DeviceId;
  if (typeof device !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(device)) { no('DeviceId', 'A valid device ID is required.'); return out; }
  const hits = links.filter(l => l.deviceId === device), link = hits.length === 1 ? hits[0] : undefined, ship = link && ships.get(link.shipmentId);
  if (!link || !ship?.plan.sim || ship.events.some(e => e.ws === 'live') || (p.ShipmentId != null && (typeof p.ShipmentId !== 'string' || !p.ShipmentId || p.ShipmentId !== link.providerShipmentId))) { no('DeviceId', 'Device and provider shipment must uniquely match an explicit simulated link.'); return out; }
  if (!Number.isSafeInteger(p.EntryTimeEpoch) || (p.EntryTimeEpoch as number) < 946684800000 || !Number.isFinite(now) || (p.EntryTimeEpoch as number) > now) { no('EntryTimeEpoch', 'A valid non-future epoch millisecond time is required.'); return out; }
  const t = p.EntryTimeEpoch as number, rows = new Map<number, Reading>();
  const row = (at: number) => { let r = rows.get(at); if (!r) { r = { t: at, deviceId: device }; rows.set(at, r); } return r; };
  const set = (field: string, name: string, key: 'tempC' | 'humidityPct' | 'lux', lo: number, hi: number) => {
    if (p[field] == null) return;
    const container = obj(p[field]);
    if (!container) { no(field, 'Expected a measurement object.'); return; }
    const value = container[name];
    if (value == null) return;
    if (!metric(value, lo, hi)) { no(`${field}.${name}`, 'Invalid or out-of-range reading.'); return; }
    row(t)[key] = value;
  };
  set('Temperature', 'Celsius', 'tempC', -100, 100); set('Humidity', 'Percentage', 'humidityPct', 0, 100); set('Light', 'Lux', 'lux', 0, 200000);
  if (p.Shock != null) {
    const shock = obj(p.Shock);
    if (!shock) no('Shock', 'Expected a measurement object.');
    const g = shock?.G;
    if (g != null) { const at = shockTime(p.ShockTime, now); if (!metric(g, 0, 1000) || at == null) no('Shock', 'Shock needs a valid G value and its own UTC time.'); else row(at).shockG = g; }
  }
  if (p.Location != null) {
    const location = obj(p.Location), lat = location?.Latitude, lon = location?.Longitude;
    if (!location) no('Location', 'Expected a location object.');
    if (lat != null || lon != null) { if (!metric(lat, -90, 90) || !metric(lon, -180, 180)) no('Location', 'Latitude and longitude must both be valid.'); else { row(t).lat = lat; row(t).lon = lon; } }
  }
  const columns = readingColumns([...rows.values()]);
  if (!columns) { if (!out.refused.length) no('payload', 'No supported measured values.'); return out; }
  out.events.push({ id: readingsId(ship.id, device, columns), aggregateId: ship.id, shipmentId: ship.id, type: 'SENSOR_READINGS', deviceId: device, provider: 'Tive (simulated)', readings: columns, occurredAt: columns.t[0], recordedAt: now, source: 'sim', actor: 'sim' });
  return out;
}
