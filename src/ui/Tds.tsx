// TDS on carrier payments (#385), under Payables and cash: each carrier's tax details (PAN held, transporter
// declaration and its year, individual or other), the rates an admin sets, and the quarterly summary per carrier
// for the accountant, exported to Excel. Only an admin changes details or rates; each change is an event.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PARTY } from '@/kernel/ref';
import { tdsSummary, type PayState } from '@/kernel/payables';
import { BASIS_LABEL, DEFAULT_TDS_RATES, QUARTER_LABEL, filterTdsCarriers, fyOf, tdsRule, validFy, type CarrierTax, type TdsQueue, type TdsRates } from '@/kernel/tds';
import { Btn, cx, Intro } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { ExportXlsx } from './xlsx';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';

function CarrierRow({ partyId, tax, rates, admin }: { partyId: string; tax?: CarrierTax; rates: TdsRates; admin: boolean }) {
  const k = useKernel();
  const now = Date.now();
  const [entity, setEntity] = useState<'individual' | 'other'>(tax?.entity ?? 'other');
  const [pan, setPan] = useState(tax?.panHeld ?? true);
  const [fy, setFy] = useState(tax?.declarationFy ?? '');
  const rule = tdsRule(tax, rates, now);
  const changed = !tax || tax.entity !== entity || tax.panHeld !== pan || (tax.declarationFy ?? '') !== fy;
  const fyOk = fy === '' || validFy(fy);
  return (
    <tr className="border-b border-line2" data-testid="tds-carrier">
      <td className="py-1.5">{PARTY[partyId]?.name ?? partyId}</td>
      <td>
        <select aria-label={`Kind of carrier, ${PARTY[partyId]?.name ?? partyId}`} className={input} value={entity} disabled={!admin} onChange={(e) => setEntity(e.target.value as 'individual' | 'other')}>
          <option value="other">Company, firm or other</option>
          <option value="individual">Individual or HUF</option>
        </select>
      </td>
      <td>
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={pan} disabled={!admin} onChange={(e) => setPan(e.target.checked)} aria-label={`PAN held, ${PARTY[partyId]?.name ?? partyId}`} />
          PAN held
        </label>
      </td>
      <td>
        <input className={cx(input, 'mono w-[84px]', !fyOk && 'border-red')} placeholder="2026-27" value={fy} disabled={!admin} onChange={(e) => setFy(e.target.value.trim())} aria-label={`Transporter declaration year, ${PARTY[partyId]?.name ?? partyId}`} />
      </td>
      <td className={cx('tnum', rule.basis === 'not recorded' && 'text-amber')}>
        {rule.pct}% · {BASIS_LABEL[rule.basis]}
      </td>
      <td className="text-right">
        {admin && (
          <Btn
            kind="line"
            disabled={!changed || !fyOk}
            onClick={() => k.record({ type: 'CARRIER_TAX_SET', partyId, entity, panHeld: pan, declarationFy: fy || null }, 'pay', `tax:${partyId}:${Date.now()}`)}
          >
            Save
          </Btn>
        )}
      </td>
    </tr>
  );
}

