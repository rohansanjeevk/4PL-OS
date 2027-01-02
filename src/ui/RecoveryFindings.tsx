// Freight audit → Recoveries → Findings (#567): what the rule-based detectors find owed back, each with its evidence and
// a button to open a recovery case for a person to raise; the GST supplier statement import and its matching report;
// recording a container's release. Loads with the Recoveries tab.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, PARTY } from '@/kernel/ref';
import { unitsFor } from '@/kernel/audit';
import type { LoadState } from '@/kernel/orders';
import type { ShipmentState } from '@/kernel/types';
import { projectPay } from '@/kernel/payables';
import { projectContracts } from '@/kernel/clientcontract';
import { projectRecoveries, typeLabel } from '@/kernel/recovery';
import { guessMapping, sheetDate, sheetNum, toRecords } from '@/kernel/sheets';
import {
  DETECTORS,
  GST_FIELDS,
  GST_NOTE,
  RULE_LABEL,
  caseFromFinding,
  findAll,
  fullMonths,
  gstMatching,
  gstStatementErrors,
  projectGstStatements,
  projectReleases,
  type Finding,
  type GstStatementRow,
} from '@/kernel/findings';
import { OTHER_DEFINITIONS, recoveryFindings } from '@/kernel/metrics';
import { hash } from '@/kernel/ids';
import { Btn, cx, Empty, Intro } from './bits';
import { day } from './format';
import { useProductMaster } from './usePacks';
import { readError, readFileRows } from './xlsx';
import { carbonFindings, carbonLines, projectEua } from '@/kernel/eucarbon';
import { parcelFindings, projectParcels } from '@/kernel/parcel';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';

export function useFindings() {
  const k = useKernel();
  const master = useProductMaster();
  const ledger = useMemo(() => projectRecoveries(k.events, k.now), [k.events, k.now]);
  const ships = useMemo(() => new Map([...k.archived, ...k.shipments]), [k.archived, k.shipments]);
  const gst = useMemo(() => projectGstStatements(k.events as never), [k.events]);
  const findings = useMemo(() => {
    const loadBy = new Map<string, LoadState>();
    for (const l of k.loads.values()) if (l.shipmentId) loadBy.set(l.shipmentId, l);
    return findAll({
      now: k.now,
      ships,
      invoices: k.invoices,
      cards: k.rateCards,
      contractFor: k.contractFor,
      contracts: projectContracts(k.events),
      releases: projectReleases(k.events as never),
      unitsOf: (s) => unitsFor(s, loadBy.get(s.id)),
      docs: k.docs,
      master,
      fx: k.fxEntries,
      runs: projectPay(k.events, k.invoices, k.clientInvoices, k.now).runs,
      gst,
      clients: CLIENTS.map((c) => c.id),
      ledger,
      extra: [
        ...parcelFindings(projectParcels(k.events as never, { live: k.workspace === 'live' }), k.workspace === 'sandbox'),
        ...carbonFindings(carbonLines({ ships, invoices: k.invoices, contractFor: k.contractFor, prices: projectEua(k.events) }), k.workspace === 'sandbox'),
      ],
      sandbox: k.workspace === 'sandbox',
    });
  }, [k.now, ships, k.invoices, k.rateCards, k.contractFor, k.events, k.loads, k.docs, master, k.fxEntries, k.clientInvoices, gst, ledger, k.workspace]);
  return { k, findings, gst, ships };
}

