// Client updates → Quarterly review: share the month's SLA scorecard and value report, and the quarter's review pack,
// with the client portal (#489). An admin shares from the live workspace; nothing simulated reaches a client.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT } from '@/kernel/ref';
import { buildRows } from '@/kernel/metrics';
import { podHours } from '@/kernel/sla';
import { targetFor } from '@/kernel/slabudget';
import { monthOf } from '@/kernel/monthend';
import { valueDelivered } from '@/kernel/value';
import { podOverdue, scorecard, scorecardLines, shareReportEvent, shareReportKey, sharedPacks, sharedReports, sharePackEvent, valueReport, REVIEW_PACK_MAX, type ClientReport } from '@/kernel/clientreport';
import { Btn } from './bits';

type Rec = { type: string } & Record<string, unknown>;
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

export function ShareClientReport({ clientId, pack }: { clientId: string; pack: { quarter: string; from: number; md: string } }) {
  const k = useKernel();
  const now = Date.now();
  const [back, setBack] = useState(1);
  const [msg, setMsg] = useState('');
  const simulated = k.workspace !== 'live';
  const m = monthOf(back ? monthOf(now).from - 1 : now);
  const report: ClientReport = useMemo(() => {
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    const rows = buildRows({ from: m.from, to: m.to, client: clientId }, all, k.exceptions, k.contractFor, k.orders, k.loads);
    const ships = k.archived.size ? new Map([...k.archived, ...k.shipments]) : k.shipments;
    const v = valueDelivered({ from: m.from, to: m.to, client: clientId }, { invoices: k.invoices, plans: k.plans, staging: k.staging, exceptions: k.exceptions, shipments: ships });
    return {
      scorecard: scorecard({
        clientId,
        month: m.month,
        now,
        monthTo: m.to,
        rows,
        target: targetFor(clientId, k.targets),
        terms: k.clientContracts.get(clientId)?.terms ?? undefined,
        podLimitH: podHours(clientId, CLIENT[clientId]?.sla ?? 'standard'),
        podOverdue: podOverdue(rows, k.exceptions),
        simulated,
      }),
      value: valueReport(v.lines),
    };
  }, [k.archived, k.shipments, k.exceptions, k.contractFor, k.orders, k.loads, k.invoices, k.plans, k.staging, k.targets, k.clientContracts, clientId, m.month, simulated]); // eslint-disable-line react-hooks/exhaustive-deps
  const reports = useMemo(() => sharedReports(k.events, clientId), [k.events, clientId]);
  const packs = useMemo(() => sharedPacks(k.events, clientId), [k.events, clientId]);
  const count = (type: string, key: 'month' | 'quarter', v: string) => k.events.filter((e) => e.type === type && (e as { clientId?: string }).clientId === clientId && (e as unknown as Record<string, unknown>)[key] === v).length;
  const lastReport = reports.find((r) => r.month === m.month);
  const lastPack = packs.find((p) => p.quarter === pack.quarter);
  const why = simulated ? 'Reports are shared from the live workspace only: the sandbox never reaches a client.' : k.role !== 'admin' ? 'Only an admin shares with the client portal.' : '';
  const share = async (ev: () => Rec, area: string, key: string, done: string) => {
    try {
      await k.record(ev(), area, key);
      setMsg(done);
    } catch (x) {
      setMsg((x as Error).message);
    }
  };
  return (
    <div className="space-y-2 border-t border-line pt-3" data-testid="share-client-report">
      <h3 className="text-[13px] font-semibold">Client portal</h3>
      <p className="text-muted">The client sees its scorecard against its own contract and the value report: no cost, revenue, margin or carrier rate. The estimate of delay cost avoided is left out of the client&apos;s copy.</p>
      <select className="h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" value={back} onChange={(e) => setBack(Number(e.target.value))} aria-label="Report month">
        <option value={1}>{monthOf(monthOf(now).from - 1).month}</option>
        <option value={0}>{monthOf(now).month} (to date)</option>
      </select>
      <table className="w-full text-[12px]" aria-label="Scorecard preview">
        <tbody>
          {scorecardLines(report.scorecard).map((l) => (
            <tr key={l.label} className="border-t border-line2 align-top">
              <td className="py-0.5 pr-2 text-muted">{l.label}</td>
              <td>{l.value}</td>
            </tr>
          ))}
          {report.value.map((l) => (
            <tr key={l.id} className="border-t border-line2 align-top">
              <td className="py-0.5 pr-2 text-muted">
                {l.title} ({l.basis})
              </td>
              <td>{l.headline}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-2">
        <Btn kind="solid" disabled={!!why} onClick={() => share(() => shareReportEvent(report, k.role === 'admin') as unknown as Rec, 'client-report', shareReportKey(clientId, m.month, count('CLIENT_REPORT_SHARED', 'month', m.month) + 1), 'Shared. The client sees it in their portal.')}>
          {lastReport ? 'Share this month again' : 'Share scorecard and value report'}
        </Btn>
        <Btn
          kind="line"
          disabled={!!why || pack.md.length > REVIEW_PACK_MAX}
          onClick={() => share(() => sharePackEvent({ clientId, ...pack, simulated }, k.role === 'admin') as unknown as Rec, 'client-report', shareReportKey(clientId, pack.quarter, count('REVIEW_PACK_SHARED', 'quarter', pack.quarter) + 1), 'Shared. The client can download the pack from their portal.')}
        >
          {lastPack ? 'Share the review pack again' : `Share the ${pack.quarter} review pack`}
        </Btn>
      </div>
      {lastReport && <p className="text-muted">{m.month} shared {ymd(lastReport.at)}.</p>}
      {lastPack && <p className="text-muted">{pack.quarter} pack shared {ymd(lastPack.at)}.</p>}
      {why && <p className="text-muted">{why}</p>}
      {msg && <p className="text-muted">{msg}</p>}
    </div>
  );
}
