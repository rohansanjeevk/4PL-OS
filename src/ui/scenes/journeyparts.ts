// What every look's picture of a shipment works out (#1506): where it is, the arrivals the journey chart draws, the days along
// the axis and the words. A look only draws it, so the pictures cannot say different things.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { courseOf, riskReasons } from '@/kernel/arrivalsriver';
import { arrivalDots, DOTS, journey, lateChance } from '@/kernel/journey';
import { LOC, MODE_LABEL } from '@/kernel/ref';
import { needsBy } from '@/kernel/towerscene';
import { abs, day } from '../format';
import type { JourneySceneProps } from '../JourneyScene';
import { apart, layoutSwell } from '../viz/swellLayout';
import type { Paint } from '../viz/waterLayout';

/** `air`: the most a pile of arrivals may take, in px, for a look that stacks them. */
export function useJourneyPicture({ s, now, live, exceptions, errs, knownAt }: JourneySceneProps, air: number) {
  const k = useKernel();
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const m = useMemo(() => journey(s, now), [s, now]);
  // the same arrivals as the chart: replayed, only deliveries already known then may speak
  const dots = useMemo(() => arrivalDots(s, live ? errs : errs.filter((e) => knownAt(e.sid) <= now), now), [s, errs, now, live, knownAt]);
  const L = useMemo(() => layoutSwell(m, dots, { w: Math.max(200, w), pad: 16, air, now, planned: s.plannedEta, delivered: s.actualDelivery ?? null }), [m, dots, w, now, s.plannedEta, s.actualDelivery]);

  const need = needsBy(exceptions, now).get(s.id);
  const paint: Paint = need?.past ? 'past' : courseOf(s, riskReasons(exceptions, live ? (k.radar?.incidents ?? []) : []));
  const done = s.actualDelivery != null;
  const W = Math.max(200, w);
  // where it goes: the end of each leg in the picture
  const text = (t: string) => t.length * 6.1;
  const stops = apart(
    m.legs
      .filter((l) => l.mode !== 'warehouse' && l.end >= L.lo && l.end <= L.hi)
      .map((l) => ({ key: l.seq, name: LOC[l.to]?.name ?? l.to, by: MODE_LABEL[l.mode], when: `${l.status === 'done' ? '' : 'about '}${day(l.end)}`, x: L.x(l.end) }))
      .map((p) => ({ ...p, w: Math.max(text(p.name), text(p.when)) })),
  );
  const late = dots?.lateFrom;
  const planX = L.x(s.plannedEta);
  const lateX = late == null ? null : L.x(late);
  const summary = done
    ? `Delivered ${abs(s.actualDelivery!)}, planned ${abs(s.plannedEta)}.`
    : dots
      ? `Of ${DOTS} equally likely arrivals, an estimate, the first is ${abs(dots.times[0])}, half fall by ${abs(dots.times[DOTS / 2 - 1])} and the last is ${abs(dots.times[DOTS - 1])}. Estimated chance of arriving late: ${lateChance(dots)}. Planned ${abs(s.plannedEta)}.`
      : `Expected ${abs(s.predictedEta)}, planned ${abs(s.plannedEta)}. Too few past predictions to show likely arrivals.`;

  const inX = (at0: number, width: number) => Math.min(W - width / 2 - 6, Math.max(width / 2 + 6, at0));
  const lateIn = lateX != null && late! - s.plannedEta > 3600_000 && lateX <= W;
  // the two posts' names: side by side when the posts are close, the plan's on the left
  const near = lateIn && lateX! - planX < 110;
  const lateAt = lateX == null ? 0 : inX(near ? lateX + 40 : lateX, 96);
  const planAt = near ? Math.max(48, Math.min(planX, lateAt - 98)) : inX(planX, 84);
  const at = done ? s.actualDelivery! : now;
  const said = done ? `Delivered ${day(s.actualDelivery!)}` : live ? 'Now' : `As of ${day(now)}`;
  /** Where `said` starts, wanted at `x`: beside the plan's post and never across it. */
  const saidAt = (x: number) => {
    const wide = said.length * 6.4;
    const from = Math.min(x, W - wide - 4);
    if (planX <= from - 5 || planX >= from + wide + 5) return from;
    return planX - wide - 6 >= 4 ? planX - wide - 6 : planX + 6;
  };
  return { box, w, W, L, dots, paint, done, at, stops, late, lateX, lateIn, lateAt, planX, planAt, planIn: planX >= 0 && planX <= W, summary, said, saidAt, inX };
}
