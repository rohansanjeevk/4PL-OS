// Analytics → Compare providers (#500): a team's own providers side by side, lane by lane, on the same measures from
// the log, each with its range and the shipments behind it, ranked among the providers on the lane; providers with
// too few shipments marked and not ranked; their own reported figures beside, never mixed. For the team itself:
// never shown in the client portal, so a 4PL's client cannot compare that 4PL with others through it.
import { useMemo, useState } from 'react';
import { revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import type { ShipmentState } from '@/kernel/types';
import { LOC, MODE_LABEL, PARTY } from '@/kernel/ref';
import { MEASURE, buildRows } from '@/kernel/metrics';
import { projectReported } from '@/kernel/sheets';
import { COMPARE_MEASURES, THIN_N, compareProviders, type ProviderCell } from '@/kernel/providercompare';
import { MIN_PEERS } from '@/kernel/peers';
import { Empty, Intro } from './bits';

const place = (id: string) => LOC[id]?.name ?? id;
const LANES_SHOWN = 12;

function Figure({ m, c }: { m: (typeof COMPARE_MEASURES)[number]; c: ProviderCell }) {
  const def = MEASURE[m];
  if (c.value == null) return <span className="text-muted">—</span>;
  return (
    <span>
      {def.format(c.value)}
      {c.lo != null && c.hi != null && (
        <span className="text-muted">
          {' '}
          ({def.format(c.lo)} to {def.format(c.hi)})
        </span>
      )}
      {c.pct != null && (
        <span className="block text-[11px] text-muted" title={`Percentile among the providers on this lane, 100 the best; range ${Math.round(c.pctLo ?? 0)} to ${Math.round(c.pctHi ?? 0)}`}>
          rank {Math.round(c.pct)} ({Math.round(c.pctLo ?? 0)} to {Math.round(c.pctHi ?? 0)})
        </span>
      )}
    </span>
  );
}

export function ProviderCompareView({ f, ships }: { f: Filter; ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const rows = useMemo(() => buildRows(f, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf), [f, ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  const reported = useMemo(() => projectReported(k.events), [k.events]);
  const lanes = useMemo(() => compareProviders(rows, reported), [rows, reported]);
  const [all, setAll] = useState(false);
  const shown = all ? lanes : lanes.slice(0, LANES_SHOWN);
  return (
    <div className="scroll-y h-full px-4 py-3 text-[12.5px]" aria-label="Compare providers" data-testid="provider-compare">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-[14px] font-semibold">Compare providers</h2>
        {k.workspace === 'sandbox' && <span className="text-[12px] text-amber">Practice data: the shipments are simulated.</span>}
      </div>
      <Intro className="mt-1 max-w-[980px] text-muted" more={<>The rank is the percentile among the providers on the lane (100 the best). A provider with fewer than {THIN_N} delivered shipments on a lane is shown but not ranked, and a lane needs {MIN_PEERS} ranked providers before any is ranked. Figures the providers report themselves sit in the last column and are never mixed into the measured ones.</>}>
        Your providers on the same lane and mode, side by side, on figures measured from the log, each with its range and the shipments behind it. Emissions are estimates from indicative factors per mode.
      </Intro>
      {!lanes.length ? (
        <div className="mt-3">
          <Empty title="No lane with two providers yet">A lane appears here once two or more providers have delivered on it in the period chosen.</Empty>
        </div>
      ) : (
        shown.map((l) => (
          <table key={`${l.mode}|${l.from}|${l.to}`} className="mt-4 w-full max-w-[1200px]" aria-label={`${place(l.from)} to ${place(l.to)}, ${l.mode}`}>
            <caption className="pb-1 text-left font-semibold">
              {place(l.from)} → {place(l.to)} <span className="font-normal text-muted">· {MODE_LABEL[l.mode as keyof typeof MODE_LABEL] ?? l.mode} · {l.rows.length} providers{l.ranked < MIN_PEERS ? ', too few to rank' : `, ${l.ranked} ranked`}</span>
            </caption>
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">Provider</th>
                <th className="text-right font-medium">Shipments</th>
                {COMPARE_MEASURES.map((m) => (
                  <th key={m} className="pl-3 text-right font-medium">
                    {MEASURE[m].name}
                    {MEASURE[m].internal ? ' (internal)' : MEASURE[m].estimate ? ' (estimate)' : ''}
                  </th>
                ))}
                <th className="pl-3 font-medium">They report</th>
              </tr>
            </thead>
            <tbody>
              {l.rows.map((r) => (
                <tr key={r.carrier} className="tnum border-b border-line2 align-top" data-thin={r.thin ? 'yes' : undefined}>
                  <td className="py-1.5">
                    {PARTY[r.carrier]?.name ?? r.carrier}
                    {r.thin && <span className="block text-[11px] text-amber">Too few shipments to rank</span>}
                  </td>
                  <td className="text-right text-muted">{r.n}</td>
                  {COMPARE_MEASURES.map((m) => (
                    <td key={m} className="pl-3 text-right">
                      <Figure m={m} c={r.cells[m]} />
                    </td>
                  ))}
                  <td className="pl-3 text-[12px]">
                    {r.reported ? (
                      <span title={`From ${r.reported.source}`}>
                        {[r.reported.onTimePct != null ? `on time ${r.reported.onTimePct}%` : '', r.reported.invoicePct != null ? `invoices right ${r.reported.invoicePct}%` : '', r.reported.shipments != null ? `${r.reported.shipments} shipments` : ''].filter(Boolean).join(', ')}
                      </span>
                    ) : (
                      <span className="text-muted">Nothing imported</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ))
      )}
      {lanes.length > LANES_SHOWN && (
        <button type="button" className="mt-3 text-[12px] underline" onClick={() => setAll(!all)}>
          {all ? `Show the busiest ${LANES_SHOWN} lanes` : `Show all ${lanes.length} lanes`}
        </button>
      )}
    </div>
  );
}
