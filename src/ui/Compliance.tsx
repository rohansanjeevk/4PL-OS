import { useMemo, useState } from 'react';
import { useKernel, type KernelApi } from '@/kernel/kernel';
import { landedCost } from '@/kernel/landed';
import { conv } from '@/kernel/audit';
import { sources } from '@/kernel/sources';
import { dutyTable } from '@/kernel/tariff';
import { tariffBook } from '@/kernel/tariff';
import { complianceOf, filterComplianceRows, projectClearances, type Clearances, type ComplianceQueue, type ShipCompliance } from '@/kernel/compliance';
import type { ShipmentState } from '@/kernel/types';
import { CLIENT } from '@/kernel/ref';
import { useUi } from './Shell';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';

function check(k: KernelApi, s: ShipmentState, cleared: Clearances, now: number): ShipCompliance {
  const docs = k.docs.get(s.id) ?? [];
  const live = k.workspace === 'live';
  const legInr = (seq: number) => {
    const lc = k.contractFor(s.id, seq);
    return lc.source === 'none' ? null : lc.expected.reduce((a, x) => a + conv(x.amount, x.ccy, 'INR'), 0);
  };
  const table = dutyTable({ events: k.events, live });
  const claims = [...(tariffBook(k.events, live).claims.get(s.id) ?? [])];
  return complianceOf(s, docs, landedCost(s, docs, legInr, table, { live, claims, at: k.now }), table, sources.denied, cleared, now, { live });
}

