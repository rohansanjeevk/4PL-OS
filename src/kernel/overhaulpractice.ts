// Overhaul IoT device events: synthetic practice only; no transport, credentials or writes.
// Public field and unit shape: https://overhaul.readme.io/docs/devices
import { readingColumns, readingsId, type Reading } from './sensors';
import type { KernelEvent, ShipmentState } from './types';
import type { Workspace } from './work';
export interface OverhaulPracticeLink { deviceId: string; shipmentId: string; brokerRef?: string; shipperRef?: string }
const object = (v: unknown): Record<string, unknown> | undefined => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const valid = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('Overhaul practice is available only in the sandbox.'); }
function utc(v: unknown, now: number) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)) return;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t < 946684800000 || t > now || new Date(t).toISOString().slice(0, 19) !== v.slice(0, 19)) return;
  return t;
}
export function overhaulPracticeSample(ws: Workspace) {
  sandbox(ws);
  return { simulated: true as const, text: JSON.stringify([{ device: { imei: 'SIM-OVERHAUL-001' }, shipment: { id: { broker: 'SIM-SHIPMENT' } }, timestamp: { recorded: '2026-12-16T06:00:00Z', transmitted: '2026-12-16T06:01:00Z' }, location: { coordinates: { latitude: 19.07, longitude: 72.88 } }, raw_sensors: [{ type: 'temperature', data: 5.2, units: 'C' }, { type: 'humidity', data: 48, units: 'PERCENTAGE' }, { type: 'shock', data: 2.5, units: 'G' }, { type: 'light', data: 12, units: 'LUX' }] }]) };
}
export function readOverhaulPractice(ws: Workspace, raw: string, links: readonly OverhaulPracticeLink[], ships: Map<string, ShipmentState>, now: number) {
  sandbox(ws);
  const out: { simulated: true; events: KernelEvent[]; refused: { index: number; field: string; reason: string }[] } = { simulated: true, events: [], refused: [] };
  const no = (index: number, field: string, reason: string) => out.refused.push({ index, field, reason });
  if (new TextEncoder().encode(raw).length > 1_000_000) { no(0, 'payload', 'Payload is too large.'); return out; }
  let values: unknown; try { values = JSON.parse(raw); } catch { no(0, 'payload', 'Invalid JSON.'); return out; }
  if (!Array.isArray(values) || !values.length || values.length > 2000) { no(0, 'payload', 'Expected 1 to 2000 device events.'); return out; }
  const seen = new Set<string>();
  values.forEach((v, index) => {
    const p = object(v), device = object(p?.device)?.imei;
    if (typeof device !== 'string' || !/^[A-Za-z0-9_.:-]{1,80}$/.test(device)) { no(index, 'device.imei', 'A valid device ID is required.'); return; }
    const hits = links.filter(l => l.deviceId === device), link = hits.length === 1 ? hits[0] : undefined, ship = link && ships.get(link.shipmentId);
    const shipment = p?.shipment == null ? undefined : object(p.shipment), refs = object(shipment?.id);
    if (!link || !ship?.plan.sim || ship.events.some(e => e.ws === 'live') || (p?.shipment != null && (!refs || (refs.broker == null && refs.shipper == null) || (refs.broker != null && (typeof refs.broker !== 'string' || !refs.broker || refs.broker !== link.brokerRef)) || (refs.shipper != null && (typeof refs.shipper !== 'string' || !refs.shipper || refs.shipper !== link.shipperRef))))) { no(index, 'device', 'Device and supplied shipment references must match one explicit simulated link.'); return; }
    const t = Number.isFinite(now) ? utc(object(p?.timestamp)?.recorded, now) : undefined;
    if (t == null) { no(index, 'timestamp.recorded', 'A valid non-future UTC measurement time is required.'); return; }
    const key = `${device}|${t}`; if (seen.has(key)) { no(index, 'timestamp.recorded', 'Duplicate device and time in this upload.'); return; } seen.add(key);
    const reading: Reading = { t, deviceId: device }, rawSensors = p?.raw_sensors;
    if (rawSensors != null && !Array.isArray(rawSensors)) no(index, 'raw_sensors', 'Expected a sensor list.');
    else if (Array.isArray(rawSensors)) {
      if (rawSensors.length > 100) { no(index, 'raw_sensors', 'Too many readings.'); return; }
      const types = rawSensors.map(x => object(x)?.type);
      for (const v of rawSensors) {
        const sensor = object(v), type = sensor?.type;
        if (typeof type !== 'string' || types.filter(x => x === type).length !== 1) { no(index, 'raw_sensors', 'Sensor types must be present and unique.'); continue; }
        const val = sensor?.data, unit = sensor?.units;
        if (type === 'temperature' && unit === 'C' && valid(val, -100, 100)) reading.tempC = val;
        else if (type === 'temperature' && unit === 'F' && valid(val, -148, 212)) reading.tempC = (val - 32) * 5 / 9;
        else if (type === 'humidity' && unit === 'PERCENTAGE' && valid(val, 0, 100)) reading.humidityPct = val;
        else if (type === 'shock' && unit === 'G' && valid(val, 0, 1000)) reading.shockG = val;
        else if (type === 'light' && unit === 'LUX' && valid(val, 0, 200000)) reading.lux = val;
        else no(index, `raw_sensors.${type}`, 'Unsupported sensor, unit or out-of-range reading.');
      }
    }
    if (p?.location != null) {
      const coords = object(object(p.location)?.coordinates), lat = coords?.latitude, lon = coords?.longitude;
      if (!valid(lat, -90, 90) || !valid(lon, -180, 180)) no(index, 'location', 'Latitude and longitude must both be valid.'); else { reading.lat = lat; reading.lon = lon; }
    }
    if (reading.tempC == null && reading.humidityPct == null && reading.shockG == null && reading.lux == null && reading.lat == null) { no(index, 'payload', 'No supported measured values.'); return; }
    const c = readingColumns([reading])!;
    out.events.push({ id: readingsId(ship.id, device, c), aggregateId: ship.id, shipmentId: ship.id, type: 'SENSOR_READINGS', deviceId: device, provider: 'Overhaul (simulated)', readings: c, occurredAt: t, recordedAt: now, source: 'sim', actor: 'sim' });
  });
  return out;
}
