// One shipment as an engraved line (#1506, Engraved Ledger): one line for what is known, which parts at the present moment into
// the arrivals that are equally likely. A line thickens from the moment it would be late, so lateness shows as ink and length.
import { useId, useMemo } from 'react';
import { DOTS, lateChance } from '@/kernel/journey';
import { day } from '../format';
import type { JourneySceneProps } from '../JourneyScene';
import { fan } from '../viz/fanLayout';
import { Swell } from './engravedparts';
import { useJourneyPicture } from './journeyparts';

const TOP = 28;
const BOTTOM = 126;
const MID = (TOP + BOTTOM) / 2;
const H = 188; // as tall as The Waterline's, so the place kept for either is the same

export default function EngravedJourney(p: JourneySceneProps) {
  const { s } = p;
  const id = useId().replace(/:/g, '');
  const { box, w, W, L, dots, paint, done, at, stops, late, lateX, lateIn, lateAt, planX, planAt, planIn, summary, said, saidAt, inX } = useJourneyPicture(p, 104);
  const markW = 58;
  const here = Math.min(W - 6, Math.max(markW + 4, L.x(at)));
  const lines = useMemo(() => fan(done ? null : dots, L.x, { from: here, y: MID, top: TOP, bottom: BOTTOM }), [done, dots, L, here]);
  return (
    <section aria-label="Where it is and when it could arrive" data-testid="engraved-journey" className="engraved-scene border-b border-line pb-2">
      <div ref={box}>
        {w > 0 && (
          <svg role="img" aria-label={summary} width={W} height={H} className="block">
            <defs>
              <clipPath id={id}><rect x={Math.max(0, lateX ?? W)} y={0} width={W} height={H} /></clipPath>
            </defs>
            <path d={`M0 ${BOTTOM + 10}H${W}`} stroke="var(--ink)" strokeWidth=".7" />
            {planIn && <path d={`M${planX} 18V${BOTTOM + 10}`} stroke="var(--ink)" strokeWidth="1.5" />}
            {lateIn && <path d={`M${lateX} 18V${BOTTOM + 10}`} stroke="var(--amber)" strokeWidth="1.5" strokeDasharray="4 3" />}
            <g fontSize="11" fill="var(--ink)" textAnchor="middle">
              {planIn && <text x={planAt} y={12}>Planned {day(s.plannedEta)}</text>}
              {lateIn && <text x={lateAt} y={12} fill="var(--amber)" fontWeight="600">Late after {day(late!)}</text>}
            </g>
            <g fill="none">
              {lines.map((f, i) => <path key={i} d={f.d} stroke="var(--ink)" strokeWidth="1" opacity=".8" />)}
              {/* past the moment it would be late, the same lines cut deep */}
              <g clipPath={`url(#${id})`}>{lines.map((f, i) => f.late && <path key={i} d={f.d} stroke="var(--amber)" strokeWidth="2.4" />)}</g>
            </g>
            {lines.map((f, i) => (
              <circle key={i} cx={f.x} cy={f.y} r={f.late ? 2.6 : 2} fill={f.late ? 'var(--bg)' : 'var(--ink)'} stroke={f.late ? 'var(--amber)' : 'none'} strokeWidth="1.6" />
            ))}
            {/* what is known is one line, up to where it is */}
            <path d={`M0 ${MID}H${here - markW / 2}`} stroke="var(--ink)" strokeWidth="2.6" />
            {lines.length > 0 && <path d={`M${here - markW / 2} ${MID}H${here}`} stroke="var(--ink)" strokeWidth="1.4" />}
            <g style={{ transform: `translate(${here - markW}px, ${MID - 6}px)` }} className="scene-mark">
              <Swell paint={paint} w={markW} h={12} tip={markW / 2} />
            </g>
            <g fontSize="11" fill="var(--ink)" stroke="var(--panel)" strokeWidth="3" paintOrder="stroke" strokeLinejoin="round">
              <text x={saidAt(here - markW)} y={MID - 11} fontWeight="600">{said}</text>
              <g textAnchor="middle">
                {stops.map((q) => (
                  <g key={q.key}>
                    <path d={`M${q.x} ${BOTTOM + 6}v8`} strokeWidth="1.5" style={{ stroke: 'var(--ink)' }} />
                    <text x={inX(q.x, q.w)} y={BOTTOM + 29} fontWeight="600">{q.name}</text>
                    <text x={inX(q.x, q.w)} y={BOTTOM + 44}>{q.when}</text>
                  </g>
                ))}
              </g>
            </g>
          </svg>
        )}
      </div>
      <p className="min-h-[76px] px-4 pt-2 text-small text-muted sm:min-h-[42px]">
        {s.plan.sim && 'Simulated. '}
        {done
          ? 'It has arrived, so there is one line.'
          : dots
            ? `Each of the ${DOTS} lines is one equally likely arrival, thick from when it would be late. Estimated chance of arriving late: ${lateChance(dots)}.`
            : 'Too few past predictions for this mode to show likely arrivals, so the line stops here.'}
        {L.cut && ` Before ${day(L.lo)}, see the chart below.`}
      </p>
    </section>
  );
}
