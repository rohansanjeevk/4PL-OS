// The ML bench's third question, unusual carrier invoices (#939). The table and the scoring are kernel/mlinvoice.ts; the
// forest runs behind the seam in kernel/mlengine.ts. A list for a person to look at: nothing is held, disputed or
// approved from here. Internal only, like everything else about what carriers charge.
import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { money, simInvoices } from '@/kernel/audit';
import { mlEngine } from '@/kernel/mlengine';
import { DIMENSION, INVOICE_FOUND, rateText } from '@/kernel/metrics';
import { buildInvoices, INVOICE_INPUTS, judgeInvoices, MIN_INVOICES, standouts, type InvoiceCheck, type InvoiceTable, type Standout } from '@/kernel/mlinvoice';
import { invoiceRun } from '@/kernel/mlwatch';
import type { ShipmentState } from '@/kernel/types';
import { PARTY } from '@/kernel/ref';
import { Btn, cx, Intro, PageHead, Stat } from './bits';
import { Def } from './Explore';
import { day } from './format';
import { KeepWatch } from './MlWatches';
import { useUi } from './Shell';
import { BAR_MODEL, BAR_SIMPLE, cap, DIFFERENCE, Foot, ML_SEED, Questions, Steps, usePractice, type Asked } from './mlbits';

const STEPS = ['Question', 'Your data', 'Compare', 'Result', 'Past check'] as const;
const FIRST = 10; // rows in view before "Show all"
const PRACTICE_INVOICES = 200;
const invoices_ = (n: number) => `${n.toLocaleString('en-IN')} invoice${n === 1 ? '' : 's'}`;

interface Done {
  list: Standout[];
  check: InvoiceCheck;
}

