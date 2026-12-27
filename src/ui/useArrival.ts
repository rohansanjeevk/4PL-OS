import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { project } from '@/kernel/projector';
import { adaptive, calibrationErrors, checkCoverage, type CalErr, type Calibration } from '@/kernel/conformal';

// one calibration for the whole page, rebuilt when the set of delivered shipments changes
let cache: { key: string; errs: CalErr[] } | null = null;
/** The conformal calibration of arrival ranges (#245), from every delivered shipment in the log. */
export function useArrival() {
  const k = useKernel();
  const delivered = useMemo(() => [...k.shipments.values(), ...k.archived.values()].filter((s) => s.actualDelivery != null), [k.shipments, k.archived]);
  const key = `${k.workspace}:${delivered.length}:${delivered.reduce((a, s) => Math.max(a, s.actualDelivery!), 0)}`;
  return useMemo(() => {
    if (!cache || cache.key !== key) cache = { key, errs: calibrationErrors(delivered, (evs, asOf) => [...project(evs, k.now, asOf).values()][0]) };
    const errs = cache.errs;
    const ad = adaptive(errs);
    return { errs, cal: ad.cal, adaptive: ad, check: checkCoverage(errs) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

// Above this many deliveries the calibration takes too long to run behind the landing screen, so only a shipment's own page has the range.
const MANY = 1500;
let later: { key: string; cal: Calibration } | null = null;
/** The same calibration for the Tower (#1074), worked out a few deliveries at a time after the screen is up, so it does not
 *  hold up the first paint. Null until it is ready; `skipped` when there are too many deliveries to do it here. */
export function useArrivalLater(): { cal: Calibration | null; skipped: boolean } {
  const k = useKernel();
  const delivered = useMemo(() => [...k.shipments.values(), ...k.archived.values()].filter((s) => s.actualDelivery != null), [k.shipments, k.archived]);
  const key = `${k.workspace}:${delivered.length}:${delivered.reduce((a, s) => Math.max(a, s.actualDelivery!), 0)}`;
  const skipped = delivered.length > MANY;
  const [, ready] = useState('');
  useEffect(() => {
    if (skipped || later?.key === key) return;
    const errs: CalErr[] = [];
    let i = 0;
    let t: ReturnType<typeof setTimeout>;
    const slice = () => {
      const until = performance.now() + 10;
      while (i < delivered.length && performance.now() < until) errs.push(...calibrationErrors([delivered[i++]], (evs, asOf) => [...project(evs, Date.now(), asOf).values()][0]));
      if (i < delivered.length) return void (t = setTimeout(slice, 16));
      cache = { key, errs };
      later = { key, cal: adaptive(errs).cal };
      ready(key);
    };
    t = setTimeout(slice, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, skipped]);
  // while a new delivery is being taken in, the last calibration of this workspace stands
  return { cal: !skipped && later?.key.split(':')[0] === k.workspace ? later.cal : null, skipped };
}
