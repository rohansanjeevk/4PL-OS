// Payables → Duty financing (#1283, sandbox only): a simulated import whose duty is assessed is shown a practice
// offer from a simulated lender, and a person may request it. Illustrative terms; nothing is sent, borrowed or
// paid, and every line says so.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { dutyFinBlock, dutyFinRequest, dutyOffer, filterDutyFin, DUTYFIN_NOTE, practiceDutyAssessments, projectDutyFin, type DutyFinQueue } from '@/kernel/dutyfin';
import { practiceDutyShownOffer } from '@/kernel/dutyfinpracticecost';
import { projectLimits } from '@/kernel/ops';
import { dutyFinSummary, practiceDutyTotal, PRACTICE_DUTY_TOTAL_DEFINITION } from '@/kernel/metrics';
import { Btn } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';
import { PracticeDutyFeeRate } from './PracticeDutyFeeRate';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

export function DutyFinPanel() {
  const k = useKernel();
  const now = Date.now();
  const [msg, setMsg] = useState('');
  const [queue, setQueue] = useState<DutyFinQueue>('all');
  const rows = useMemo(() => practiceDutyAssessments(now), []); // eslint-disable-line react-hooks/exhaustive-deps
  const st = useMemo(() => projectDutyFin(k.events), [k.events]);
  const limit = useMemo(() => projectLimits(k.events).perActionInr, [k.events]);
  const queueOptions: readonly QueueOption<DutyFinQueue>[] = ([
    ['all', 'All', 'Queue: every simulated assessment'],
    ['waiting', 'Waiting for a person', 'Queue: assessments waiting for a person'],
    ['requested', 'Requested', 'Queue: requested assessments'],
    ['no-offer', 'No practice offer', 'Queue: assessments with no practice offer'],
  ] as const).map(([v, label, aria]) => [v, label, aria, filterDutyFin(rows, st, v).length]);
  const shown = queueShown(rows, filterDutyFin(rows, st, queue), queueOptions.map((o) => o[3]));
  if (k.workspace !== 'sandbox') return null;
  const request = (id: string) => {
    const a = rows.find((x) => x.id === id)!;
    try {
      const e = dutyFinRequest(a, st, k.workspace, { byPerson: true, perActionLimitInr: limit });
      void k.record(e, 'dutyfin', e.requestId).catch((x) => setMsg((x as Error).message));
    } catch (x) {
      setMsg((x as Error).message);
    }
  };
  return (
    <section className="mt-6" aria-label="Duty financing" data-testid="dutyfin">
      <h2 className="text-section font-semibold">Duty financing</h2>
      <p className="mt-1 max-w-[820px] text-[12px] text-amber">{DUTYFIN_NOTE}</p>
      <p className="mt-1 max-w-[820px] text-[12px] text-muted">
        An importer whose duty is assessed could finance that duty through a regulated lender. Here a simulated lender shows practice terms beside each simulated assessment, and a person may request the offer. The admin limit for acting alone starts at {inr(limit)}, so nothing is requested without a person, and requesting sends, borrows and pays nothing.
      </p>
      {(() => { const sum = dutyFinSummary(rows, st); return (
        <p className="mt-1 max-w-[820px] text-[12px] text-muted" data-testid="dutyfin-summary">
          {sum.withOffer} of {sum.assessed} simulated assessments have a practice offer: {sum.requested} requested ({inr(sum.requestedAmountInr)} of simulated duty, {inr(sum.requestedFeeInr)} in illustrative fees; nothing sent, borrowed or paid), {sum.waiting} waiting for a person, {sum.noOffer} with no practice offer.
        </p>
      ); })()}
      {msg && (
        <p className="mt-1 text-[12px] text-red" role="alert">
          {msg}
        </p>
      )}
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={rows.length} shown={shown.length} groupLabel="Show assessments" />
      <table className="tnum mt-2 w-full max-w-[1000px]" aria-label="Duty financing">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal">Simulated import</th>
            <th className="text-right font-normal">Duty assessed</th>
            <th className="font-normal">Assessed</th>
            <th className="font-normal">Practice offer (simulated, illustrative)</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((a) => {
            const r = st.get(a.id);
            const offer = practiceDutyShownOffer(dutyOffer(a), r);
            const block = dutyFinBlock(a, st, k.workspace, { byPerson: true, perActionLimitInr: limit });
            return (
              <tr key={a.id} className="border-b border-line2 align-top" data-testid="dutyfin-row">
                <td className="py-1.5">
                  {a.reference}
                  <span className="block text-[12px] text-muted">{a.client}</span>
                </td>
                <td className="text-right">{inr(a.dutyInr)}</td>
                <td>{day(a.assessedAt)}</td>
                <td className="py-1.5">
                  {'refused' in offer ? (
                    <span className="text-[12px] text-muted">No practice offer: {offer.refused}.</span>
                  ) : (
                    <div className="text-[12px]">
                      {inr(offer.amountInr)} for {offer.termDays} days, fee {inr(offer.feeInr)}, {offer.annualRatePct}% a year (simulated, illustrative).
                      <div title={PRACTICE_DUTY_TOTAL_DEFINITION}>{practiceDutyTotal(offer) === null ? 'Illustrative amount plus fee unavailable.' : `Illustrative amount plus fee ${inr(practiceDutyTotal(offer)!)}; nothing is owed.`}</div>
                      {r ? (
                        <div>Requested by {k.nameOf(r.requestedBy)} on {day(r.requestedAt)}. Nothing was sent, borrowed or paid.</div>
                      ) : (
                        !block && (
                          <div className="mt-1">
                            <Btn kind="line" disabled={!k.canWrite} onClick={() => request(a.id)}>
                              Request the practice offer
                            </Btn>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <PracticeDutyFeeRate assessments={shown} requests={st} />
      {!shown.length && <p className="mt-1 text-[12px] text-muted">No simulated assessments in this queue.</p>}
    </section>
  );
}
