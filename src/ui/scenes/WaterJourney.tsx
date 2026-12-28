// One shipment on the water (#1506, The Waterline): it floats at the present moment, and the water ahead rises where it is
// likely to arrive. A flat drawing of viz/swellLayout.ts. The journey chart below holds the same facts, by keyboard too.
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
import { Hull, WaterDefs } from './waterparts';

const AIR = 104; // the most the water rises
const SKY = 22; // over that, for the names of the posts
const SEA = 62;

export default function WaterJourney({ s, now, live, exceptions, errs, knownAt }: JourneySceneProps) {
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
  const L = useMemo(() => layoutSwell(m, dots, { w: Math.max(200, w), pad: 16, air: AIR, now, planned: s.plannedEta, delivered: s.actualDelivery ?? null }), [m, dots, w, now, s.plannedEta, s.actualDelivery]);

  const need = needsBy(exceptions, now).get(s.id);
  const paint: Paint = need?.past ? 'past' : courseOf(s, riskReasons(exceptions, live ? (k.radar?.incidents ?? []) : []));
  const done = s.actualDelivery != null;
  const W = Math.max(200, w);
  const rest = SKY + AIR;
  const H = rest + SEA;
  const line = `M0 ${rest - L.rise[0]}${L.rise.map((h, i) => (i % 2 ? '' : `L${i} ${(rest - h).toFixed(1)}`)).join('')}L${W} ${rest - L.rise[L.rise.length - 1]}`;
  // it lies on the water as the water is there, its bow at the present moment
  const boxW = 58;
  const at = done ? s.actualDelivery! : now;
  const bow = Math.min(W - 4, Math.max(boxW + 4, L.x(at)));
  const under = L.rise[Math.round(bow - boxW / 2)] ?? 0;
  const boxY = rest - under - 11.5;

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
  // the shipment's own name over it, beside the plan's post and never across it
  const said = done ? `Delivered ${day(s.actualDelivery!)}` : live ? 'Now' : `As of ${day(now)}`;
  const saidW = said.length * 6.4;
  let saidX = Math.min(bow - boxW, W - saidW - 4);
  if (planX > saidX - 5 && planX < saidX + saidW + 5) saidX = planX - saidW - 6 >= 4 ? planX - saidW - 6 : planX + 6;
  return (
    <section aria-label="Where it is and when it could arrive" data-testid="water-journey" className="water-scene border-b border-line pb-2">
      <div ref={box} className="water-sky">
        {w > 0 && (
          <svg role="img" aria-label={summary} width={W} height={H} className="block">
            <WaterDefs id="wj" />
            <rect x={0} width={W} y={rest - 14} height={15} fill="url(#wj-far)" />
            {/* the plan, a post in the water; and the moment after which it counts as late */}
            {planX >= 0 && planX <= W && <path d={`M${planX} ${SKY - 4}V${H}`} stroke="var(--ink)" strokeWidth="1.5" />}
            {lateIn && <path d={`M${lateX} ${SKY - 4}V${H}`} stroke="var(--amber)" strokeWidth="1.5" strokeDasharray="4 3" />}
            <g fontSize="11" fill="var(--ink)" textAnchor="middle">
              {planX >= 0 && planX <= W && <text x={planAt} y={12}>Planned {day(s.plannedEta)}</text>}
              {lateIn && <text x={lateAt} y={12} fill="var(--amber)" fontWeight="600">Late after {day(late!)}</text>}
            </g>
            <g style={{ transform: `translate(${bow - boxW}px, ${boxY}px)` }} className="scene-mark">
              <Hull paint={paint} w={boxW} h={14} />
              <text x="5" y="10.500" fontSize="11" fontWeight="600" fill={paint === 'risk' || paint === 'ok' ? 'var(--scene-letter)' : 'var(--bg)'} className="tnum">{s.plan.ref.split('-').pop()}</text>
            </g>
            <path d={`${line}V${H}H0Z`} fill="url(#wj-sea)" opacity=".88" />
            <path d={line} fill="none" stroke="var(--scene-line)" strokeWidth="1.5" />
            {/* over the water, which may stand higher than the box */}
            <text x={saidX} y={boxY - 6} fontSize="11" fontWeight="600" fill="var(--ink)" stroke="var(--scene-halo)" strokeWidth="3" paintOrder="stroke" strokeLinejoin="round">{said}</text>
            {L.floats.map((f, i) => (
              <circle key={i} cx={f.x} cy={rest - f.up} r={f.r} fill={f.late ? 'var(--scene-late)' : 'var(--scene-chalk)'} />
            ))}
            <g fontSize="11" fill="var(--scene-words)" textAnchor="middle">
              {stops.map((p) => (
                <g key={p.key}>
                  <path d={`M${p.x} ${rest + 5}v7`} stroke="var(--scene-words)" strokeWidth="1.5" />
                  <text x={inX(p.x, p.w)} y={rest + 27} fontWeight="600">{p.name}</text>
                  <text x={inX(p.x, p.w)} y={rest + 42}>{p.when}</text>
                </g>
              ))}
            </g>
          </svg>
        )}
      </div>
      <p className="min-h-[76px] px-4 pt-2 text-small text-muted sm:min-h-[42px]">
        {s.plan.sim && 'Simulated. '}
        {done
          ? 'It has arrived, so the water is flat.'
          : dots
            ? `The water rises where it could arrive: each float is one of ${DOTS} equally likely arrivals. Estimated chance of arriving late: ${lateChance(dots)}.`
            : 'Too few past predictions for this mode to show likely arrivals, so the water is flat.'}
        {L.cut && ` Before ${day(L.lo)}, see the chart below.`}
      </p>
    </section>
  );
}