/** Trade compliance on one shipment (#125): screening, origin and duty, Indian road papers. */
export function CompliancePanel({ s }: { s: ShipmentState }) {
  const k = useKernel();
  const cleared = useMemo(() => projectClearances(k.events), [k.events]);
  const c = check(k, s, cleared, Date.now());
  const [why, setWhy] = useState<Record<string, string>>({});
  const admin = k.can('COMPLIANCE_CLEARED');
  const sc = c.screening;
  return (
    <section aria-label="Trade compliance" className={cx('rounded-[5px] border px-3 py-2', c.held ? 'border-red' : 'border-line')}>
      <h3 className="text-[12.5px] font-semibold">
        Trade compliance {c.held && <span className="ml-1 font-normal text-red">On hold: a possible denied-party match needs a decision</span>}
      </h3>
      <div className="mt-1 text-[12.5px]">
        {sc.state === 'no list' ? (
          <span className="text-muted">Not screened: no denied-party list is connected for live shipments.</span>
        ) : (
          <>
            <span className={sc.state === 'clear' || sc.state === 'cleared' ? 'text-ok' : 'text-red'}>{sc.state === 'clear' ? 'No match.' : sc.state === 'cleared' ? 'Matches cleared.' : `${sc.hits.filter((h) => !h.cleared).length} possible match to judge.`}</span>{' '}
            <span className="text-muted">
              Screened {sc.screened.map((p) => `${p.name} (${p.role.toLowerCase()})`).join(', ')} against: {sources.denied.label}.
            </span>
          </>
        )}
      </div>
      {sc.hits.map((h) => (
        <div key={h.key} className="mt-1 rounded-[4px] bg-raise px-2 py-1.5 text-[12.5px]" data-testid="denied-hit">
          <div>
            {h.role} <span className="font-medium">{h.name}</span> is close to <span className="font-medium">{h.entry.name}</span> on {h.entry.list} ({Math.round(h.score * 100)}% of the words). A possible match, not a finding.
          </div>
          {h.cleared ? (
            <div className="text-ok">
              Cleared by {k.nameOf(h.cleared.by)}: {h.cleared.reason}
            </div>
          ) : (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <input className={cx(input, 'min-w-[220px] flex-1')} aria-label="Reason for clearing" placeholder="Why this is not the listed party" value={why[h.key] ?? ''} onChange={(e) => setWhy({ ...why, [h.key]: e.target.value })} />
              <Btn kind="line" disabled={!admin || !(why[h.key] ?? '').trim()} title={admin ? undefined : 'Clearing a possible match needs admin access'} onClick={() => k.record({ type: 'COMPLIANCE_CLEARED', sid: s.id, key: h.key, reason: why[h.key].trim() }, 'compliance', `${s.id}:${h.key}`)}>
                Clear this match
              </Btn>
            </div>
          )}
        </div>
      ))}
      {(c.origin.agreement || c.origin.certificate) && (
        <div className="mt-1.5 text-[12.5px]">
          {c.origin.qualifies ? (
            <span>
              Certificate of origin {c.origin.certificate} ({c.origin.origin}): qualifies under {c.origin.agreement}, basic duty {(c.origin.prefBcd! * 100).toFixed(2)}% instead of {(c.origin.mfnBcd! * 100).toFixed(2)}%.{' '}
              {c.origin.savingInr != null ? `Estimated saving ${inr(c.origin.savingInr)}.` : 'The saving waits for the assessable value.'}
            </span>
          ) : c.origin.agreement ? (
            <span className="text-amber">
              {c.origin.note} {c.origin.agreement}{c.origin.savingInr != null ? `: about ${inr(c.origin.savingInr)} of duty (estimate).` : '.'}
            </span>
          ) : (
            <span className="text-muted">Certificate of origin {c.origin.certificate}{c.origin.origin ? ` (${c.origin.origin})` : ''}: no lower rate in the duty table for this origin. {c.origin.note ?? ''}</span>
          )}
        </div>
      )}
      {c.road.length > 0 && (
        <ul className="mt-1.5 list-disc pl-5 text-[12.5px] text-amber">
          {c.road.map((r) => (
            <li key={`${r.legSeq}${r.issue}`}>{r.legSeq ? `Leg ${r.legSeq}: ` : ''}{r.issue}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Every shipment in flight with something to act on (#125). */
export function ComplianceView() {
  const k = useKernel();
  const ui = useUi();
  const cleared = useMemo(() => projectClearances(k.events), [k.events]);
  const rows = useMemo(() => {
    const now = Date.now();
    return k.list
      .filter((s) => !s.actualDelivery)
      .map((s) => ({ s, c: check(k, s, cleared, now) }))
      .filter((x) => x.c.held || x.c.screening.hits.length || x.c.road.length || x.c.origin.agreement)
      .sort((a, b) => Number(b.c.held) - Number(a.c.held) || b.c.road.length - a.c.road.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.list, k.docs, cleared, k.workspace]);
  const [queue, setQueue] = useState<ComplianceQueue>('all');
  const queueOptions: readonly QueueOption<ComplianceQueue>[] = (
    [
      ['attention', 'Needs action', 'Queue: compliance shipments needing action'],
      ['held', 'On hold', 'Queue: compliance shipments on hold'],
      ['road', 'Road papers to fix', 'Queue: compliance shipments with road papers to fix'],
      ['duty', 'Duty opportunity', 'Queue: compliance shipments with a duty opportunity'],
      ['cleared', 'Cleared', 'Queue: cleared compliance shipments'],
      ['all', 'All shipments', 'Queue: every compliance shipment'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterComplianceRows(rows, v).length]);
  const shown = queueShown(rows, filterComplianceRows(rows, queue), queueOptions.map((o) => o[3]));
  const held = rows.filter((r) => r.c.held).length;
  const saving = rows.reduce((a, r) => a + (r.c.origin.savingInr ?? 0), 0);
  return (
    <div className="scroll-y h-full text-body" aria-label="Compliance">
      <PageHead
        title={held ? `${held} shipment${held === 1 ? '' : 's'} on hold` : 'No shipment is on hold'}
        sub={
          <>
            <Intro className="" more="A possible denied-party match stays on hold until an admin clears it with a reason. The list also shows a lower duty rate under a trade agreement, and Indian road papers that are missing or expiring.">
              Trade compliance for shipments in flight. Open a shipment’s Documents tab to act.
            </Intro>
            {sources.denied.simulated && <div className="text-small text-amber">{k.workspace === 'live' ? 'No denied-party list or tariff table is connected: live shipments are not screened and get no duty estimate.' : 'Practice data: the denied-party list holds made-up names and the duty rates are samples.'}</div>}
          </>
        }
      />
      <div className="px-5 pb-6 pt-1">
      <p className="mt-2" data-testid="compliance-summary">
        {held} on hold. {rows.filter((r) => r.c.road.length).length} with road papers to fix. {saving > 0 ? `About ${inr(saving)} of duty could be saved or is being saved under trade agreements (estimate).` : ''}
      </p>
      {rows.length > 0 && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={rows.length} shown={shown.length} groupLabel="Filter compliance shipments by queue" countTestId="compliance-queue-count" />
      )}
      {!rows.length ? (
        <Empty title="Nothing to act on">No shipment in flight has a possible match, a duty opportunity or a road-paper issue.</Empty>
      ) : !shown.length ? (
        <p className="mt-2 text-muted">No shipment in this queue.</p>
      ) : (
        <div className="overflow-x-auto">
        <table className="mt-2 w-full min-w-[640px]" aria-label="Shipments to act on">
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1 font-normal">Shipment</th>
              <th className="font-normal">Client</th>
              <th className="font-normal">Screening</th>
              <th className="font-normal">Duty under a trade agreement</th>
              <th className="font-normal">Road papers</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, 200).map(({ s, c }) => (
              <tr key={s.id} className="border-b border-line2 align-top">
                <td className="py-1.5">
                  <button className="mono hover:underline" onClick={() => ui.select(s.id)}>
                    {s.plan.ref}
                  </button>
                </td>
                <td>{CLIENT[s.plan.clientId]?.short ?? s.plan.clientId}</td>
                <td className={c.held ? 'text-red' : c.screening.hits.length ? 'text-ok' : 'text-muted'}>{c.held ? `On hold: ${c.screening.hits.filter((h) => !h.cleared).map((h) => h.name).join(', ')}` : c.screening.hits.length ? 'Cleared' : c.screening.state === 'no list' ? 'Not screened' : 'No match'}</td>
                <td>{c.origin.qualifies ? `${c.origin.agreement}${c.origin.savingInr != null ? `, saving ${inr(c.origin.savingInr)}` : ''}` : c.origin.agreement ? <span className="text-amber">Needs a certificate of origin{c.origin.savingInr != null ? `: about ${inr(c.origin.savingInr)}` : ''}</span> : <span className="text-muted">—</span>}</td>
                <td className={c.road.length ? 'text-amber' : 'text-muted'}>{c.road.length ? c.road.map((r) => r.issue).join(' ') : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      </div>
    </div>
  );
}
