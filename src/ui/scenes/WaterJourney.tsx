// One shipment on the water (#1506, The Waterline): it floats at the present moment, and the water ahead rises where it is
// likely to arrive. A flat drawing of viz/swellLayout.ts. The journey chart below holds the same facts, by keyboard too.
import { DOTS, lateChance } from '@/kernel/journey';
import { day } from '../format';
import type { JourneySceneProps } from '../JourneyScene';
import { useJourneyPicture } from './journeyparts';
import { Hull, WaterDefs } from './waterparts';

const AIR = 104; // the most the water rises
const SKY = 22; // over that, for the names of the posts
const SEA = 62;

export default function WaterJourney(p: JourneySceneProps) {
  const { s } = p;
  const { box, w, W, L, dots, paint, done, at, stops, late, lateX, lateIn, lateAt, planX, planAt, planIn, summary, said, saidAt, inX } = useJourneyPicture(p, AIR);
  const rest = SKY + AIR;
  const H = rest + SEA;
  const line = `M0 ${rest - L.rise[0]}${L.rise.map((h, i) => (i % 2 ? '' : `L${i} ${(rest - h).toFixed(1)}`)).join('')}L${W} ${rest - L.rise[L.rise.length - 1]}`;
  // it lies on the water as the water is there, its bow at the present moment
  const boxW = 58;
  const bow = Math.min(W - 4, Math.max(boxW + 4, L.x(at)));
  const under = L.rise[Math.round(bow - boxW / 2)] ?? 0;
  const boxY = rest - under - 11.5;
  return (
    <section aria-label="Where it is and when it could arrive" data-testid="water-journey" className="water-scene border-b border-line pb-2">
      <div ref={box} className="water-sky">
        {w > 0 && (
          <svg role="img" aria-label={summary} width={W} height={H} className="block">
            <WaterDefs id="wj" />
            <rect x={0} width={W} y={rest - 14} height={15} fill="url(#wj-far)" />
            {/* the plan, a post in the water; and the moment after which it counts as late */}
            {planIn && <path d={`M${planX} ${SKY - 4}V${H}`} stroke="var(--ink)" strokeWidth="1.5" />}
            {lateIn && <path d={`M${lateX} ${SKY - 4}V${H}`} stroke="var(--amber)" strokeWidth="1.5" strokeDasharray="4 3" />}
            <g fontSize="11" fill="var(--ink)" textAnchor="middle">
              {planIn && <text x={planAt} y={12}>Planned {day(s.plannedEta)}</text>}
              {lateIn && <text x={lateAt} y={12} fill="var(--amber)" fontWeight="600">Late after {day(late!)}</text>}
            </g>
            <g style={{ transform: `translate(${bow - boxW}px, ${boxY}px)` }} className="scene-mark">
              <Hull paint={paint} w={boxW} h={14} />
              <text x="5" y="10.500" fontSize="11" fontWeight="600" fill={paint === 'risk' || paint === 'ok' ? 'var(--scene-letter)' : 'var(--bg)'} className="tnum">{s.plan.ref.split('-').pop()}</text>
            </g>
            <path d={`${line}V${H}H0Z`} fill="url(#wj-sea)" opacity=".88" />
            <path d={line} fill="none" stroke="var(--scene-line)" strokeWidth="1.5" />
            {/* over the water, which may stand higher than the box */}
            <text x={saidAt(bow - boxW)} y={boxY - 6} fontSize="11" fontWeight="600" fill="var(--ink)" stroke="var(--scene-halo)" strokeWidth="3" paintOrder="stroke" strokeLinejoin="round">{said}</text>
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
