import { useEffect, useMemo, useState } from 'react';
import { measureShown, revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import type { ShipmentState } from '@/kernel/types';
import { CLIENT } from '@/kernel/ref';
import { DIMENSION, MEASURE, OTHER_DEFINITIONS, buildRows } from '@/kernel/metrics';
import { HISTORY_W, FC_MEASURES, leanText } from '@/kernel/mforecast';
import { targetFor } from '@/kernel/slabudget';
import { filterTargets, newRisks, projectMTargets, tKey, views, type Standing, type TargetDim, type TargetQueue } from '@/kernel/mtargets';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { Def } from './Explore';

const D = 864e5;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const TONE: Record<Standing, string> = { likely: 'text-ok', uncertain: 'text-amber', unlikely: 'text-red', unknown: 'text-muted' };
const WORD: Record<Standing, string> = { likely: 'Likely to be met', uncertain: 'Uncertain', unlikely: 'Unlikely to be met', unknown: 'Not enough weeks to tell' };
const DIMS: { id: TargetDim; label: string }[] = [
  { id: 'all', label: 'All shipments' },
  { id: 'client', label: 'A client' },
  { id: 'lane', label: 'A lane' },
  { id: 'carrier', label: 'A carrier' },
];

/** Analytics → Targets (#205): a target on any measure, and whether it will be met. */
export function TargetsView({ f, ships }: { f: Filter; ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const now = k.now;
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const rows = useMemo(() => buildRows({ ...f, from: now - (HISTORY_W + 1) * 7 * D, to: now }, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf), [f, now, ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  const p = useMemo(() => projectMTargets(k.events), [k.events]);
  const clients = useMemo(() => [...new Set(rows.map((r) => r.s.plan.clientId))].map((c) => ({ clientId: c, ...targetFor(c, k.targets) })), [rows, k.targets]);
  // a target on revenue or margin set while practising as a 4PL is not listed to a shipper team (#494)
  const list = useMemo(() => views(rows, new Map([...p.targets].filter(([, t]) => measureShown(k.teamKind, t.measure))), clients.map((c) => ({ clientId: c.clientId, value: c.value, source: c.source })), now), [rows, p.targets, clients, now, k.teamKind]);
  const admin = k.can('MEASURE_TARGET_SET');
  const [form, setForm] = useState<{ measure: string; dim: TargetDim; key: string; value: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [queue, setQueue] = useState<TargetQueue>('all');
  // a target that has turned unlikely is recorded as at risk, once per target per week, for the alert channels
  useEffect(() => {
    if (!k.canWrite) return;
    for (const e of newRisks(list, p.risks, now)) void k.record(e, 'target', `${tKey(e as never)}:${(e as { week: number }).week}`);
  }, [list, p.risks, now, k.canWrite]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = (dim: TargetDim) => (dim === 'all' ? [] : [...new Set(rows.map((r) => DIMENSION[dim].key(r)))].map((key) => ({ key, label: DIMENSION[dim].label(key) })).sort((a, b) => a.label.localeCompare(b.label)));
  const fmt = (m: string, v: number) => MEASURE[m].format(v);
  const save = async () => {
    if (!form) return;
    const m = MEASURE[form.measure];
    const raw = Number(form.value);
    const value = m.kind === 'rate' ? raw / 100 : raw;
    if (!Number.isFinite(raw) || (m.kind === 'rate' && (value <= 0 || value > 1)) || (form.dim !== 'all' && !form.key)) return setMsg({ ok: false, t: 'Choose what the target is for and give a value (a share between 1 and 100%).' });
    await k.record({ type: 'MEASURE_TARGET_SET', target: { measure: form.measure, dim: form.dim, key: form.dim === 'all' ? '' : form.key, value } }, 'target', `${form.measure}|${form.dim}|${form.key}:${Date.now()}`);
    setForm(null);
    setMsg({ ok: true, t: 'Target saved.' });
  };
  const sim = k.workspace === 'sandbox';
  const counts = { unlikely: filterTargets(list, 'unlikely').length, uncertain: filterTargets(list, 'uncertain').length };
  const queueOptions: readonly QueueOption<TargetQueue>[] = [
    ['attention', 'Needs attention', 'Queue: targets needing attention', filterTargets(list, 'attention').length],
    ['unlikely', 'Unlikely to be met', 'Queue: targets unlikely to be met', counts.unlikely],
    ['uncertain', 'Uncertain', 'Queue: uncertain targets', counts.uncertain],
    ['likely', 'Likely to be met', 'Queue: targets likely to be met', filterTargets(list, 'likely').length],
    ['unknown', 'Not enough weeks to tell', 'Queue: targets with not enough weeks to tell', filterTargets(list, 'unknown').length],
    ['all', 'All targets', 'Queue: every target', list.length],
  ];
  const shown = queueShown(list, filterTargets(list, queue), queueOptions.map((o) => o[3]));
  return (
    <div className="scroll-y h-full text-body" aria-label="Targets">
      <PageHead
        title={
          <>
            {counts.unlikely ? `${counts.unlikely} target${counts.unlikely === 1 ? '' : 's'} unlikely to be met` : !list.length ? 'No targets set' : list.some((x) => x.standing !== 'unknown') ? 'No target looks unlikely to be met' : 'Too few weeks to judge the targets yet'} <Def name={OTHER_DEFINITIONS.measureTarget.name} text={OTHER_DEFINITIONS.measureTarget.definition} />
          </>
        }
        sub={
          <>
            <Intro className="" more="A target can be on any measure, for the book or a client, lane or carrier. Clients’ on-time targets are the ones on the SLA budget or in their contracts. A target that turns unlikely is recorded as at risk for the alert channels.">
              Whether the forecast for the next 4 weeks says each target will be met. Nothing is sent from here.
            </Intro>
            {sim && <div className="text-small text-amber">Practice data: the shipments are simulated.</div>}
          </>
        }
      >
        {!form && (
          <Btn kind="line" disabled={!admin} title={admin ? undefined : 'Only an admin sets targets'} onClick={() => setForm({ measure: 'onTime', dim: 'carrier', key: '', value: '90' })}>
            Add a target
          </Btn>
        )}
      </PageHead>
      <div className="px-5 py-4">
      {msg && <div className={cx('mb-2', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      <div className="tnum flex flex-wrap items-center gap-x-6 gap-y-2" data-testid="targets-summary">
        <span className={cx(counts.unlikely > 0 && 'text-red')}>
          <b>{counts.unlikely}</b> unlikely to be met
        </span>
        <span className={cx(counts.uncertain > 0 && 'text-amber')}>
          <b>{counts.uncertain}</b> uncertain
        </span>
        <span className="text-muted">{list.length} targets</span>
      </div>
      {form && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-[4px] border border-line bg-raise p-3" aria-label="New target">
          <select className={input} value={form.measure} onChange={(e) => setForm({ ...form, measure: e.target.value })} aria-label="Target measure">
            {FC_MEASURES.filter((id) => MEASURE[id].better && measureShown(k.teamKind, id)).map((id) => (
              <option key={id} value={id}>
                {MEASURE[id].name}
              </option>
            ))}
          </select>
          <select className={input} value={form.dim} onChange={(e) => setForm({ ...form, dim: e.target.value as TargetDim, key: '' })} aria-label="Target for">
            {DIMS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
          {form.dim !== 'all' && (
            <select className={input} value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} aria-label="Which one">
              <option value="">Choose…</option>
              {keys(form.dim).map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
          )}
          <span>{MEASURE[form.measure].better === 'high' ? 'at least' : 'at most'}</span>
          <input className={cx(input, 'w-[80px]')} inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} aria-label="Target value" />
          <span className="text-muted">{MEASURE[form.measure].kind === 'rate' ? '%' : MEASURE[form.measure].unit}</span>
          <Btn kind="solid" onClick={save}>
            Save
          </Btn>
          <Btn onClick={() => setForm(null)}>Cancel</Btn>
        </div>
      )}
      {list.length === 0 ? (
        <div className="mt-3">
          <Empty title="No targets yet">Add a target on any measure; clients’ on-time targets appear here once they have shipments.</Empty>
        </div>
      ) : (
        <>
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={list.length} shown={shown.length} groupLabel="Target queue" countTestId="targets-queue-count" className="mt-3" />
        {!shown.length && <p className="mt-2 text-muted">No targets in this queue.</p>}
        <div className="overflow-x-auto">
        <table className="mt-3 w-full max-w-[1200px]" aria-label="Target list">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1 font-medium">Measure</th>
              <th className="font-medium">For</th>
              <th className="text-right font-medium">Target</th>
              <th className="text-right font-medium">Last 4 weeks</th>
              <th className="text-right font-medium">Next 4 weeks (range)</th>
              <th className="pl-4 font-medium">Standing</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => (
              <tr key={tKey(x)} className="tnum border-b border-line2">
                <td className="py-1.5">
                  {MEASURE[x.measure].name}
                  {MEASURE[x.measure].internal ? <span className="text-[11.5px] text-muted"> internal</span> : MEASURE[x.measure].estimate ? <span className="text-[11.5px] text-muted"> an estimate</span> : null}
                </td>
                <td>
                  {x.dim === 'client' ? (CLIENT[x.key]?.short ?? x.label) : x.label}
                  <div className="text-[11.5px] text-muted">{x.source}</div>
                </td>
                <td className="text-right">
                  {MEASURE[x.measure].better === 'high' ? '≥ ' : '≤ '}
                  {fmt(x.measure, x.value)}
                </td>
                <td className="text-right">{x.last4 != null ? fmt(x.measure, x.last4) : '—'}</td>
                <td className="text-right">{x.ahead ? `${fmt(x.measure, x.ahead.mid)} (${fmt(x.measure, x.ahead.lo)} to ${fmt(x.measure, x.ahead.hi)})` : '—'}{x.fc && leanText(x.fc) && <div className="text-small text-amber">{leanText(x.fc)}</div>}</td>
                <td className={cx('pl-4 font-medium', TONE[x.standing])}>
                  {WORD[x.standing]}
                  {(p.risks.get(tKey(x)) ?? []).length > 0 && x.standing === 'unlikely' && <div className="text-[11.5px] font-normal text-muted">recorded as at risk</div>}
                </td>
                <td className="text-right">
                  {x.source === 'set here' && (
                    <button className="text-muted hover:text-ink disabled:opacity-40" disabled={!admin} onClick={() => k.record({ type: 'MEASURE_TARGET_REMOVED', measure: x.measure, dim: x.dim, key: x.key }, 'target', `rm:${tKey(x)}:${Date.now()}`)}>
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        </>
      )}
      </div>
    </div>
  );
}
