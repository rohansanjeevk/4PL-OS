import { useMemo, useState } from 'react';
import { measureShown, revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import type { ShipmentState } from '@/kernel/types';
import { CLIENT, LOC, PARTY } from '@/kernel/ref';
import { MEASURE, OTHER_DEFINITIONS, buildRows } from '@/kernel/metrics';
import { RANKABLE, filterRankings, rank, type PeerKind, type Ranking, type RankingQueue } from '@/kernel/peers';
import { cx, Empty, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { Def } from './Explore';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const place = (id: string) => LOC[id]?.name ?? id;
const lane = (k: string) => k.split('>').map(place).join(' → ');
const KINDS: [PeerKind, string][] = [
  ['lane', 'Lanes'],
  ['carrier', 'Carriers'],
  ['carrierLane', 'Carriers on each lane'],
  ['client', 'Clients'],
];
const name = (kind: PeerKind, key: string) => (kind === 'lane' ? lane(key) : kind === 'client' ? (CLIENT[key]?.short ?? key) : (PARTY[key]?.name ?? key));
const groupName = (r: Ranking) => (r.kind === 'carrierLane' ? `Carriers on ${lane(r.groupLabel)} (${r.group.split('|')[0]})` : r.groupLabel.charAt(0).toUpperCase() + r.groupLabel.slice(1));

/** Analytics → Peers (#207): each lane, carrier and client ranked among like-for-like peers, with a range. */
export function PeersView({ f, ships }: { f: Filter; ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const rows = useMemo(() => buildRows(f, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf), [f, ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  const [measure, setMeasure] = useState('onTime');
  const [kind, setKind] = useState<PeerKind>('carrier');
  const [carrier, setCarrier] = useState('');
  const [queue, setQueue] = useState<RankingQueue>('all');
  const m = MEASURE[measure];
  const all = useMemo(() => rank(rows, kind, measure), [rows, kind, measure]);
  const list = kind === 'carrierLane' && carrier ? all.filter((r) => r.key === carrier) : all;
  const queueOptions: readonly QueueOption<RankingQueue>[] = [
    ['bottom', 'Bottom quarter', 'Queue: rankings in the bottom quarter', filterRankings(list, 'bottom').length],
    ['middle', 'Middle half', 'Queue: rankings in the middle half', filterRankings(list, 'middle').length],
    ['top', 'Top quarter', 'Queue: rankings in the top quarter', filterRankings(list, 'top').length],
    ['all', 'All rankings', 'Queue: every peer ranking', filterRankings(list, 'all').length],
  ];
  const shown = queueShown(list, filterRankings(list, queue), queueOptions.map(([, , , count]) => count));
  const groups = useMemo(() => {
    const g = new Map<string, Ranking[]>();
    for (const r of shown) g.set(r.group, [...(g.get(r.group) ?? []), r]);
    return [...g.values()];
  }, [shown]);
  const carriers = [...new Set(all.map((r) => r.key))].sort((a, b) => name('carrier', a).localeCompare(name('carrier', b)));
  return (
    <div className="scroll-y h-full text-body" aria-label="Peers">
      <PageHead
        title={<>Rankings among peers <Def name={OTHER_DEFINITIONS.peerRank.name} text={OTHER_DEFINITIONS.peerRank.definition} /></>}
        sub={
          <>
            <div className="max-w-[90ch]">Where each lane, carrier and client stands against like-for-like peers: 100 is the best of its group and 0 the worst. The bar shows the range the percentile could fall in; few shipments give a wide one.</div>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the shipments are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className={input} value={measure} onChange={(e) => setMeasure(e.target.value)} aria-label="Measure">
          {RANKABLE.filter((id) => measureShown(k.teamKind, id)).map((id) => (
            <option key={id} value={id}>
              {MEASURE[id].name}
              {MEASURE[id].internal ? ' (internal)' : MEASURE[id].estimate ? ' (an estimate)' : ''}
            </option>
          ))}
        </select>
        {KINDS.map(([id, l]) => (
          <button key={id} className={cx('rounded-[4px] px-2 py-1', kind === id ? 'bg-ink text-raise' : 'hover:bg-hover')} onClick={() => setKind(id)}>
            {l}
          </button>
        ))}
        {kind === 'carrierLane' && (
          <select className={input} value={carrier} onChange={(e) => setCarrier(e.target.value)} aria-label="One carrier">
            <option value="">Every carrier</option>
            {carriers.map((c) => (
              <option key={c} value={c}>
                {name('carrier', c)}
              </option>
            ))}
          </select>
        )}
      </div>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={list.length} shown={shown.length} groupLabel="Peers queue" countTestId="peers-queue-count" className="mt-2" />
      {!!list.length && !shown.length && <p className="mt-1 text-[12px] text-muted">No rankings in this queue.</p>}
      {groups.length === 0 ? (
        list.length ? null : (
        <div className="mt-3">
          <Empty title="No peer groups to rank">A group needs at least 3 peers with a value in the period chosen.</Empty>
        </div>
        )
      ) : (
        groups.map((g) => (
          <div key={g[0].group} className="scroll-x mt-4 max-w-[1000px]">
          <table className="w-full min-w-[780px] table-fixed" aria-label={groupName(g[0])}>
            <caption className="pb-1 text-left font-semibold">
              {groupName(g[0])} <span className="font-normal text-muted">· {g[0].peers + 1} in the group</span>
            </caption>
            <colgroup>
              <col />
              <col className="w-[90px]" />
              <col className="w-[120px]" />
              <col className="w-[400px]" />
            </colgroup>
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">{kind === 'lane' ? 'Lane' : kind === 'client' ? 'Client' : 'Carrier'}</th>
                <th className="text-right font-medium">Shipments</th>
                <th className="text-right font-medium">{m.name}</th>
                <th className="pl-6 font-medium">Percentile among peers (range)</th>
              </tr>
            </thead>
            <tbody>
              {g.map((r) => (
                <tr key={r.key} className="tnum border-b border-line2">
                  <td className="py-1.5">{name(kind, r.key)}</td>
                  <td className="text-right text-muted">{r.n}</td>
                  <td className="text-right">{m.format(r.value)}</td>
                  <td className="pl-6">
                    <div className="flex items-center gap-3">
                      <svg width={220} height={14} role="img" aria-label={`${Math.round(r.pct)} (${Math.round(r.lo)} to ${Math.round(r.hi)})`}>
                        <title>{`${name(kind, r.key)}: percentile ${Math.round(r.pct)}, range ${Math.round(r.lo)} to ${Math.round(r.hi)}, ${r.n} shipments`}</title>
                        <line x1={4} x2={216} y1={7} y2={7} stroke="currentColor" className="text-line" />
                        <line x1={4 + r.lo * 2.12} x2={4 + r.hi * 2.12} y1={7} y2={7} stroke="#257de0" strokeOpacity={0.35} strokeWidth={6} strokeLinecap="round" />
                        <circle cx={4 + r.pct * 2.12} cy={7} r={4} fill="#257de0" stroke="var(--raise, #fff)" strokeWidth={2} />
                      </svg>
                      <span>
                        {Math.round(r.pct)} <span className="text-muted">({Math.round(r.lo)} to {Math.round(r.hi)})</span>
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ))
      )}
      </div>
    </div>
  );
}
