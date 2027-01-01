import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, PARTY } from '@/kernel/ref';
import { conv } from '@/kernel/audit';
import { projectPay } from '@/kernel/payables';
import {
  BANK_FIELD_LABEL,
  BANK_FIELDS,
  LEDGER_KEYS,
  LEDGER_LABEL,
  VOUCHER_TYPE,
  bankCsv,
  buildVouchers,
  cleanAcctSettings,
  debits,
  balanced,
  exportRecord,
  exportTotals,
  fileName,
  filterVouchers,
  journalCsv,
  payeeErrors,
  presetsOf,
  projectAcct,
  tallyXml,
  type AcctFileKind,
  type AcctSettings,
  type BankColumn,
  type BankField,
  type RunForExport,
  JOURNAL_FIELD_LABEL,
  JOURNAL_FIELDS,
  DATE_STYLES,
  journalPresetsOf,
  layoutCsv,
  type DateStyle,
  type JournalColumn,
  type JournalField,
  type Voucher,
  type VoucherQueue,
} from '@/kernel/acctexport';
import { projectTaxMarkets } from '@/kernel/taxmarkets';
import { Btn, cx, Intro, PageHead } from './bits';
import { day } from './format';
import { saveFile } from './savefile';

const D = 864e5;
const IST = 5.5 * 36e5;
const inr = (v: number) => `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
/** A date in India as yyyy-mm-dd, and back to the start of that day. */
const isoDay = (t: number) => new Date(t + IST).toISOString().slice(0, 10);
const startOf = (s: string) => Date.parse(`${s}T00:00:00+05:30`);

/** Accounting export (#386): Tally vouchers and a journal for a period, a bank upload file for a run, and the ledger names. */
export function AcctExport() {
  const k = useKernel();
  const acct = useMemo(() => projectAcct(k.events), [k.events]);
  const pay = useMemo(() => projectPay(k.events, k.invoices, k.clientInvoices, Date.now()), [k.events, k.invoices, k.clientInvoices]);
  const simulated = k.workspace === 'sandbox';
  const today = isoDay(Date.now());
  const [fromS, setFrom] = useState(today.slice(0, 8) + '01');
  const [toS, setTo] = useState(today);
  const from = startOf(fromS),
    to = startOf(toS) + D;
  const s = acct.settings;
  const markets = useMemo(() => projectTaxMarkets(k.events), [k.events]);
  // with entities outside India (#559), each entity's books are exported apart; with none, everything, as before
  const [entity, setEntity] = useState('home');
  const ent = markets.entities.length ? entity : undefined;
  const vouchers = useMemo(
    () => (Number.isFinite(from) && Number.isFinite(to) && to > from ? buildVouchers({ from, to, clientInvoices: k.clientInvoices, carrierInvoices: k.invoices, runs: pay.runs as RunForExport[], settings: s, team: k.gst, carrierOf: (id) => PARTY[id], clientName: (id) => CLIENT[id]?.name, toInr: (v, c) => conv(v, c, 'INR'), markets, entity: ent }) : []),
    [from, to, k.clientInvoices, k.invoices, pay.runs, s, k.gst, markets, ent],
  );
  const totals = exportTotals(vouchers);
  const [queue, setQueue] = useState<VoucherQueue>('all');
  const shownVouchers = filterVouchers(vouchers, queue);
  const [msg, setMsg] = useState<string | null>(null);

  const log = async (kind: AcctFileKind, content: string, x: Parameters<typeof exportRecord>[2], type: string) => {
    const rec = exportRecord(kind, content, x);
    await k.record({ type: 'ACCT_EXPORTED', file: rec }, 'acct', rec.id);
    setMsg(await saveFile(x.file, content, type));
  };
  const download = async (kind: 'tally' | 'journal') => {
    if (totals.unbalanced.length) return setMsg(`Not exported: ${totals.unbalanced.join(', ')} do not balance.`);
    const meta = { from, to, simulated, generatedAt: Date.now() };
    const content = kind === 'tally' ? tallyXml(vouchers, s, meta) : journalCsv(vouchers, meta);
    await log(kind, content, { from, to, vouchers: totals.vouchers, debitInr: totals.debitInr, creditInr: totals.creditInr, simulated, file: fileName(kind, { from, to, simulated }) }, kind === 'tally' ? 'application/xml' : 'text/csv');
  };

  return (
    <div className="scroll-y h-full text-body" aria-label="Accounting export">
      <PageHead
        title="Accounting export"
        sub={
          <>
            <Intro className="" more="Approved client invoices, credit notes, carrier invoices and payment runs become Tally Prime vouchers, a journal any ERP can read, and a bank upload file for a run. Every download is recorded.">
              Approved documents as files for your accountant. Nothing is sent from here: you import or upload the file yourself.
            </Intro>
            {simulated && (
              <div className="text-small text-amber" data-testid="acct-sim">
                Practice data: these documents are simulated, and every file says so.
              </div>
            )}
          </>
        }
      />
      <div className="px-5 pb-6">
      <h2 className="mt-6 text-section font-semibold">Vouchers for a period</h2>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5">
          From <input type="date" aria-label="From" className={input} value={fromS} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex items-center gap-1.5">
          to <input type="date" aria-label="To" className={input} value={toS} onChange={(e) => setTo(e.target.value)} />
        </label>
        <span className="text-muted">dates in India</span>
        {markets.entities.length > 0 && (
          <label className="flex items-center gap-1.5">
            Books of
            <select aria-label="Entity" className={input} value={entity} onChange={(e) => setEntity(e.target.value)}>
              <option value="home">Home entity (India)</option>
              {markets.entities.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="mt-2" data-testid="acct-summary">
        {totals.vouchers} voucher{totals.vouchers === 1 ? '' : 's'}: {totals.byKind.sales} sales, {totals.byKind.credit} credit note{totals.byKind.credit === 1 ? '' : 's'}, {totals.byKind.purchase} purchase, {totals.byKind.payment} payment. Debits {inr(totals.debitInr)}, credits {inr(totals.creditInr)}
        {totals.unbalanced.length ? <span className="text-red"> · {totals.unbalanced.length} do not balance</span> : <span className="text-ok"> · every voucher balances</span>}.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn kind="solid" disabled={!totals.vouchers || !k.canWrite} title={k.canWrite ? undefined : 'Each download is recorded, which needs contributor access'} onClick={() => download('tally')}>
          Download Tally XML
        </Btn>
        <Btn kind="line" disabled={!totals.vouchers || !k.canWrite} onClick={() => download('journal')}>
          Download journal CSV
        </Btn>
        {msg && (
          <span className="self-center text-muted" data-testid="acct-msg">
            {msg}
          </span>
        )}
      </div>
      {vouchers.length > 0 && (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="Vouchers queue">
            {(
              [
                ['attention', 'Needs attention', 'Queue: vouchers that do not balance'],
                ['sales', 'Sales', 'Queue: sales vouchers'],
                ['credit', 'Credit notes', 'Queue: credit-note vouchers'],
                ['purchase', 'Purchase', 'Queue: purchase vouchers'],
                ['payment', 'Payment', 'Queue: payment vouchers'],
                ['all', 'All vouchers', 'Queue: every voucher in the period'],
              ] as [VoucherQueue, string, string][]
            ).map(([val, label, aria]) => (
              <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-2 text-[12px] text-muted" data-testid="acct-queue-count">
              {shownVouchers.length} of {vouchers.length} shown
            </span>
          </div>
          {shownVouchers.length === 0 ? (
            <p className="mt-1 text-muted">No voucher in this queue.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="mt-2 w-full min-w-[680px] max-w-[960px]" aria-label="Vouchers">
                <thead className="text-left text-[11.5px] text-muted">
                  <tr className="border-b border-line">
                    <th className="py-1 font-normal">Date</th>
                    <th className="font-normal">Type</th>
                    <th className="font-normal">Number</th>
                    <th className="font-normal">Party</th>
                    <th className="font-normal">Ledger lines</th>
                    <th className="text-right font-normal">Debits = credits</th>
                  </tr>
                </thead>
                <tbody>
                  {shownVouchers.slice(0, 40).map((v) => (
                    <tr key={v.kind + v.sourceId} className="tnum border-b border-line2 align-top [&>td]:py-1.5">
                      <td className="whitespace-nowrap pr-3">{day(v.date)}</td>
                      <td>{VOUCHER_TYPE[v.kind]}</td>
                      <td className="mono">{v.number}</td>
                      <td>{v.party}</td>
                      <td className="text-[12px] text-muted">{v.lines.map((l) => `${l.ledger} ${l.debit ? 'Dr' : 'Cr'} ${inr(l.debit || l.credit)}`).join(' · ')}</td>
                      <td className={cx('text-right', balanced(v) ? 'text-ok' : 'text-red')}>{inr(debits(v))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {shownVouchers.length > 40 && <p className="mt-1 text-muted">and {shownVouchers.length - 40} more {queue === 'all' ? 'in the files' : 'in this queue'}.</p>}
      {!vouchers.length && <p className="mt-1 text-muted">No approved documents dated in this period.</p>}

      <LayoutFiles vouchers={vouchers} from={from} to={to} settings={s} simulated={simulated} unbalanced={totals.unbalanced} onFile={log} />
      <BankFile runs={pay.runs as RunForExport[]} settings={s} simulated={simulated} onFile={log} />
      <LedgerSettings settings={s} partyIds={[...new Set(k.invoices.map((i) => i.partyId))]} clientIds={[...new Set(k.clientInvoices.map((i) => i.clientId))]} setBy={acct.setBy ? `${k.nameOf(acct.setBy)}, ${day(acct.setAt ?? 0)}` : undefined} />

      <h2 className="mt-6 text-section font-semibold">Downloads recorded</h2>
      {acct.exports.length ? (
        <ul className="mt-1 space-y-0.5" aria-label="Downloads recorded">
          {acct.exports.slice(0, 10).map((x) => (
            <li key={x.id + x.at} className="text-[12px]">
              <span className="mono">{x.file}</span> · {x.vouchers} voucher{x.vouchers === 1 ? '' : 's'}, {inr(x.debitInr)} · {x.simulated ? 'simulated' : 'live'} · {k.nameOf(x.by)}, {day(x.at)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-muted">Nothing downloaded yet.</p>
      )}
      </div>
    </div>
  );
}

function BankFile({ runs, settings, simulated, onFile }: { runs: RunForExport[]; settings: AcctSettings; simulated: boolean; onFile: (kind: AcctFileKind, content: string, x: Parameters<typeof exportRecord>[2], type: string) => Promise<void> }) {
  const k = useKernel();
  const approved = runs.filter((r) => r.status === 'approved');
  const [runId, setRunId] = useState('');
  const run = approved.find((r) => r.id === runId) ?? approved[0];
  const presets = presetsOf(settings);
  const [presetId, setPresetId] = useState(presets[0].id);
  const preset = presets.find((p) => p.id === presetId) ?? presets[0];
  const [cols, setCols] = useState<BankColumn[]>(preset.columns);
  const [name, setName] = useState('');
  // a new projection on every event gives a new object: reset the columns only when the layout itself changes
  const presetKey = JSON.stringify(preset);
  useEffect(() => setCols(preset.columns), [presetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const invoiceOf = (id: string) => k.invoices.find((i) => i.id === id);
  const file = run ? bankCsv(run, invoiceOf, { ...preset, columns: cols }, settings, (id) => PARTY[id]?.name, simulated) : null;
  const setCol = (i: number, c: Partial<BankColumn>) => setCols(cols.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const savePreset = async () => {
    const id = `team_${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)}`;
    await k.record({ type: 'ACCT_SETTINGS_SET', settings: cleanAcctSettings({ ...settings, presets: [...settings.presets.filter((p) => p.id !== id), { id, name: name.trim(), columns: cols }] }) }, 'acct', `settings:${Date.now()}`);
    setPresetId(id);
    setName('');
  };
  return (
    <>
      <h2 className="mt-6 text-section font-semibold">Bank upload file for a payment run</h2>
      <p className="mt-1 max-w-[960px] text-muted">One row per carrier in an approved run, paid the net of any TDS. Banks differ: check the columns against your bank’s own template before the first upload, and edit them here.</p>
      {!approved.length ? (
        <p className="mt-1 text-muted">No approved payment run yet (Payables & cash).</p>
      ) : (
        <div className="mt-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Payment run" className={input} value={run?.id} onChange={(e) => setRunId(e.target.value)}>
              {approved.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.number}, to pay {day(r.payOn)}
                </option>
              ))}
            </select>
            <select aria-label="Bank layout" className={input} value={preset.id} onChange={(e) => setPresetId(e.target.value)}>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <Btn
              kind="solid"
              disabled={!file || !!file.errors.length || !k.canWrite}
              onClick={() => run && file && onFile('bank', file.csv, { runId: run.id, presetId: preset.id, vouchers: file.rows, debitInr: file.totalInr, creditInr: file.totalInr, simulated, file: fileName('bank', { run: run.number, simulated }) }, 'text/csv')}
            >
              Download bank file
            </Btn>
          </div>
          {file && (
            <p data-testid="bank-summary">
              {file.rows} payee{file.rows === 1 ? '' : 's'}, {inr(file.totalInr)} in all.
              {file.missing.length > 0 && <span className="text-amber"> No bank details recorded for {file.missing.map((id) => PARTY[id]?.name ?? id).join(', ')}: their account and IFSC are left blank. Add them under Ledger names and bank details.</span>}
              {file.errors.map((e) => (
                <span key={e} className="text-red">
                  {' '}
                  {e}
                </span>
              ))}
            </p>
          )}
          <table className="w-full max-w-[820px]" aria-label="Bank file columns">
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">Column heading</th>
                <th className="font-normal">What goes in it</th>
                <th className="font-normal">Fixed text</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cols.map((c, i) => (
                <tr key={i} className="border-b border-line2">
                  <td className="py-1">
                    <input aria-label={`Heading ${i + 1}`} className={cx(input, 'w-[200px]')} value={c.header} onChange={(e) => setCol(i, { header: e.target.value })} />
                  </td>
                  <td>
                    <select aria-label={`Field ${i + 1}`} className={input} value={c.field} onChange={(e) => setCol(i, { field: e.target.value as BankField })}>
                      {BANK_FIELDS.map((f) => (
                        <option key={f} value={f}>
                          {BANK_FIELD_LABEL[f]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{c.field === 'fixed' && <input aria-label={`Fixed text ${i + 1}`} className={cx(input, 'w-[120px]')} value={c.value ?? ''} onChange={(e) => setCol(i, { value: e.target.value })} />}</td>
                  <td className="text-right">
                    <button className="text-[12px] text-muted hover:underline" onClick={() => setCols(cols.filter((_, j) => j !== i))}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center gap-2">
            <Btn onClick={() => setCols([...cols, { header: 'New column', field: 'fixed', value: '' }])}>Add a column</Btn>
            <Btn onClick={() => setCols(preset.columns)}>Undo changes</Btn>
            <input aria-label="Layout name" placeholder="Name, e.g. our bank" className={cx(input, 'w-[180px]')} value={name} onChange={(e) => setName(e.target.value)} />
            <Btn kind="line" disabled={!k.can('ACCT_SETTINGS_SET') || !name.trim() || !cols.length} title={k.can('ACCT_SETTINGS_SET') ? undefined : 'Saving a layout for the team needs admin access; changes here still apply to your download'} onClick={savePreset}>
              Save layout for the team
            </Btn>
          </div>
        </div>
      )}
    </>
  );
}

function LedgerSettings({ settings, partyIds, clientIds, setBy }: { settings: AcctSettings; partyIds: string[]; clientIds: string[]; setBy?: string }) {
  const k = useKernel();
  const admin = k.can('ACCT_SETTINGS_SET');
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<AcctSettings>(settings);
  const [pay, setPay] = useState<Record<string, { account: string; ifsc: string; email: string }>>({});
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    setD(settings);
    setPay(Object.fromEntries(Object.entries(settings.payees).map(([id, p]) => [id, { account: p.account, ifsc: p.ifsc, email: p.email ?? '' }])));
  }, [JSON.stringify(settings)]); // eslint-disable-line react-hooks/exhaustive-deps
  const payErr = Object.entries(pay)
    .filter(([, p]) => p.account || p.ifsc)
    .map(([id, p]) => [id, payeeErrors(p)] as const)
    .filter(([, e]) => e.length);
  const save = async () => {
    const payees = Object.fromEntries(Object.entries(pay).filter(([, p]) => p.account || p.ifsc).map(([id, p]) => [id, { account: p.account, ifsc: p.ifsc, ...(p.email ? { email: p.email } : {}) }]));
    await k.record({ type: 'ACCT_SETTINGS_SET', settings: cleanAcctSettings({ ...d, payees }) }, 'acct', `settings:${Date.now()}`);
    setSaved('Saved.');
  };
  const party = (key: string, v: string) => setD({ ...d, parties: { ...d.parties, [key]: v } });
  return (
    <>
      <h2 className="mt-6 flex items-center gap-2 text-section font-semibold">
        Ledger names and bank details
        <button className="text-[12px] font-normal text-ai hover:underline" onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </h2>
      <p className="mt-1 max-w-[960px] text-muted">
        Set once for the team, to match the ledgers in your books. {admin ? 'Only admins change them.' : 'Only an admin can change them.'} {setBy ? `Last set by ${setBy}.` : 'Not set yet: the names below are the starting ones.'}
      </p>
      {open && (
        <fieldset disabled={!admin} className="mt-2 space-y-3" aria-label="Ledger names">
          <div className="grid max-w-[820px] grid-cols-1 gap-x-4 gap-y-1 md:grid-cols-2">
            {LEDGER_KEYS.map((key) => (
              <label key={key} className="flex items-center justify-between gap-2">
                <span className="text-muted">{LEDGER_LABEL[key]}</span>
                <input aria-label={LEDGER_LABEL[key]} className={cx(input, 'w-[220px]')} value={d.ledgers[key]} onChange={(e) => setD({ ...d, ledgers: { ...d.ledgers, [key]: e.target.value } })} />
              </label>
            ))}
            <label className="flex items-center justify-between gap-2">
              <span className="text-muted">Income ledger for warehousing (SAC 9967)</span>
              <input aria-label="Income ledger for SAC 9967" className={cx(input, 'w-[220px]')} placeholder={d.ledgers.sales} value={d.sacSales['9967'] ?? ''} onChange={(e) => setD({ ...d, sacSales: { ...d.sacSales, '9967': e.target.value } })} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-muted">Company name in Tally (blank: the open company)</span>
              <input aria-label="Company name in Tally" className={cx(input, 'w-[220px]')} value={d.company ?? ''} onChange={(e) => setD({ ...d, company: e.target.value })} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-muted">SAP company code</span>
              <input aria-label="SAP company code" className={cx(input, 'w-[220px]')} value={d.sapCompanyCode ?? ''} onChange={(e) => setD({ ...d, sapCompanyCode: e.target.value })} />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-muted">Our account number, for bank files</span>
              <input aria-label="Our account number" className={cx(input, 'w-[220px]')} value={d.bankAccount ?? ''} onChange={(e) => setD({ ...d, bankAccount: e.target.value })} />
            </label>
          </div>
          <details className="max-w-[820px]">
            <summary className="cursor-pointer text-muted">Account codes for QuickBooks, Xero and SAP files (blank: the ledger name)</summary>
            <div className="mt-1 grid grid-cols-1 gap-x-4 gap-y-1 md:grid-cols-2">
              {[...new Set(LEDGER_KEYS.map((key) => d.ledgers[key]))].map((ledger) => (
                <label key={ledger} className="flex items-center justify-between gap-2">
                  <span className="text-muted">{ledger}</span>
                  <input aria-label={`Account code for ${ledger}`} className={cx(input, 'w-[120px]')} value={d.codes?.[ledger] ?? ''} onChange={(e) => setD({ ...d, codes: { ...(d.codes ?? {}), [ledger]: e.target.value } })} />
                </label>
              ))}
            </div>
          </details>
          {clientIds.length > 0 && (
            <table className="w-full max-w-[820px]" aria-label="Client ledgers">
              <thead className="text-left text-[11.5px] text-muted">
                <tr className="border-b border-line">
                  <th className="py-1 font-normal">Client</th>
                  <th className="font-normal">Ledger name (blank: the client’s name)</th>
                </tr>
              </thead>
              <tbody>
                {clientIds.map((id) => (
                  <tr key={id} className="border-b border-line2">
                    <td className="py-1">{CLIENT[id]?.name ?? id}</td>
                    <td>
                      <input aria-label={`Ledger for ${CLIENT[id]?.name ?? id}`} className={cx(input, 'w-[240px]')} placeholder={CLIENT[id]?.name ?? id} value={d.parties[`client:${id}`] ?? ''} onChange={(e) => party(`client:${id}`, e.target.value)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {partyIds.length > 0 && (
            <table className="w-full max-w-[960px]" aria-label="Carrier ledgers and bank details">
              <thead className="text-left text-[11.5px] text-muted">
                <tr className="border-b border-line">
                  <th className="py-1 font-normal">Carrier</th>
                  <th className="font-normal">Ledger name</th>
                  <th className="font-normal">Account number</th>
                  <th className="font-normal">IFSC</th>
                  <th className="font-normal">Email for advice</th>
                </tr>
              </thead>
              <tbody>
                {partyIds.map((id) => {
                  const p = pay[id] ?? { account: '', ifsc: '', email: '' };
                  const set = (x: Partial<typeof p>) => setPay({ ...pay, [id]: { ...p, ...x } });
                  const err = payErr.find(([pid]) => pid === id)?.[1];
                  return (
                    <tr key={id} className="border-b border-line2 align-top">
                      <td className="py-1">{PARTY[id]?.name ?? id}</td>
                      <td>
                        <input aria-label={`Ledger for ${PARTY[id]?.name ?? id}`} className={cx(input, 'w-[200px]')} placeholder={PARTY[id]?.name ?? id} value={d.parties[`carrier:${id}`] ?? ''} onChange={(e) => party(`carrier:${id}`, e.target.value)} />
                      </td>
                      <td>
                        <input aria-label={`Account number for ${PARTY[id]?.name ?? id}`} inputMode="numeric" className={cx(input, 'w-[150px]')} value={p.account} onChange={(e) => set({ account: e.target.value })} />
                        {err && <div className="text-[11.5px] text-red">{err.join(' ')}</div>}
                      </td>
                      <td>
                        <input aria-label={`IFSC for ${PARTY[id]?.name ?? id}`} className={cx(input, 'w-[110px]')} value={p.ifsc} onChange={(e) => set({ ifsc: e.target.value })} />
                      </td>
                      <td>
                        <input aria-label={`Email for ${PARTY[id]?.name ?? id}`} className={cx(input, 'w-[180px]')} value={p.email} onChange={(e) => set({ email: e.target.value })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <div className="flex items-center gap-2">
            <Btn kind="solid" disabled={!admin || payErr.length > 0} onClick={save}>
              Save ledger names
            </Btn>
            {payErr.length > 0 && <span className="text-red">Fix the bank details marked above first.</span>}
            {saved && <span className="text-ok">{saved}</span>}
          </div>
        </fieldset>
      )}
    </>
  );
}

/** QuickBooks Online, Xero and SAP journal files (#559): the same vouchers in each system's import layout, editable like the bank layouts. */
function LayoutFiles({ vouchers, from, to, settings, simulated, unbalanced, onFile }: { vouchers: Voucher[]; from: number; to: number; settings: AcctSettings; simulated: boolean; unbalanced: string[]; onFile: (kind: AcctFileKind, content: string, x: Parameters<typeof exportRecord>[2], type: string) => Promise<void> }) {
  const k = useKernel();
  const presets = journalPresetsOf(settings);
  const [presetId, setPresetId] = useState(presets[0].id);
  const preset = presets.find((p) => p.id === presetId) ?? presets[0];
  const [cols, setCols] = useState<JournalColumn[]>(preset.columns);
  const [dateStyle, setDateStyle] = useState<DateStyle>(preset.dateStyle);
  const [name, setName] = useState('');
  const presetKey = JSON.stringify(preset);
  useEffect(() => {
    setCols(preset.columns);
    setDateStyle(preset.dateStyle);
  }, [presetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = { ...preset, columns: cols, dateStyle };
  const file = vouchers.length ? layoutCsv(vouchers, live, settings, { from, to, simulated, generatedAt: Date.now() }) : null;
  const setCol = (i: number, c: Partial<JournalColumn>) => setCols(cols.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const download = async () => {
    if (!file) return;
    if (unbalanced.length || !file.balanced) return;
    await onFile(preset.base, file.csv, { from, to, presetId: preset.id, vouchers: vouchers.length, debitInr: file.debitInr, creditInr: file.creditInr, simulated, file: fileName(preset.base, { from, to, simulated }) }, 'text/csv');
  };
  const savePreset = async () => {
    const id = `team_${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)}`;
    await k.record({ type: 'ACCT_SETTINGS_SET', settings: cleanAcctSettings({ ...settings, journalPresets: [...(settings.journalPresets ?? []).filter((p) => p.id !== id), { id, name: name.trim(), base: preset.base, dateStyle, columns: cols }] }) }, 'acct', `settings:${Date.now()}`);
    setPresetId(id);
    setName('');
  };
  return (
    <>
      <h2 className="mt-6 text-section font-semibold">QuickBooks Online, Xero and SAP journal files</h2>
      <p className="mt-1 max-w-[960px] text-muted">
        The same vouchers, one row per ledger line, in each system’s journal import layout, amounts in rupees. Client and carrier lines go to the receivable and payable accounts with the party as name. Import templates change and every set-up differs: check the columns against your system’s own template before the first import, edit them here, and save the layout for the team. A simulated file starts with a line that stops an import.
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <select aria-label="Journal layout" className={input} value={preset.id} onChange={(e) => setPresetId(e.target.value)}>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select aria-label="Date style" className={input} value={dateStyle} onChange={(e) => setDateStyle(e.target.value as DateStyle)}>
          {DATE_STYLES.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <Btn kind="solid" disabled={!file || !file.balanced || unbalanced.length > 0 || !k.canWrite} onClick={download}>
          Download {preset.base === 'quickbooks' ? 'QuickBooks' : preset.base === 'xero' ? 'Xero' : 'SAP'} file
        </Btn>
        {file && (
          <span data-testid="layout-summary" className={file.balanced ? 'text-ok' : 'text-red'}>
            {file.rows} row{file.rows === 1 ? '' : 's'}: debits {inr(file.debitInr)}, credits {inr(file.creditInr)}
            {file.balanced ? ', balanced' : ', not balanced'}.
          </span>
        )}
      </div>
      <table className="mt-1 w-full max-w-[820px]" aria-label="Journal file columns">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal">Column heading</th>
            <th className="font-normal">What goes in it</th>
            <th className="font-normal">Fixed text</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {cols.map((c, i) => (
            <tr key={i} className="border-b border-line2">
              <td className="py-1">
                <input aria-label={`Journal heading ${i + 1}`} className={cx(input, 'w-[200px]')} value={c.header} onChange={(e) => setCol(i, { header: e.target.value })} />
              </td>
              <td>
                <select aria-label={`Journal field ${i + 1}`} className={input} value={c.field} onChange={(e) => setCol(i, { field: e.target.value as JournalField })}>
                  {JOURNAL_FIELDS.map((f) => (
                    <option key={f} value={f}>
                      {JOURNAL_FIELD_LABEL[f]}
                    </option>
                  ))}
                </select>
              </td>
              <td>{c.field === 'fixed' && <input aria-label={`Journal fixed text ${i + 1}`} className={cx(input, 'w-[120px]')} value={c.value ?? ''} onChange={(e) => setCol(i, { value: e.target.value })} />}</td>
              <td className="text-right">
                <button className="text-[12px] text-muted hover:underline" onClick={() => setCols(cols.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Btn onClick={() => setCols([...cols, { header: 'New column', field: 'fixed', value: '' }])}>Add a column</Btn>
        <Btn onClick={() => (setCols(preset.columns), setDateStyle(preset.dateStyle))}>Undo changes</Btn>
        <input aria-label="Journal layout name" placeholder="Name, e.g. our QuickBooks" className={cx(input, 'w-[180px]')} value={name} onChange={(e) => setName(e.target.value)} />
        <Btn kind="line" disabled={!k.can('ACCT_SETTINGS_SET') || !name.trim() || !cols.length} title={k.can('ACCT_SETTINGS_SET') ? undefined : 'Saving a layout for the team needs admin access; changes here still apply to your download'} onClick={savePreset}>
          Save layout for the team
        </Btn>
      </div>
    </>
  );
}