export function MlInvoice({ ships, watches, start: _, ...asked }: { ships: Map<string, ShipmentState> } & Asked) {
  const k = useKernel();
  const ui = useUi();
  const [step, setStep] = useState(0);
  const [table, setTable] = useState<InvoiceTable | null>(null);
  const [out, setOut] = useState<Done | null>(null);
  const [busy, setBusy] = useState<'invoices' | 'run' | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const practice = usePractice(k, setNote, () => setTable(null));
  const look = () => {
    setTable(buildInvoices(k.invoices, ships));
    setOut(null);
    setNote(null);
    setStep(1);
  };
  const addInvoices = async () => {
    setBusy('invoices');
    setNote(null);
    try {
      const invs = simInvoices(k.shipments, k.contractFor, k.invoices, Date.now(), PRACTICE_INVOICES);
      // in batches: one stored document holds at most 256 KB
      for (let i = 0; i < invs.length; i += 50) await k.addInvoices(invs.slice(i, i + 50), 'sim');
      setNote(invs.length ? `${invs.length} practice invoices added. Look at the data again to use them.` : k.rateCards.size ? 'No delivered shipment is waiting for an invoice. Add practice shipments first.' : 'Practice invoices need rate cards. Publish the sample ones in Freight audit first.');
      if (invs.length) setTable(null);
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The practice invoices could not be added.');
    } finally {
      setBusy(null);
    }
  };
  const run = async () => {
    if (!table) return;
    setBusy('run');
    setNote(null);
    try {
      const fit = await mlEngine().unusual(table.rows.map((r) => r.x), ML_SEED.invoice);
      const check = judgeInvoices(table, fit);
      setOut({ check, list: standouts(table, fit, check.used) });
      setStep(3);
    } catch (e) {
      setNote(`The comparison stopped: ${e instanceof Error ? e.message : 'unknown error'}. Nothing was changed.`);
    } finally {
      setBusy(null);
    }
  };

  const n = out?.list.length ?? 0;
  const used = out ? out.check[out.check.used] : null;
  const headline = step < 3 || !out || !used ? 'Which carrier invoices look unusual?' : step === 3 ? `${n} open invoice${n === 1 ? ' stands' : 's stand'} out from ${n === 1 ? 'its' : 'their'} peers` : `Of the ${used.n} most unusual, ${used.found} had something found`;
  const reach = out ? 4 : table && !table.short ? 2 : table ? 1 : 0;

  return (
    <div data-testid="ml-bench" aria-label="ML bench">
      <PageHead title={headline} eyebrow="ML bench" sub={k.workspace === 'sandbox' ? <span className="text-amber">Practice data: these invoices are simulated.</span> : 'From this team’s own carrier invoices. Internal: never shown to a client.'} />
      <Steps steps={STEPS} at={step} reach={reach} go={setStep} />
      <div className="max-w-[1100px] px-5 py-4 text-body">
        {step === 0 && (
          <>
            {watches}
            <Intro more={<>The freight audit checks each line against the contract. This looks at it another way: is the whole invoice like others from the same carrier on the same lane? It can point at things a contract check has no rule for. It changes no other figure in the app, and holds, disputes or approves nothing.</>}>
              Find invoices worth a second look in five short steps. The settings are already chosen. The date, client and mode filters above do not apply here.
            </Intro>
            <Questions {...asked} />
            <Foot>
              <Btn kind="solid" onClick={look}>
                Look at the data
              </Btn>
            </Foot>
          </>
        )}

        {step === 1 && !table && (
          <Foot>
            <Btn kind="solid" onClick={look}>
              Look at the data again
            </Btn>
          </Foot>
        )}
        {step === 1 && table && (
          <>
            {table.short ? (
              <div className="rounded-card border border-line bg-raise p-4" role="status">
                <div className="text-section font-semibold">Not enough invoices yet</div>
                <p className="mt-1 text-muted">
                  {table.short} {k.canSimulate ? 'Add practice shipments, then practice invoices for them.' : 'It fills in as carrier invoices arrive in Freight audit.'}
                </p>
              </div>
            ) : (
              <p>There is enough to compare: at least {MIN_INVOICES} carrier invoices tied to a shipment.</p>
            )}
            <div className="stat-row mt-4 overflow-hidden rounded-card border border-line bg-raise">
              <Stat label="Invoices to compare" value={table.rows.length.toLocaleString('en-IN')} sub={table.unmatched ? `${table.unmatched} more match no shipment` : 'tied to a shipment'} />
              <Stat label="Waiting for a decision" value={table.rows.filter((r) => r.open).length} sub="not approved or disputed" />
              <Stat label="With something found" value={table.rows.length ? INVOICE_FOUND.format(table.found / table.rows.length) : '—'} sub={`${invoices_(table.found)}, by the audit or a person`} />
              <Stat label="Period" value={table.rows.length ? `${Math.max(1, Math.round((table.rows[table.rows.length - 1].date - table.rows[0].date) / 864e5))} days` : '—'} sub={table.rows.length ? `${day(table.rows[0].date)} to ${day(table.rows[table.rows.length - 1].date)}` : 'none yet'} />
            </div>
            <h2 className="mt-5 text-section font-semibold">What is compared</h2>
            <p className="mt-0.5 text-muted">Each invoice against others from the same carrier on the same lane, or any carrier on the lane when there are few. What the audit found is not used; it is kept for the past check.</p>
            <ul className="mt-2 grid max-w-[860px] gap-x-6 gap-y-1 sm:grid-cols-2">
              {INVOICE_INPUTS.map((i) => (
                <li key={i.id}>{i.label}</li>
              ))}
            </ul>
            <Foot>
              {!table.short && (
                <Btn kind="solid" onClick={() => setStep(2)}>
                  Use this data
                </Btn>
              )}
              {k.canSimulate && (
                <Btn kind="line" disabled={busy !== null || practice.adding || !k.canWrite} onClick={addInvoices}>
                  {busy === 'invoices' ? 'Adding practice invoices…' : 'Add practice invoices'}
                </Btn>
              )}
              {practice.button(false, busy !== null)}
            </Foot>
          </>
        )}

        {step === 2 && table && (
          <>
            <p>The bench tries two ways of ranking {invoices_(table.rows.length)}: a trained model that looks at everything at once, and simply how far each bill is above its peers. It uses the model only if it would have pointed at clearly more invoices where something was found.</p>
            <Intro className="mt-2 text-muted" more={<>{mlEngine().unusualLabel}. It measures how easily each invoice is set apart from the rest, high or low, and is never told what was found. The same invoices give the same answer each time. Each is compared with earlier and later ones.</>}>
              It runs in the background on this computer and takes a moment.
            </Intro>
            <Foot>
              <Btn kind="solid" disabled={busy !== null} onClick={run}>
                {busy === 'run' ? 'Comparing…' : 'Find unusual invoices'}
              </Btn>
            </Foot>
          </>
        )}

        {step === 3 && out && <Result out={out} onCheck={() => setStep(4)} onAudit={() => ui.go('audit')} />}
        {step === 4 && out && <PastCheck c={out.check} />}
        {step >= 3 && out && <KeepWatch recipe={{ q: 'invoice' }} run={invoiceRun(out.list, out.check)} />}
        {note && (
          <p role="status" className="mt-4 text-muted">
            {note}
          </p>
        )}
      </div>
    </div>
  );
}

const SIMPLE = 'how far each bill is above its peers';
/** One line on which way is used and why, the same on the result and the past check. */
function verdict(c: InvoiceCheck): string {
  const v = c.change.verdict;
  if (v === 'better') return `The trained model pointed at clearly more invoices with something found than ranking by ${SIMPLE}, so the list uses the model.`;
  if (v === 'worse') return `Ranking by ${SIMPLE} pointed at clearly more invoices with something found than the trained model, so the list uses that.`;
  if (v === 'few') return `Too few invoices to say whether the trained model beats ranking by ${SIMPLE}, so the list uses the simpler ranking.`;
  return `The gap between the trained model and ranking by ${SIMPLE} is too small to be sure of, so the list uses the simpler ranking.`;
}

