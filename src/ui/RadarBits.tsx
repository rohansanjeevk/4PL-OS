import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOCATIONS, LOC } from '@/kernel/ref';
import type { Incident } from '@/kernel/radar';
import type { Shock } from '@/kernel/world';
import { Btn, cx } from './bits';
import { day } from './format';
import { DOT_SHAPE, markPath } from './markshape';

export const sevTone = (s: Incident['severity']) => (s === 'critical' ? 'text-red' : s === 'high' ? 'text-amber' : 'text-muted');
export const sevDot = (s: Incident['severity']) => (s === 'critical' ? `bg-red ${DOT_SHAPE.diamond}` : s === 'high' ? 'bg-amber' : 'bg-faint');

/** the last 30 days of "hours over normal" as a tiny line with the alert threshold */
export function Spark({ inc, w = 96, h = 26 }: { inc: Incident; w?: number; h?: number }) {
  if (inc.series.length < 2) return null;
  const hi = Math.max(inc.thresholdH * 1.3, ...inc.series.map((p) => p.h));
  const lo = Math.min(0, ...inc.series.map((p) => p.h));
  const X = (i: number) => (i / (inc.series.length - 1)) * (w - 2) + 1;
  const Y = (v: number) => h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4);
  const critical = inc.severity === 'critical';
  const colour = critical ? 'var(--red)' : 'var(--amber)';
  // the line ends in the severity's own shape, kept inside the frame
  const last = inc.series.length - 1;
  const end = `translate(${Math.min(w - 4.5, X(last))} ${Math.max(4.5, Math.min(h - 4.5, Y(inc.series[last].h)))})`;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="shrink-0">
      <line x1="0" x2={w} y1={Y(inc.thresholdH)} y2={Y(inc.thresholdH)} stroke="var(--axis)" strokeDasharray="2 2" />
      <polyline fill="none" stroke={colour} strokeWidth="1.6" strokeLinejoin="round" points={inc.series.map((p, i) => `${X(i)},${Y(p.h)}`).join(' ')} />
      {critical ? <path data-end="diamond" d={markPath('diamond', 2.9)} transform={end} fill={colour} /> : <circle data-end="circle" r={2.6} transform={end} fill={colour} />}
    </svg>
  );
}

export function incidentFacts(inc: Incident, nameOfClient: (id: string) => string): string {
  const win = inc.kind === 'carrier' ? 'over the last 30 days' : `for arrivals between ${day(inc.windowFrom)} and ${day(inc.windowTo)}`;
  return [
    `Incident: ${inc.title}. Severity ${inc.severity}.`,
    `Evidence: ${inc.n} shipments observed ${win}, running ${inc.excessH} hours over normal (normal is ${inc.normalH} hours of added delay at this step). ${inc.nEst} of those are carriers' revised estimates; ${inc.nSilent} are overdue with nothing reported.`,
    `First seen about ${day(inc.startedAt)}.`,
    `Our exposure: ${inc.affected.length} tracked shipments heading into it for clients ${inc.clients.map(nameOfClient).join(', ') || 'none'}. ${inc.unadvised} have had no revised estimate from their carrier. ${inc.newlyLate} are on time today but would be delivered late.`,
    ...inc.affected.slice(0, 8).map((a) => `- ${a.ref} (${nameOfClient(a.clientId)}${a.premium ? ', premium SLA' : ''}): reaches it ${day(a.dueAt)}, expected extra ${a.addH} h, carrier ${a.advised ? 'has advised' : 'has not advised'}${a.willGoLate ? ', would go late' : a.alreadyLate ? ', already late' : ''}.`),
  ].join('\n');
}

const KINDS: { kind: Shock['kind']; label: string; places: string[]; mag: number; days: number }[] = [
  { kind: 'Port strike', label: 'Port strike', places: ['NLRTM', 'INNSA', 'INMUN', 'INMAA'], mag: 110, days: 5 },
  { kind: 'Typhoon / storm', label: 'Storm closes a port', places: ['INNSA', 'INMAA', 'INMUN', 'NLRTM'], mag: 60, days: 3 },
  { kind: 'Customs system outage', label: 'Customs system outage', places: ['INNSA', 'NLRTM', 'FRA', 'JFK', 'INMUN', 'INMAA'], mag: 60, days: 3 },
  { kind: 'Airport capacity crunch', label: 'Air capacity crunch', places: ['MAA', 'BOM'], mag: 1, days: 4 },
];

/** Simulator control: make something go wrong in the world and watch the OS find it. */
export function SimTrigger({ compact }: { compact?: boolean }) {
  const k = useKernel();
  const [ki, setKi] = useState(0);
  const [loc, setLoc] = useState(KINDS[0].places[0]);
  const [days, setDays] = useState(KINDS[0].days);
  const [busy, setBusy] = useState(false);
  const active = k.overlays.filter((o) => o.end > k.now);
  const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px] text-ink';
  const K = KINDS[ki];
  if (!k.canSimulate) return null; // only the sandbox has a simulated world to disturb
  return (
    <div className={cx('space-y-2', compact ? '' : 'rounded-[5px] border border-line bg-panel p-3')}>
      <div>
        <div className="text-[13px] font-semibold">Trigger a disruption in the simulator</div>
        <div className="text-[12px] text-muted">It hits the simulated world from now. Nothing announces it: the radar has to find it from what carriers and the network report over the following minutes and hours.</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          className={sel}
          value={ki}
          aria-label="Kind of disruption"
          onChange={(e) => {
            const i = Number(e.target.value);
            setKi(i);
            setLoc(KINDS[i].places[0]);
            setDays(KINDS[i].days);
          }}
        >
          {KINDS.map((x, i) => (
            <option key={x.kind} value={i}>
              {x.label}
            </option>
          ))}
        </select>
        <select className={sel} value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="Place">
          {K.places.map((p) => (
            <option key={p} value={p}>
              {LOC[p]?.name ?? p}
            </option>
          ))}
        </select>
        <select className={sel} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Duration">
          {[2, 3, 5, 8].map((d) => (
            <option key={d} value={d}>
              {d} days
            </option>
          ))}
        </select>
        <Btn
          kind="solid"
          disabled={busy || !k.canWrite}
          onClick={async () => {
            setBusy(true);
            try {
              await k.triggerWorldEvent(K.kind, loc, days, K.mag);
            } finally {
              setBusy(false);
            }
          }}
        >
          Trigger
        </Btn>
      </div>
      {active.length > 0 && (
        <ul className="space-y-1 text-[12.5px]">
          {active.map((o) => (
            <li key={o.id} className="flex items-center gap-2">
              <i className="inline-block h-2 w-2 rounded-full" style={{ background: '#b87bf5' }} />
              <span className="min-w-0 flex-1">
                {o.kind} at {LOC[o.loc]?.name ?? o.loc}, triggered {day(o.createdAt)}, runs to {day(o.end)}
              </span>
              <button className="text-ai underline disabled:opacity-40" disabled={!k.canWrite} onClick={() => k.endWorldEvent(o.id)}>
                End it now
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const PLACES = LOCATIONS;