export function TdsPanel({ st }: { st: PayState }) {
  const k = useKernel();
  const admin = k.can('CARRIER_TAX_SET');
  const now = Date.now();
  // carriers the team pays: any with an approved invoice, and any whose details were recorded
  const carriers = useMemo(() => [...new Set([...st.payables.map((p) => p.partyId), ...st.tds.carriers.keys()])].sort((a, b) => (PARTY[a]?.name ?? a).localeCompare(PARTY[b]?.name ?? b)), [st]);
  const thisFy = fyOf(now);
  const years = useMemo(() => [...new Set([thisFy, ...st.runs.filter((r) => r.status === 'approved').map((r) => fyOf(r.payOn))])].sort().reverse(), [st, thisFy]);
  const [fy, setFy] = useState(thisFy);
  const rows = tdsSummary(st, fy);
  const [r, setR] = useState<Record<keyof TdsRates, string>>({ individual: String(st.tds.rates.individual), other: String(st.tds.rates.other), noPan: String(st.tds.rates.noPan) });
  const ratesOk = (Object.values(r) as string[]).every((x) => x !== '' && Number(x) >= 0 && Number(x) <= 50);
  const notRecorded = st.payables.filter((p) => !p.paid && p.tdsBasis === 'not recorded').length;
  const [queue, setQueue] = useState<TdsQueue>('all');
  const tdsRows = carriers.map((id) => ({ id, basis: tdsRule(st.tds.carriers.get(id), st.tds.rates, now).basis }));
  const queueOptions: readonly QueueOption<TdsQueue>[] = [
    ['attention', 'Needs attention', 'Queue: carriers needing tax attention', filterTdsCarriers(tdsRows, 'attention').length],
    ['not recorded', 'Not recorded', 'Queue: carriers with no tax details recorded', filterTdsCarriers(tdsRows, 'not recorded').length],
    ['no PAN', 'No PAN held', 'Queue: carriers with no PAN held', filterTdsCarriers(tdsRows, 'no PAN').length],
    ['declaration', 'Declaration held', 'Queue: carriers with a declaration held', filterTdsCarriers(tdsRows, 'declaration').length],
    ['standard', 'Standard rate', 'Queue: carriers on the standard TDS rate', filterTdsCarriers(tdsRows, 'standard').length],
    ['all', 'All carriers', 'Queue: every carrier for TDS', filterTdsCarriers(tdsRows, 'all').length],
  ];
  const shown = queueShown(tdsRows, filterTdsCarriers(tdsRows, queue), queueOptions.map(([, , , count]) => count));
  return (
    <section aria-label="TDS on carrier payments" className="mt-6">
      <h2 className="text-section font-semibold">TDS on carrier payments</h2>
      <Intro className="mt-1 max-w-[960px] text-muted" more={<>A transporter declaration for the year, with the PAN, means no deduction. A run fixes each invoice’s TDS when it is drafted; changing details or rates later does not rewrite it. A carrier with nothing recorded (a shipping line based abroad, say) gets no deduction until an admin records its details.</>}>
        Tax deducted at source under section 194C, on each invoice before GST. {notRecorded > 0 && <span className="text-amber"> {notRecorded} open payable{notRecorded === 1 ? ' has' : 's have'} a carrier with no tax details recorded.</span>}
      </Intro>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={tdsRows.length} shown={shown.length} groupLabel="Carrier tax details queue" countTestId="tds-queue-count" className="mt-2" />
      {!!carriers.length && !shown.length && <p className="mt-1 text-muted">No carriers in this queue.</p>}
      <div className="overflow-x-auto">
      <table className="mt-1 w-full min-w-[720px] max-w-[1080px]" aria-label="Carrier tax details">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal">Carrier</th>
            <th className="font-normal">Kind</th>
            <th className="font-normal">PAN</th>
            <th className="font-normal">Declaration for year</th>
            <th className="font-normal">Rate today</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {shown.map(({ id }) => (
            <CarrierRow key={`${id}:${st.tds.carriers.get(id)?.setAt ?? 0}`} partyId={id} tax={st.tds.carriers.get(id)} rates={st.tds.rates} admin={admin} />
          ))}
        </tbody>
      </table>
      </div>
      {!carriers.length && <p className="mt-1 text-muted">No carrier is owed anything yet.</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="TDS rates">
        <span className="text-muted">Rates, percent:</span>
        {(
          [
            ['individual', 'individual or HUF with PAN'],
            ['other', 'other with PAN'],
            ['noPan', 'no PAN'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="inline-flex items-center gap-1">
            <input className={cx(input, 'tnum w-[56px] text-right')} inputMode="decimal" value={r[key]} disabled={!admin} onChange={(e) => setR({ ...r, [key]: e.target.value })} aria-label={`TDS rate, ${label}`} />
            <span className="text-muted">{label}</span>
          </label>
        ))}
        {admin && (
          <Btn kind="line" disabled={!ratesOk} onClick={() => k.record({ type: 'TDS_RATES_SET', rates: { individual: Number(r.individual), other: Number(r.other), noPan: Number(r.noPan) } }, 'pay', `tdsrates:${Date.now()}`)}>
            Save rates
          </Btn>
        )}
        <span className="text-[12px] text-muted">
          {st.tds.ratesSetBy ? `Set by ${k.nameOf(st.tds.ratesSetBy)}.` : `The usual rates (${DEFAULT_TDS_RATES.individual}%, ${DEFAULT_TDS_RATES.other}%, ${DEFAULT_TDS_RATES.noPan}%) until an admin sets them; check them with your accountant.`}
          {!admin && ' Only an admin changes tax details and rates.'}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <h4 className="text-[12.5px] font-semibold">Quarterly summary</h4>
        <select aria-label="Financial year" className={input} value={fy} onChange={(e) => setFy(e.target.value)}>
          {years.map((y) => (
            <option key={y} value={y}>
              FY {y}
            </option>
          ))}
        </select>
        <ExportXlsx
          label="Export the summary to Excel"
          spec={() => ({
            title: `TDS on carrier payments FY ${fy}`,
            audience: 'internal',
            simulated: k.workspace === 'sandbox',
            note: `TDS deducted under section 194C on approved payment runs, by the quarter of the run's pay date, financial year ${fy}`,
            columns: [
              { key: 'quarter', label: 'Quarter' },
              { key: 'carrier', label: 'Carrier' },
              { key: 'pan', label: 'PAN held' },
              { key: 'invoices', label: 'Invoices', type: 'number' },
              { key: 'gross', label: 'Gross paid (INR)', type: 'money', dp: 2 },
              { key: 'rates', label: 'Rate applied (%)' },
              { key: 'tds', label: 'TDS deducted (INR)', type: 'money' },
              { key: 'net', label: 'Net paid (INR)', type: 'money', dp: 2 },
            ],
            rows: rows.map((x) => ({ quarter: QUARTER_LABEL[x.quarter], carrier: PARTY[x.partyId]?.name ?? x.partyId, pan: st.tds.carriers.get(x.partyId)?.panHeld ? 'Yes' : st.tds.carriers.has(x.partyId) ? 'No' : 'Not recorded', invoices: x.invoices, gross: x.grossInr, rates: x.rates.join(', '), tds: x.tdsInr, net: x.netInr })),
          })}
        />
      </div>
      {rows.length === 0 ? (
        <p className="mt-1 text-muted">No approved payment run in FY {fy} yet.</p>
      ) : (
        <table className="mt-1 w-full max-w-[1080px]" aria-label="TDS by quarter and carrier">
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1 font-normal">Quarter</th>
              <th className="font-normal">Carrier</th>
              <th className="text-right font-normal">Invoices</th>
              <th className="text-right font-normal">Gross</th>
              <th className="text-right font-normal">Rate</th>
              <th className="text-right font-normal">TDS</th>
              <th className="text-right font-normal">Net paid</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={`${x.quarter}${x.partyId}`} className="tnum border-b border-line2">
                <td className="py-1.5">{QUARTER_LABEL[x.quarter]}</td>
                <td>{PARTY[x.partyId]?.name ?? x.partyId}</td>
                <td className="text-right">{x.invoices}</td>
                <td className="text-right">{inr(x.grossInr)}</td>
                <td className="text-right">{x.rates.map((v) => `${v}%`).join(', ')}</td>
                <td className="text-right">{inr(x.tdsInr)}</td>
                <td className="text-right font-medium">{inr(x.netInr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
