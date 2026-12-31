// Per-tracker history for simulated shipments and sample sensor uploads in the sandbox.
import type { ShipmentState } from './types';
import { readingsOf } from './sensors';

export function practiceSensorLastReadings(s: ShipmentState, now: number, canSimulate: boolean) {
  if (!canSimulate || !s.plan.sim || !Number.isFinite(now)) return null;
  const events = s.events.filter((e) => e.type === 'SENSOR_READINGS' && e.ws !== 'live' && e.provider === 'sample' && e.deviceId.startsWith('SIM-') && Number.isFinite(e.recordedAt) && e.recordedAt <= now);
  const latest = new Map<string, number>();
  const uploads = new Map<string, number>();
  for (const e of events) {
    if (e.type !== 'SENSOR_READINGS') continue;
    uploads.set(e.deviceId, Math.max(uploads.get(e.deviceId) ?? -Infinity, e.recordedAt));
  }
  for (const r of readingsOf({ ...s, events }, now)) latest.set(r.deviceId, r.t);
  return [...latest].map(([deviceId, at]) => ({ deviceId, at, uploadedAt: uploads.get(deviceId)! })).sort((a, b) => a.deviceId.localeCompare(b.deviceId));
}
