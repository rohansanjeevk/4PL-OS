import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { filterOpportunities, findOpportunities, MIN_N, type Kind, type Opportunity, type OpportunityQueue } from '@/kernel/opportunity';
import { findConsolidations } from '@/kernel/consolidate';
import { CLIENT, LOC } from '@/kernel/ref';
import { fmtKg } from '@/kernel/carbon';
import type { Filter } from '@/kernel/analytics';
import { useUi } from './Shell';
import { Btn, cx, Empty, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';
import { useAgreed } from './useAgreed';

const inr = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const KIND: Record<Kind, string> = { carrier: 'Carrier on a lane', mode: 'Mode', port: 'Port', consolidate: 'Consolidation' };
const RISK: Record<Opportunity['riskLevel'], { text: string; cls: string }> = {
  lower: { text: 'Service likely better', cls: 'text-ok' },
  'possibly lower': { text: 'Service possibly better', cls: 'text-muted' },
  similar: { text: 'Service about the same', cls: 'text-muted' },
  'possibly higher': { text: 'Service possibly worse', cls: 'text-amber' },
  higher: { text: 'Service likely worse', cls: 'text-amber' },
  unknown: { text: 'Service unknown', cls: 'text-amber' },
};

/** Opportunity finder: savings ranked by INR or CO2e, each with its service risk, assumption and evidence. */
export function OpportunitiesView({ f }: { f: Filter }) {
  const k = useKernel();
  const ui = useUi();
  const [by, setBy] = useState<'inr' | 'co2'>('inr');
  const [kind, setKind] = useState<Kind | ''>('');
  const [queue, setQueue] = useState<OpportunityQueue>('all');
  const agreed = useAgreed();
  const list = useMemo(() => {
    const history = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    const delivered = history.filter((s) => s.actualDelivery != null && s.actualDelivery >= f.from && s.actualDelivery < f.to && (!f.client || s.plan.clientId === f.client) && (!f.mode || s.modes.includes(f.mode)));
    const requiredBy = new Map<string, number>();
    for (const l of k.loads.values()) if (l.shipmentId) requiredBy.set(l.shipmentId, Math.min(...l.orderIds.map((id) => k.orders.get(id)?.requiredAt ?? Infinity)));
    const consolidations = findConsolidations(k.orders.values(), k.cards, Date.now(), agreed)
      .filter((c) => !f.client || c.clientId === f.client)
      .map((c) => ({ key: c.key, savingInr: c.savingInr, co2SavedKg: c.co2SavedKg, members: c.members, laneLabel: `${LOC[c.origin]?.name} → ${LOC[c.destination]?.name} (${CLIENT[c.clientId]?.short})`, risk: c.left.length ? `${c.left.length} order${c.left.length === 1 ? '' : 's'} on the lane would miss their date by waiting and are left out; the rest wait up to ${Math.round(Math.max(...c.members.map((m) => m.waitH)))} h.` : `The orders wait up to ${Math.round(Math.max(...c.members.map((m) => m.waitH)))} h and all still meet their required dates.` }));
    return findOpportunities({ delivered, history, cards: k.rateCards, loads: k.loads, contractFor: k.contractFor, requiredBy, consolidations });
  }, [k.archived, k.shipments, k.loads, k.orders, k.cards, k.rateCards, k.contractFor, f, agreed]);
  const ofKind = list.filter((o) => !kind || o.kind === kind);
  const queueOptions: readonly QueueOption<OpportunityQueue>[] = [
    ['not-worse', 'Service not worse', 'Queue: savings where service is not worse', filterOpportunities(ofKind, 'not-worse').length],
    ['possibly-worse', 'Service possibly worse', 'Queue: savings where service is possibly worse', filterOpportunities(ofKind, 'possibly-worse').length],
    ['unknown', 'Service unknown', 'Queue: savings where service is unknown', filterOpportunities(ofKind, 'unknown').length],
    ['all', 'All', 'Queue: every saving', ofKind.length],
  ];
  const shown = [...queueShown(ofKind, filterOpportunities(ofKind, queue), queueOptions.map((o) => o[3]))].sort((a, b) => (by === 'inr' ? b.savingInr - a.savingInr : b.co2SavedKg - a.co2SavedKg));
  if (!k.rateCards.size) return <Empty title="No rate cards yet">Opportunities are priced from contract rate cards. Load or publish rate cards in Freight audit first.</Empty>;
  return (
    <div className="scroll-y h-full">
      <PageHead
        title={`${list.length ? `${list.length} way${list.length === 1 ? '' : 's'} to save` : 'No saving found'}, ${day(f.from)} to ${day(f.to)}`}
        sub={<div className="max-w-[90ch]">Each saving is an estimate over the period&apos;s shipments, with its own assumption; they overlap, so they are not added up. Nothing is changed from here.{k.workspace === 'sandbox' ? ' Practice data.' : ''}</div>}
      >
        <select className="h-11 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px] sm:h-7" value={kind} onChange={(e) => setKind(e.target.value as Kind | '')} aria-label="Kind">
          <option value="">All kinds</option>
          {(Object.keys(KIND) as Kind[]).map((x) => (
            <option key={x} value={x}>
              {KIND[x]}
            </option>
          ))}
        </select>
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line" role="group" aria-label="Rank by">
          {(
            [
              ['inr', 'By INR'],
              ['co2', 'By CO2e'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} onClick={() => setBy(v)} className={cx('h-11 px-2 text-[12px] sm:h-[26px]', by === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {l}
            </button>
          ))}
        </div>
      </PageHead>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={ofKind.length} shown={shown.length} groupLabel="Service-risk queue" className="px-5 py-2" />
      {!shown.length ? (
        ofKind.length ? (
          <Empty title="Nothing in this queue">No saving of this kind has that service risk in this range and scope. Choose another queue to see the rest.</Empty>
        ) : (
          <Empty title="Nothing worth flagging">No saving was found in this range and scope. A carrier comparison needs at least {MIN_N} priced legs on the lane; a mode shift needs orders with required dates.</Empty>
        )
      ) : (
        <ul className="divide-y divide-line" aria-label="Opportunities">
          {shown.map((o, i) => (
            <li key={o.key} className="bg-bg px-5 py-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="tnum w-6 text-[12px] text-faint">{i + 1}</span>
                <span className="text-[11.5px] text-muted">{KIND[o.kind]}</span>
                <span className="text-[13px] font-medium">{o.title}</span>
                <span className="tnum ml-auto text-[13px] font-semibold">{inr(o.savingInr)}</span>
                <span className="tnum w-[110px] text-right text-[12.5px] text-muted">{o.co2SavedKg > 0 ? `${fmtKg(o.co2SavedKg)} CO2e` : o.co2SavedKg < 0 ? `${fmtKg(-o.co2SavedKg)} more CO2e` : 'CO2e not compared'}</span>
              </div>
              <div className="mt-1 grid gap-x-6 gap-y-0.5 pl-9 text-[12.5px] md:grid-cols-2">
                <p>
                  <span className={cx('font-medium', RISK[o.riskLevel].cls)}>{RISK[o.riskLevel].text}.</span> {o.risk}
                </p>
                <p className="text-muted">Assumes: {o.assumption}</p>
              </div>
              {o.evidence.length > 0 && (
                <div className="mt-1 pl-9">
                  <Btn
                    onClick={() => {
                      ui.setShipFilter({ ids: o.evidence.join(','), idsLabel: o.title.slice(0, 40) });
                      ui.go('shipments');
                    }}
                  >
                    Open the {o.evidence.length} shipments behind it
                  </Btn>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
