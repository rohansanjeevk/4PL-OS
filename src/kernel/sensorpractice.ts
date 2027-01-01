// Per-tracker history for simulated shipments and sample sensor uploads in the sandbox.
import type { ShipmentState } from './types';
import { readingsOf } from './sensors';

export function practiceSensorLastReadings(s: ShipmentState, now: number, canSimulate: boolean) {
  if (!canSimulate || !s.plan.sim || !Number.isFinite(now)) return null;
  const events = s.events.filter((e) => e.type === 'SENSOR_READINGS' && e.ws !== 'live' && e.provider === 'sample' && e.deviceId.startsWith('SIM-') && Number.isFinite(e.recordedAt) && e.recordedAt <= now);
  const latest = new Map<string, number>();
  const first = new Map<string, number>();
  const counts = new Map<string, number>();
  const uploads = new Map<string, number>();
  const longest = new Map<string, { from: number; to: number; ms: number }>();
  for (const e of events) {
    if (e.type !== 'SENSOR_READINGS') continue;
    uploads.set(e.deviceId, Math.max(uploads.get(e.deviceId) ?? -Infinity, e.recordedAt));
  }
  // readingsOf deduplicates by tracker and timestamp and excludes readings after now.
  for (const r of readingsOf({ ...s, events }, now)) {
    if (!first.has(r.deviceId)) first.set(r.deviceId, r.t);
    const previous = latest.get(r.deviceId);
    if (previous !== undefined) {
      const ms = r.t - previous;
      if (Number.isFinite(ms) && ms > (longest.get(r.deviceId)?.ms ?? 0)) longest.set(r.deviceId, { from: previous, to: r.t, ms });
    }
    latest.set(r.deviceId, r.t);
    counts.set(r.deviceId, (counts.get(r.deviceId) ?? 0) + 1);
  }
  return [...latest].map(([deviceId, at]) => ({ deviceId, firstAt: first.get(deviceId)!, at, uploadedAt: uploads.get(deviceId)!, count: counts.get(deviceId)!, longestInterval: longest.get(deviceId) ?? null })).sort((a, b) => a.deviceId.localeCompare(b.deviceId));
}
