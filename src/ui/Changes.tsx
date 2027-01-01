import { useMemo, useState } from 'react';
import { revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import type { ShipmentState } from '@/kernel/types';
import { MEASURE, OTHER_DEFINITIONS, VERDICT_TEXT, buildRows } from '@/kernel/metrics';
import { BASE_D, WEEK_D, filterFindings, headline, scan, type Finding, type FindingQueue } from '@/kernel/changes';
import { POOR, dataQuality, trust } from '@/kernel/dataquality';
import { PARTY } from '@/kernel/ref';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { Def } from './Explore';
import { useUi } from './Shell';

const D = 864e5;
const range = (m: string, x: { value: number; lo?: number; hi?: number }) => {
  const f = MEASURE[m].format;
  return x.lo != null && x.hi != null ? `${f(x.value)} (${f(x.lo)} to ${f(x.hi)})` : f(x.value);
};
const DIM_WORD: Record<string, string> = { client: 'Client', lane: 'Lane', carrier: 'Carrier', mode: 'Mode', origin: 'Origin', destination: 'Destination', carrierLane: 'Carrier on a lane' };

/** Analytics → What changed (#201): real changes over the last week, found without being asked. */
export function ChangesView({ f, ships, onExplain }: { f: Filter; ships: Map<string, ShipmentState>; onExplain: (measureId: string) => void }) {
  const k = useKernel();
  const ui = useUi();
  const [open, setOpen] = useState<string | null>(null);
  const [queue, setQueue] = useState<FindingQueue>('all');
  const now = k.now;
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const rows = useMemo(() => buildRows({ ...f, from: now - (WEEK_D + BASE_D) * D, to: now }, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf), [f, now, ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  const found = useMemo(() => scan(rows, now, { internal: true }), [rows, now]);
  const h = headline(found);
  const shown = filterFindings(found, queue);
  const sh = headline(shown);
  const dq = useMemo(() => dataQuality(ships.values(), now), [ships, now]);
  const sim = k.workspace === 'sandbox';
  const card = (x: Finding) => {
    const id = `${x.measure}|${x.dim}|${x.key}`;
    const m = MEASURE[x.measure];
    const ref = (sid: string) => ships.get(sid)?.plan.ref ?? sid;
    return (
      <li key={id} className="rounded-[4px] border border-line bg-raise p-3" data-testid="finding">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className={cx('font-medium', x.verdict === 'worse' ? 'text-red' : x.verdict === 'better' ? 'text-ok' : '')}>{VERDICT_TEXT[x.verdict][0].toUpperCase() + VERDICT_TEXT[x.verdict].slice(1)}</span>
          <span className="font-medium">
            {m.name}, {x.label}
          </span>
          <span className="text-[11.5px] text-muted">{x.dim ? DIM_WORD[x.dim] : 'Whole book'}</span>
          {x.internal && <span className="text-[11.5px] text-muted">· internal</span>}
          {x.estimate && <span className="text-[11.5px] text-muted">· an estimate</span>}
        </div>
        <div className="tnum mt-1">
          Last 7 days {range(x.measure, x.now)} on {x.now.n} shipments, against {range(x.measure, x.before)} on {x.before.n} in the 28 days before.
        </div>
        <div className="text-muted">That is {x.effect}.</div>
        {x.explainedBy && <div className="mt-1 text-[12px] text-muted">Explained by {x.explainedBy}: without those shipments there is no real change here.</div>}
        {(() => {
          const t = trust(x.all.map((sid) => ships.get(sid)).filter((s): s is ShipmentState => !!s), dq.carrier);
          return t.warn ? <div className="mt-1 text-[12px] text-amber">Rests mostly on data scoring under {POOR} ({t.poor.map((p) => PARTY[p]?.name ?? p).join(', ')}): check Data quality before acting on it.</div> : null;
        })()}
        <div className="mt-1.5 flex flex-wrap gap-2">
          <Btn kind="line" onClick={() => onExplain(x.measure)}>
            Explain {m.short.toLowerCase()}
          </Btn>
          <Btn onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id}>
            {open === id ? 'Hide shipments' : 'Shipments behind it'}
          </Btn>
        </div>
        {open === id && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {x.sids.map((sid) => (
              <button key={sid} className="mono rounded-[4px] border border-line px-1.5 py-0.5 text-[11.5px] hover:bg-hover" onClick={() => ui.select(sid)}>
                {ref(sid)}
              </button>
            ))}
          </div>
        )}
      </li>
    );
  };
  return (
    <div className="scroll-y h-full text-body" aria-label="What changed">
      <PageHead
        title={
          <>
            {h.worse.length + h.better.length ? `${h.worse.length} decline${h.worse.length === 1 ? '' : 's'} and ${h.better.length} improvement${h.better.length === 1 ? '' : 's'} this week` : found.length ? `${found.length} change${found.length === 1 ? '' : 's'} this week` : 'Nothing changed beyond chance this week'} <Def name={OTHER_DEFINITIONS.whatChanged.name} text={OTHER_DEFINITIONS.whatChanged.definition} />
          </>
        }
        sub={
          <>
            <Intro className="" more="Every measure that can be tested is checked, for the whole book and every client, lane, carrier, port and carrier on a lane, after allowing for how many slices were tested.">
              The last 7 days against the 28 before. Only changes too large to be chance are shown. {f.client || f.mode ? 'The client and mode filters above apply; the date range does not.' : 'The date range above does not apply.'}
            </Intro>
            {sim && <div className="text-small text-amber">Practice data: the shipments are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <div className="tnum flex flex-wrap gap-x-6 gap-y-1" data-testid="changes-summary">
        <span className={cx(h.worse.length > 0 && 'text-red')}>
          <b>{h.worse.length}</b> decline{h.worse.length === 1 ? '' : 's'}
        </span>
        <span className={cx(h.better.length > 0 && 'text-ok')}>
          <b>{h.better.length}</b> improvement{h.better.length === 1 ? '' : 's'}
        </span>
        {h.explained.length > 0 && <span className="text-muted">{h.explained.length} wider change{h.explained.length === 1 ? '' : 's'} explained by a narrower one</span>}
        <span className="text-muted">
          from {rows.filter((r) => r.deliveredAt >= now - WEEK_D * D).length} shipments delivered in the last 7 days
        </span>
      </div>
      {found.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1">
          {(
            [
              ['declines', 'Declines', 'Queue: declines this week'],
              ['improvements', 'Improvements', 'Queue: improvements this week'],
              ['other', 'Other changes', 'Queue: other changes this week'],
              ['explained', 'Explained', 'Queue: changes explained by a narrower one'],
              ['all', 'All changes', 'Queue: every change this week'],
            ] as const
          ).map(([v, label, aria]) => (
            <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted">
            {shown.length} of {found.length} shown
          </span>
        </div>
      )}
      {found.length === 0 ? (
        <div className="mt-3">
          <Empty title="Nothing changed beyond chance">No measure moved by more than chance alone would explain this week, for the book or any slice with at least 8 shipments on each side.</Empty>
        </div>
      ) : shown.length === 0 ? (
        <p className="mt-3 text-[12.5px] text-muted">No changes in this queue.</p>
      ) : (
        <>
          {sh.worse.length > 0 && <h2 className="mt-4 text-section font-semibold">Declines</h2>}
          <ul className="mt-1 max-w-[980px] space-y-2">{sh.worse.map(card)}</ul>
          {sh.better.length + sh.other.length > 0 && <h2 className="mt-4 text-section font-semibold">{queue === 'improvements' ? 'Improvements' : queue === 'other' ? 'Other changes' : 'Improvements and other changes'}</h2>}
          <ul className="mt-1 max-w-[980px] space-y-2">{[...sh.better, ...sh.other].map(card)}</ul>
          {sh.explained.length > 0 && <h2 className="mt-4 text-section font-semibold">Explained by a narrower change</h2>}
          <ul className="mt-1 max-w-[980px] space-y-2">{sh.explained.map(card)}</ul>
        </>
      )}
      </div>
    </div>
  );
}