/** The findings list: one row per finding, its evidence, and a button that opens a case. */
export function Findings() {
  const { k, findings, gst, ships } = useFindings();
  const [type, setType] = useState<string>('all');
  const [sel, setSel] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const sum = recoveryFindings(findings);
  const list = type === 'all' ? findings : findings.filter((f) => f.type === type);
  const f = list.find((x) => x.id === sel) ?? list[0];
  const open = async (x: Finding) => {
    const c = caseFromFinding(x);
    await k.record({ type: 'RECOVERY_RAISED', case: c }, 'recovery', `${c.id}:raise`);
    setMsg(`Case opened for ${typeLabel(x.type).toLowerCase()}, ${inr(x.amountInr)}. Raise it with the carrier from the ledger.`);
  };
  const practice = async () => {
    try {
      const r = await k.addPracticeFindings();
      setMsg(
        `${r.n} practice events written for ${r.made.length} detector${r.made.length === 1 ? '' : 's'}${r.skipped.length ? `. Nothing to build on for: ${r.skipped.map((s) => `${typeLabel(s.type).toLowerCase()} (${s.why})`).join('; ')}` : ''}.`,
      );
    } catch (e) {
      setMsg(`Practice data could not be written: ${(e as Error).message}`);
    }
  };
  return (
    <div className="space-y-3 px-5 py-3 text-[12.5px]" data-testid="recovery-findings">
      <Intro className="max-w-[760px] text-muted" more={<>Rules look for money owed back that the line-by-line audit does not: late legs against a carrier’s guarantee, demurrage while a container was not released, billed weight above ours, volume tiers not applied, fuel and exchange rates above the contract index, overpayments, carrier invoices missing from the GST supplier statement, a monthly audit of invoices already paid, and parcel invoices billed in the wrong zone, at a heavier weight or above the slab, and EU carbon surcharges outside the contract.</>}>
        Rules look for money owed back that the line-by-line audit does not. A finding is not raised: open a case, then raise it with the carrier from the ledger. Nothing is sent from here.
      </Intro>
      <div className="flex flex-wrap items-center gap-1">
        <button aria-pressed={type === 'all'} onClick={() => setType('all')} className={cx('h-[26px] rounded-[4px] px-2.5 text-[12px]', type === 'all' ? 'bg-ink text-bg' : 'hover:bg-hover')}>
          All ({sum.n}, {inr(sum.inr)})
        </button>
        {DETECTORS.map((d) => {
          const r = sum.byType.get(d.type);
          return (
            <button
              key={d.type}
              aria-pressed={type === d.type}
              onClick={() => setType(d.type)}
              className={cx('h-[26px] rounded-[4px] px-2.5 text-[12px]', type === d.type ? 'bg-ink text-bg' : 'hover:bg-hover', !r && 'text-muted')}
            >
              {d.label} ({r?.n ?? 0})
            </button>
          );
        })}
        {k.canSimulate && (
          <Btn kind="line" className="ml-auto" onClick={practice} disabled={!k.canWrite}>
            Add practice findings
          </Btn>
        )}
      </div>
      <p className="text-[11.5px] text-muted" title={OTHER_DEFINITIONS.recoveryFindings.definition}>
        Amounts that could be asked, not money recovered: only a realised case counts as recovered.
        {k.workspace === 'sandbox' && ' Sandbox: every finding here rests on simulated data.'}
      </p>
      {msg && <p className="text-ok">{msg}</p>}
      {!list.length ? (
        <Empty title="No findings">
          <p>
            Nothing owed back found by these rules
            {type !== 'all' ? ` for ${DETECTORS.find((d) => d.type === type)?.label.toLowerCase()}` : ''}, or every finding is already in a case.
          </p>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <ul className="border-r border-line">
            {list.slice(0, 200).map((x) => (
              <li key={x.id}>
                <button onClick={() => setSel(x.id)} className={cx('w-full border-b border-line2 px-2 py-1.5 text-left hover:bg-hover', f?.id === x.id && 'bg-sel')}>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-medium">{typeLabel(x.type)}</span>
                    {x.simulated && <span className="text-[11px] text-amber">simulated</span>}
                    <span className="tnum ml-auto">{inr(x.amountInr)}</span>
                  </div>
                  <div className="truncate text-[12px] text-muted">
                    {PARTY[x.partyId]?.name ?? x.partyId} · {x.clientId ? (CLIENT[x.clientId]?.short ?? x.clientId) : 'no client'} · {x.ref ?? day(x.at)}
                  </div>
                </button>
              </li>
            ))}
            {list.length > 200 && <li className="px-2 py-1 text-muted">And {list.length - 200} more, smaller.</li>}
          </ul>
          {f && (
            <div className="space-y-2" data-testid="finding-detail">
              <div className="text-[14px] font-semibold">{f.title}</div>
              <div className="text-muted">
                {RULE_LABEL[f.rule] ?? f.rule} · {PARTY[f.partyId]?.name ?? f.partyId} · could ask {f.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })} {f.ccy} ({inr(f.amountInr)})
              </div>
              {f.simulated && <p className="text-amber">Simulated: practice data in the sandbox. Do not send it to a carrier.</p>}
              <div>
                <div className="font-medium">Evidence</div>
                <ul className="list-disc pl-5 text-muted">
                  {f.evidence.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
              {f.note && <p className="text-muted">{f.note}</p>}
              {f.alsoAudit && (
                <p className="text-muted">
                  A line of it is also flagged by the freight audit under “Ready to open” in the ledger. Open one of the two: the other then drops out, so the money is asked for once.
                </p>
              )}
              <Btn kind="solid" disabled={!k.can('RECOVERY_RAISED')} onClick={() => open(f)}>
                Open recovery case
              </Btn>
            </div>
          )}
        </div>
      )}
      <GstPanel gst={gst} />
      <ReleaseForm ships={ships} />
      <p className="text-[11.5px] text-muted">
        The monthly post-payment audit covers {fullMonths(k.now, 3).join(', ')}: invoices approved for all they billed, run through the same audit a prospect gets.
      </p>
    </div>
  );
}

