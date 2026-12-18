import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import { project } from '@/kernel/projector';
import { adaptive, calibrationErrors, checkCoverage, type CalErr } from '@/kernel/conformal';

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