function Result({ out: { list, check }, onCheck, onAudit }: { out: Done; onCheck: () => void; onAudit: () => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, FIRST);
  const passed = list.filter((x) => !x.row.found).length;
  return (
    <>
      <p>
        {verdict(check)}{' '}
        <button type="button" className="font-medium text-ai hover:underline" onClick={onCheck}>
          See the past check
        </button>
      </p>
      {list.length ? (
        <>
          <p className="mt-2">
            <b>Unusual is not wrong.</b> {passed ? `On ${passed} of these the freight audit found nothing, so they are the ones this list adds.` : 'The audit has already found something on every one of these.'}
          </p>
          <div className="scroll-x mt-3">
            <table className="w-full min-w-[720px]" aria-label="Invoices that stand out">
              <thead>
                <tr className="border-b border-line text-left text-small text-muted">
                  <th className="py-1.5 font-medium">Invoice</th>
                  <th className="font-medium">Carrier and lane</th>
                  <th className="pr-4 text-right font-medium">Before tax</th>
                  <th className="font-medium">What stands out</th>
                  <th className="font-medium">Audit</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ row, why }) => (
                  <tr key={row.id} className="border-b border-line2 align-baseline">
                    <td className="tnum py-1.5 pr-3">
                      <span className="block whitespace-nowrap font-medium">{row.number}</span>
                      <span className="block whitespace-nowrap text-small text-muted">{day(row.date)}</span>
                    </td>
                    <td className="pr-3">
                      <span className="block">{PARTY[row.partyId]?.name ?? row.partyId}</span>
                      <span className="block text-small text-muted">{DIMENSION.lane.label(row.lane)}</span>
                    </td>
                    <td className="tnum whitespace-nowrap pr-4 text-right">{money(row.billedInr, 'INR')}</td>
                    <td className="pr-3">
                      {cap(why.join('; ') || 'no single thing')}
                      <span className="block text-small text-muted">
                        {row.peers} peers: {row.peerKind === 'carrier' ? 'same carrier and lane' : row.peerKind === 'lane' ? 'same lane, any carrier' : 'same mode, any lane'}
                      </span>
                    </td>
                    <td className={cx('whitespace-nowrap', !row.found && 'text-muted')}>{row.found ? 'Something found' : 'Nothing found'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="mt-3 text-muted">No invoice waiting for a decision is among the most unusual fifth.</p>
      )}
      <Foot>
        {list.length > FIRST && <Btn onClick={() => setAll(!all)}>{all ? `Show the first ${FIRST}` : `Show all ${list.length}`}</Btn>}
        <Btn onClick={onAudit}>Open Freight audit</Btn>
      </Foot>
    </>
  );
}

function PastCheck({ c }: { c: InvoiceCheck }) {
  const bars = [
    { label: 'Ranked by the trained model', used: c.used === 'model', found: c.model.found, n: c.model.n, colour: BAR_MODEL },
    { label: 'Ranked by bill above peers', used: c.used === 'simple', found: c.simple.found, n: c.simple.n, colour: BAR_SIMPLE },
    { label: 'All invoices', used: false, found: c.found, n: c.tested, colour: '#8a8a86' },
  ];
  return (
    <>
      <p>
        Neither way was told what the audit or a person found. Something was found on {c.found} of {invoices_(c.tested)}; a useful ranking puts more of those in its top fifth than their share of all invoices.
      </p>
      <h2 className="mt-4 text-section font-semibold">
        Checking the most unusual fifth
        <Def name={INVOICE_FOUND.name} text={INVOICE_FOUND.definition} />
      </h2>
      <div className="mt-2 grid max-w-[860px] gap-2" role="list" aria-label="Invoices with something found">
        {bars.map((b) => (
          <div key={b.label} role="listitem" className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[250px_minmax(0,1fr)_170px] sm:items-center" title={rateText(b.found, b.n)}>
            <span>
              {b.label}
              {b.used && <span className="text-muted"> (used)</span>}
            </span>
            <span className="h-3.5 rounded-label bg-sel">
              <span className="block h-full rounded-label" style={{ width: `${b.n ? (b.found / b.n) * 100 : 0}%`, background: b.colour }} />
            </span>
            <span className="tnum sm:text-right">
              <b>{b.n ? INVOICE_FOUND.format(b.found / b.n) : '—'}</b> ({b.found} of {b.n})
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3" data-testid="ml-verdict">
        <b>{DIFFERENCE[c.change.verdict]}.</b> {verdict(c)}
      </p>
      <p className="mt-2 text-small text-muted">This only counts what was found. An unusual invoice nobody has questioned counts as a miss here, even if it should have been.</p>
    </>
  );
}
