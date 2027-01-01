import { useMemo } from 'react';
import { practiceSensorLatestArrival } from '@/kernel/sensorarrivalpractice';
import type { ShipmentState } from '@/kernel/types';
import { practiceUploadTime } from './practiceSensorTime';

export function PracticeSensorArrival({ shipment, now, canSimulate }: { shipment: ShipmentState; now: number; canSimulate: boolean }) {
  const rows = useMemo(() => practiceSensorLatestArrival(shipment, now, canSimulate), [shipment, now, canSimulate]);
  if (!rows?.length) return null;
  return <section className="mt-2 text-[12px]" aria-label="Practice latest-reading upload" data-testid="sensor-practice-arrival">
    <p className="text-muted">Practice: the first known sample upload containing each tracker's latest reading. The elapsed time is between recorded timestamps; it does not establish a device outage or cargo condition.</p>
    <ul>{rows.map((r) => <li key={r.deviceId}>{r.deviceId} · latest sample {practiceUploadTime(r.readingAt)} · first upload containing it {r.firstUploadAt === null ? 'unavailable' : practiceUploadTime(r.firstUploadAt)} · {r.delayMs === null ? 'elapsed time unavailable' : `${(r.delayMs / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} seconds between recorded times`}</li>)}</ul>
  </section>;
}