/** Import the GST portal's supplier statement (a spreadsheet the team downloads) and match carrier invoices against it. */
function GstPanel({ gst }: { gst: ReturnType<typeof projectGstStatements> }) {
  const k = useKernel();
  const periods = [...gst.keys()].sort().reverse();
  const [period, setPeriod] = useState(periods[0] ?? fullMonths(k.now, 1)[0]);
  const [file, setFile] = useState<{
    name: string;
    rows: GstStatementRow[];
    skipped: number;
  } | null>(null);
  const [err, setErr] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const st = gst.get(period);
  const rep = useMemo(() => (st ? gstMatching(k.invoices, st) : null), [st, k.invoices]);
  const read = async (f: File) => {
    setErr([]);
    setMsg('');
    try {
      const raw = await readFileRows(f);
      const { headers, records } = toRecords(raw);
      const m = guessMapping(headers, GST_FIELDS);
      if (!m.invoiceNo) return setErr(['No invoice number column found. The statement needs an invoice number column and the tax columns.']);
      const rows: GstStatementRow[] = [];
      let skipped = 0;
      const g = (r: Record<string, string>, key: string) => (m[key] ? (r[m[key]] ?? '').trim() : '');
      for (const { r } of records) {
        const no = g(r, 'invoiceNo');
        const parts = ['igst', 'cgst', 'sgst'].map((x) => sheetNum(g(r, x)) ?? 0);
        const tax = parts.some((x) => x > 0) ? parts.reduce((a, b) => a + b, 0) : (sheetNum(g(r, 'tax')) ?? NaN);
        if (!no || !(tax >= 0)) {
          skipped++;
          continue;
        }
        const date = g(r, 'date') ? sheetDate(g(r, 'date')) : undefined;
        const taxable = sheetNum(g(r, 'taxable'));
        rows.push({
          invoiceNo: no,
          taxInr: Math.round(tax * 100) / 100,
          ...(g(r, 'gstin') ? { gstin: g(r, 'gstin').toUpperCase() } : {}),
          ...(g(r, 'supplier') ? { supplier: g(r, 'supplier').slice(0, 80) } : {}),
          ...(date != null ? { date } : {}),
          ...(taxable != null ? { taxableInr: taxable } : {}),
        });
      }
      setFile({ name: f.name, rows, skipped });
    } catch (e) {
      setErr([readError(e, `The file could not be read: ${(e as Error).message}`)]);
    }
  };
  const save = async () => {
    if (!file) return;
    const e = gstStatementErrors(period, file.rows);
    setErr(e);
    if (e.length) return;
    await k.record(
      {
        type: 'GST_STATEMENT_IMPORTED',
        period,
        rows: file.rows,
        via: file.name.slice(0, 80),
      },
      'findings',
      `gst:${period}:${hash(JSON.stringify(file.rows)).slice(0, 8)}`,
    );
    setFile(null);
    setMsg(`Supplier statement for ${period} saved: ${file.rows.length} rows.`);
  };
  const months = [...new Set([...periods, ...fullMonths(k.now, 6)])].sort().reverse();
  return (
    <section className="space-y-2 border-t border-line pt-3" data-testid="gst-matching">
      <h2 className="text-[13px] font-semibold">GST input credit: matching report</h2>
      <p className="max-w-[760px] text-muted">
        Download the supplier statement for a month from the GST portal yourself, then import the spreadsheet here. Carrier invoices dated that month are matched by invoice number (and GSTIN where
        both give one). Nothing here contacts the portal. {GST_NOTE}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <select aria-label="Tax period" className={field} value={period} onChange={(e) => setPeriod(e.target.value)}>
          {months.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <input
          aria-label="Supplier statement file"
          type="file"
          accept=".xlsx,.xls,.csv,.ods"
          className="text-[12px]"
          disabled={!k.can('GST_STATEMENT_IMPORTED')}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void read(f);
          }}
        />
        {file && (
          <>
            <span className="text-muted">
              {file.rows.length} rows read
              {file.skipped ? `, ${file.skipped} skipped without an invoice number or tax` : ''}
            </span>
            <Btn kind="solid" onClick={save}>
              Save for {period}
            </Btn>
          </>
        )}
      </div>
      {err.map((e) => (
        <p key={e} className="text-red">
          {e}
        </p>
      ))}
      {msg && <p className="text-ok">{msg}</p>}
      {!st || !rep ? (
        <p className="text-muted">No supplier statement imported for {period}.</p>
      ) : (
        <>
          <p className={cx(st.sample && 'text-amber')}>
            {st.sample ? 'Simulated practice statement. ' : ''}From “{st.via}”, {st.rows.length} rows, imported {day(st.at)}. {rep.rows.filter((r) => r.status === 'matched').length} matched,{' '}
            {rep.rows.filter((r) => r.status === 'tax differs').length} with different tax, {rep.rows.filter((r) => r.status === 'missing').length} missing; GST to follow up {inr(rep.taxAtRiskInr)}.{' '}
            {rep.extra.length} rows on the statement match no carrier invoice on record.
          </p>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1">Invoice</th>
                <th>Carrier</th>
                <th>Date</th>
                <th className="text-right">GST billed</th>
                <th className="text-right">On statement</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {rep.rows.slice(0, 100).map((r) => (
                <tr key={r.invoiceId} className="border-t border-line2">
                  <td className="py-1">{r.number}</td>
                  <td>{PARTY[r.partyId]?.name ?? r.partyId}</td>
                  <td>{day(r.date)}</td>
                  <td className="tnum text-right">{inr(r.taxInr)}</td>
                  <td className="tnum text-right">{r.statementTaxInr != null ? inr(r.statementTaxInr) : '—'}</td>
                  <td className={cx(r.status === 'matched' ? 'text-ok' : 'text-red')}>
                    {r.status === 'matched' ? 'Matched' : r.status === 'missing' ? 'Missing: ask the carrier to file' : 'Tax differs'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

/** Record when the line released a container for collection, from its delivery order or the terminal. */
function ReleaseForm({ ships }: { ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const [ref, setRef] = useState('');
  const [when, setWhen] = useState('');
  const [rel, setRel] = useState('');
  const [msg, setMsg] = useState('');
  const s = useMemo(() => [...ships.values()].find((x) => x.plan.ref.toUpperCase() === ref.trim().toUpperCase()), [ships, ref]);
  const leg = s?.legs.find((l) => l.mode === 'ocean' && l.milestones.some((m) => m.code === 'DISCHARGED' && m.act != null));
  const save = async () => {
    const at = Date.parse(when);
    if (!s || !leg || !Number.isFinite(at)) return setMsg('Give a shipment reference with a discharged ocean leg, and the date and time it was released.');
    if (at > Date.now()) return setMsg('The release time cannot be in the future.');
    await k.recordRelease(s.id, leg.seq, at, rel);
    setMsg(`Release recorded for ${s.plan.ref}, leg ${leg.seq}.`);
  };
  return (
    <section className="space-y-1.5 border-t border-line pt-3">
      <h2 className="text-[13px] font-semibold">Record a container release</h2>
      <p className="max-w-[760px] text-muted">
        When the line released the container later than the milestones show (a delivery order held back, a terminal hold), record the time from its release notice. The demurrage dispute counts from
        it.
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <input aria-label="Shipment reference" className={cx(field, 'w-36')} placeholder="Shipment reference" value={ref} onChange={(e) => setRef(e.target.value)} />
        <input aria-label="Released at" type="datetime-local" className={field} value={when} onChange={(e) => setWhen(e.target.value)} />
        <input aria-label="Release reference" className={cx(field, 'w-40')} placeholder="Release or DO number" value={rel} onChange={(e) => setRel(e.target.value)} />
        <Btn kind="line" disabled={!k.can('CONTAINER_RELEASED')} onClick={save}>
          Record release
        </Btn>
        {ref.trim() && !leg && <span className="text-muted">{s ? 'No discharged ocean leg on it.' : 'No shipment with that reference.'}</span>}
      </div>
      {msg && <p className="text-muted">{msg}</p>}
    </section>
  );
}
