import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import { fitSteps, type StepModel } from '@/kernel/twin';
import { checkPromises, type PromiseCheck } from '@/kernel/promise';
import { project } from '@/kernel/projector';

// One fitted twin for the screens that quote dates, refitted only when the event log or the network picture changes.
let cache: { key: string; model: StepModel | null } | null = null;
export function useTwinModel(): StepModel | null {
  const k = useKernel();
  const key = `${k.workspace}|${k.events.length}|${k.radarSource}|${k.panel?.builtAt ?? 0}`;
  return useMemo(() => {
    if (cache?.key === key) return cache.model;
    const net = k.radarSource === 'network' && k.panel ? k.panel.ships : [];
    const own = [...k.shipments.values()];
    const model = !net.length && own.length < 20 ? null : fitSteps([...net, ...own, ...k.archived.values()], Date.now());
    cache = { key, model };
    return model;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

// How quoted dates held, worked out on request and kept for the session.
let checked: { key: string; result: PromiseCheck } | null = null;
export const DAYS_BACK = 21;
export function promiseCheckKey(k: ReturnType<typeof useKernel>) {
  return `${k.workspace}|${Math.floor(k.events.length / 50)}`;
}
export function lastPromiseCheck(k: ReturnType<typeof useKernel>): PromiseCheck | null {
  return checked?.key === promiseCheckKey(k) ? checked.result : null;
}
export function runPromiseCheck(k: ReturnType<typeof useKernel>): PromiseCheck {
  const t0 = Date.now() - DAYS_BACK * 864e5;
  const then = [...project(k.events, t0, t0).values()];
  const nowById = new Map([...k.archived, ...k.shipments]);
  const result = checkPromises(then, nowById, t0, DAYS_BACK, (x, t) => fitSteps(x, t));
  checked = { key: promiseCheckKey(k), result };
  return result;
}
