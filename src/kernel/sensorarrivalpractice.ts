// When a practice tracker's latest known sample first appeared in an eligible sample upload.
import type { ShipmentState } from './types';
import { practiceSensorLastReadings } from './sensorpractice';

export function practiceSensorLatestArrival(s: ShipmentState, now: number, canSimulate: boolean) {
  const latest = practiceSensorLastReadings(s, now, canSimulate);
  if (!latest) return null;
  const targets = new Map(latest.map((r) => [r.deviceId, r.at]));
  const firstUploads = new Map<string, number>();
  for (const e of s.events) {
    if (e.type !== 'SENSOR_READINGS' || e.ws === 'live' || e.provider !== 'sample' || !e.deviceId.startsWith('SIM-') || !Number.isFinite(e.recordedAt) || e.recordedAt > now) continue;
    const target = targets.get(e.deviceId);
    if (target === undefined || !Array.isArray(e.readings?.t) || !e.readings.t.includes(target)) continue;
    if (e.recordedAt < (firstUploads.get(e.deviceId) ?? Infinity)) firstUploads.set(e.deviceId, e.recordedAt);
  }
  return latest.map(({ deviceId, at }) => {
    const firstUploadAt = firstUploads.get(deviceId);
    const delay = firstUploadAt === undefined ? NaN : firstUploadAt - at;
    const dateValid = firstUploadAt !== undefined && Math.abs(at) <= 8.64e15 && Math.abs(firstUploadAt) <= 8.64e15;
    return { deviceId, readingAt: at, firstUploadAt: firstUploadAt ?? null, delayMs: dateValid && Number.isFinite(delay) && delay >= 0 ? delay : null };
  });
}
