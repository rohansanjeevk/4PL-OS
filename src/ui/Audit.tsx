import { csvCell } from '@/kernel/feed';
import { describe, example, parseSchedule, type Schedule } from '@/kernel/freetime';
import { shown } from '@/kernel/teamkind';
import { PayablesView } from './Payables';
import { ExportXlsx } from './xlsx';
import { rateCardSheet } from '@/kernel/sheets';
import { ComplianceView } from './Compliance';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Billing } from './Billing';
// the accounting export (#386) loads when its tab is opened
const AcctExport = lazy(() => import('./AcctExport').then((m) => ({ default: m.AcctExport })));
// the money flow (#1076) loads when it is chosen
const MoneyFlow = lazy(() => import('./MoneyFlow').then((m) => ({ default: m.MoneyFlow })));
// every invoice from arrival to outcome (#1403) loads when its tab is opened
const BeforePaying = lazy(() => import('./BeforePaying').then((m) => ({ default: m.BeforePaying })));
// how this person usually decides a charge like this (#1413) loads with an invoice in review
const InvoiceHabit = lazy(() => import('./HabitLines').then((m) => ({ default: m.InvoiceHabit })));
import { PriceSteps } from './PriceSteps';
import { InvoiceScene } from './InvoiceScene';
import { Dnd } from './Dnd';
import { ContractReader } from './ContractReader';
import { Claims } from './Claims';
import { CardTermsEditor, CardTermsText, DieselPrices } from './CardTerms';
import { CardMarketLine, InvoiceMarketNotes } from './MarketBeside';
import { ShouldCostCard, ShouldCostTab } from './ShouldCost';
import { peekFocus } from './noteopen';
import { BillsAtArrival, CustomsReady, EuCarbon, FinanceDesk, Loading, ProspectAudit, Recoveries } from './screens';
import { useKernel } from '@/kernel/kernel';
import type { ShipmentState } from '@/kernel/types';
import type { Lead } from './HabitLines';
import { useUi } from './Shell';
import { Btn, cx, Empty, Intro, ModeIcon, PageHead, SectionHead, Stat, useDialog } from './bits';
import { NumberBox } from './NumberBox';
import { openTab, TabNav, usePathTabs } from './paths';
import { accruedTotal, CHARGE_LABEL, chargeFromText, conv, marketCards, money, simInvoices, withArchived, type CardState, type ChargeCode, type Invoice, type InvoiceLine, type InvoiceState, type LineStatus, type RateCard } from '@/kernel/audit';
import { FX_SAMPLE, fxRate, type Ccy } from '@/kernel/orders';
import { CLIENT, LOC, PARTY, PARTIES, MODE_LABEL } from '@/kernel/ref';
import { connectorsHere, GMAIL_ONLY_IN_CLAUDE, AiError, gmailCreateDraft } from '@/kernel/ai';
import { draftDispute } from '@/kernel/aitasks';
import { hash } from '@/kernel/ids';
import { docInvoiceId, draftOf, isInvoiceItem } from '@/kernel/beforepaying';
import { settleInvoiceItem } from './invoiceitem';
import type { StagingItem } from '@/kernel/intake';
import { exactMoney } from '@/kernel/intl';
import { SIM_NOTE, buildPack, disputeRecord, flaggedLines, keptPassages, letterProblem, ruleLetter } from '@/kernel/dispute';
import { PackEvidence, PackExport } from './DisputePack';
import { invoicesMatched } from '@/kernel/metrics';
import { abs, day, rel } from './format';

type Tab = 'invoices' | 'before' | 'desk' | 'accruals' | 'cards' | 'diesel' | 'shouldcost' | 'fx' | 'billing' | 'dnd' | 'claims' | 'pay' | 'acct' | 'comply' | 'papers' | 'bills' | 'prospect' | 'recoveries' | 'eucarbon';
const inr = (v: number) => money(Math.round(v), 'INR');
/** A late invoice can bill a shipment already in the archive (#1219). */
const shipOf = (k: { shipments: Map<string, ShipmentState>; archived: Map<string, ShipmentState> }, id = '') => k.shipments.get(id) ?? k.archived.get(id);
const ST: Record<LineStatus, { label: string; tone: string }> = {
  ok: { label: 'Matches', tone: 'text-ok' },
  under: { label: 'Under contract', tone: 'text-ok' },
  pass: { label: 'Pass-through', tone: 'text-muted' },
  accepted: { label: 'Accepted', tone: 'text-ok' },
  over: { label: 'Over contract', tone: 'text-red' },
  included: { label: 'Already included', tone: 'text-red' },
  unexpected: { label: 'No contract basis', tone: 'text-red' },
  duplicate: { label: 'Duplicate', tone: 'text-red' },
  'no-evidence': { label: 'Needs evidence', tone: 'text-amber' },
  unmatched: { label: 'No shipment', tone: 'text-amber' },
};
const INV_TONE: Record<string, string> = { Clean: 'text-ok', Review: 'text-amber', Disputed: 'text-red', Approved: 'text-ok', Exported: 'text-muted' };

export function Audit() {
  const k = useKernel();
  const [tab, setTab] = useState<Tab>(() => (peekFocus('claim') ? 'claims' : 'invoices'));
  const [openId, setOpenId] = useState<string | null>(null);
  const [completing, setCompleting] = useState<StagingItem | null>(null);
  const review = k.invoices.filter((i) => i.status === 'Review').length;
  const dndHot = k.dnd.filter((b) => b.daysToCharge != null && b.daysToCharge <= 2).length;
  const draftsN = k.clientInvoices.filter((i) => i.status === 'draft').length;
  const claimsOpen = k.claims.filter((c) => c.status === 'Open' || c.status === 'Notice given' || c.status === 'Filed').length;
  const tabs: [Tab, string][] = [
    ['invoices', `Invoices${review ? ` (${review} to review)` : ''}`],
    ['before', 'Before paying'],
    ['desk', 'Finance desk'],
    ['accruals', 'Accruals'],
    ['cards', `Rate cards (${k.rateCards.size})`],
    ['diesel', 'Diesel prices'],
    ['shouldcost', 'Should-cost'],
    ['fx', 'Exchange rates'],
    ['dnd', `Demurrage and detention${dndHot ? ` (${dndHot})` : ''}`],
    ['claims', `Claims${claimsOpen ? ` (${claimsOpen} open)` : ''}`],
    ['recoveries', 'Recoveries'],
    ['eucarbon', 'EU carbon'],
    ['billing', `Client billing${draftsN ? ` (${draftsN} to approve)` : ''}`],
    ['pay', 'Payables & cash'],
    ['acct', 'Accounting export'],
    ['comply', 'Compliance'],
    ['papers', 'Customs papers'],
    ['bills', 'Bills at arrival'],
    ['prospect', 'Prospect audit'],
  ].filter(([t]) => shown(k.teamKind, 'audit', t)) as [Tab, string][];
  // a tab this kind of team does not have (#494) falls back to the first one
  useEffect(() => {
    if (!shown(k.teamKind, 'audit', tab)) setTab('invoices');
  }, [k.teamKind, tab]);
  // the path in view keeps its tabs in front and the rest behind "More" (#729)
  const split = usePathTabs('audit', tabs.map(([t]) => t), tab, setTab);
  return (
    <div className="flex h-full flex-col xl:flex-row">
      <TabNav app="audit" name="Audit views" front={split.front} more={split.more} open={tab} label={(t) => tabs.find((x) => x[0] === t)?.[1] ?? t} onTab={setTab} note="Every invoice line is checked against the contract (tender or rate card) and against our own milestone events." />
      <div className="scroll-y min-h-0 min-w-0 flex-1">
        {/* in Live an invoice can always be entered: one for a tendered load has its contract already (#1547) */}
        {tab === 'invoices' && (k.rateCards.size || k.workspace === 'live' ? <Invoices openId={openId} onRates={() => setTab('cards')} /> : <Setup />)}
        {tab === 'before' && (
          <Loading>
            <BeforePaying onOpen={(id) => (setOpenId(id), setTab('invoices'))} onComplete={setCompleting} />
          </Loading>
        )}
        {completing && <EnterInvoice init={draftOf(completing)} onEntered={(id) => settleInvoiceItem(k, completing, id)} onClose={() => setCompleting(null)} />}
        {tab === 'desk' && (
          <Loading>
            <FinanceDesk />
          </Loading>
        )}
        {tab === 'accruals' && <Accruals />}
        {tab === 'cards' && <CardsTab />}
        {tab === 'diesel' && <DieselPrices />}
        {tab === 'shouldcost' && <ShouldCostTab />}
        {tab === 'fx' && <Fx />}
        {tab === 'billing' && <Billing />}
        {tab === 'pay' && <PayablesView />}
        {tab === 'acct' && (
          <Suspense fallback={<div className="p-4 text-muted">Loading…</div>}>
            <AcctExport />
          </Suspense>
        )}
        {tab === 'comply' && <ComplianceView />}
        {tab === 'papers' && (
          <Loading>
            <CustomsReady />
          </Loading>
        )}
        {tab === 'bills' && (
          <Loading>
            <BillsAtArrival />
          </Loading>
        )}
        {tab === 'dnd' && <Dnd />}
        {tab === 'claims' && <Claims />}
        {tab === 'recoveries' && (
          <Loading>
            <Recoveries />
          </Loading>
        )}
        {tab === 'eucarbon' && (
          <Loading>
            <EuCarbon />
          </Loading>
        )}
        {tab === 'prospect' && (
          <Loading>
            <ProspectAudit />
          </Loading>
        )}
      </div>
    </div>
  );
}

function CardsTab() {
  const k = useKernel();
  const [reading, setReading] = useState(false);
  return (
    <div className="flex h-full flex-col">
      {reading ? (
        <div className="scroll-y max-h-[75%] shrink-0">
          <ContractReader onClose={() => setReading(false)} />
        </div>
      ) : (
        <PageHead title={k.rateCards.size ? `${k.rateCards.size} rate card${k.rateCards.size === 1 ? '' : 's'}` : 'Rate cards'} sub="What each carrier has agreed to charge. Reading a contract turns it into rate cards and free-time terms, checked against its text and approved by you.">
          <Btn kind="line" disabled={!k.canWrite} onClick={() => setReading(true)}>
            Read a contract
          </Btn>
        </PageHead>
      )}
      <div className="min-h-0 flex-1">{k.rateCards.size ? <Cards /> : <Setup />}</div>
    </div>
  );
}

/** Opens the screen that reads a sheet of contracted rates (#1547). */
function RateSheetButton() {
  const k = useKernel();
  const ui = useUi();
  return (
    <Btn kind="line" disabled={!k.canWrite} onClick={() => (openTab('intake', 'connect'), ui.go('intake'))}>
      Bring in a rate sheet
    </Btn>
  );
}

function Setup() {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  return (
    <Empty title="No rate cards yet">
      <p className="mb-3">Freight audit needs a contract to check invoices against. Shipments booked through tenders already have one (the accepted all-in rate). Everything else is checked against rate cards: base rates per container, kg or trip, surcharges, and the free time behind demurrage and storage.</p>
      {k.workspace === 'live' ? (
        // sample rates are for the sandbox: here a team brings its own (#1547)
        k.isAdmin ? (
          <>
            <p className="mb-3">Bring in the sheet your carriers’ rates are kept in (on the next screen, choose Rate cards), or read a contract with the button above.</p>
            <RateSheetButton />
          </>
        ) : (
          <p>Only an admin can add rate cards. Ask an admin.</p>
        )
      ) : (
        <>
          {k.isAdmin ? (
            <Btn kind="solid" disabled={busy || !k.canWrite || !k.canSimulate} title={k.canSimulate ? undefined : 'Sample rate cards are for the sandbox. In Live, add your contracted rates.'} onClick={async () => { setBusy(true); try { await k.publishCards(marketCards(Date.now()), true); } finally { setBusy(false); } }}>
              Publish rate cards from current market quotes
            </Btn>
          ) : (
            <p>Only an admin can publish rate cards. Ask an admin.</p>
          )}
          <p className="mt-2 text-small">Sample rates for every carrier on every simulated lane, valid for a year. You can edit any card afterwards; each edit is a new version.</p>
        </>
      )}
    </Empty>
  );
}

// ---------------- invoices ----------------
function Invoices({ openId, onRates }: { openId: string | null; onRates: () => void }) {
  const k = useKernel();
  const [show, setShow] = useState<'open' | 'Clean' | 'Review' | 'Disputed' | 'done'>('open');
  const [sel, setSel] = useState<string | null>(openId);
  const [flow, setFlow] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [entering, setEntering] = useState<{ init: Partial<Invoice>; item?: StagingItem } | null>(null);
  const [fromDocs, setFromDocs] = useState(false);
  const [exported, setExported] = useState<string | null>(null);
  const list = k.invoices.filter((i) => (show === 'open' ? i.status === 'Clean' || i.status === 'Review' || i.status === 'Disputed' : show === 'done' ? i.status === 'Approved' || i.status === 'Exported' : i.status === show));
  useEffect(() => {
    if ((!sel || !list.some((i) => i.id === sel)) && list.length) setSel(list[0].id);
  }, [list, sel]);
  const inv = list.find((i) => i.id === sel);
  const clean = k.invoices.filter((i) => i.status === 'Clean');
  const toReview = k.invoices.filter((i) => i.status === 'Review').length;
  const approvedNotExported = k.invoices.filter((i) => i.status === 'Approved');
  const caught = k.invoices.reduce((a, i) => a + i.overbilledInr, 0);
  const recovered = k.invoices.reduce((a, i) => a + (i.credit ? conv(i.credit, i.ccy, 'INR') : 0), 0);
  const decided = k.invoices.filter((i) => i.status === 'Approved' || i.status === 'Exported');
  const matched = invoicesMatched(k.invoices);
  const docItems = k.staging.filter((s) => isInvoiceItem(s) && s.status !== 'rejected' && !k.invoices.some((i) => i.id === docInvoiceId(s.id)));
  const sodBlocked = (i: InvoiceState) => i.usesCardsBy.some((u) => u.by === k.me && k.now - u.at < 7 * 864e5);

  return (
    <div className="flex h-full flex-col">
      <PageHead title={!k.invoices.length ? 'Carrier invoices' : toReview ? `${toReview} invoice${toReview === 1 ? '' : 's'} to review` : 'No invoice needs review'} sub="Every line is checked against the contract and our own milestone events.">
        {k.workspace !== 'live' && <Btn
          kind="line"
          disabled={!!busy || !k.canWrite || !k.canSimulate}
          title={k.canSimulate ? undefined : 'Simulated invoices are for the sandbox only'}
          onClick={async () => {
            setBusy('Generating…');
            try {
              const invs = simInvoices(k.shipments, k.contractFor, k.invoices, Date.now(), 25);
              if (invs.length) await k.addInvoices(invs, 'sim');
              setBusy(invs.length ? null : 'No delivered shipments are waiting for an invoice yet.');
            } catch {
              setBusy(null);
            }
          }}
        >
          Simulate carrier invoices
        </Btn>}
        <Btn kind="line" disabled={!k.canWrite} onClick={() => setEntering({ init: {} })}>
          Enter invoice
        </Btn>
        <Btn kind="line" disabled={!docItems.length || !k.canWrite} onClick={() => setFromDocs(true)} title="Invoices read in Intake → Read a document">
          From documents{docItems.length ? ` (${docItems.length})` : ''}
        </Btn>
      </PageHead>
      <div className="stat-row border-b border-line bg-panel">
        <Stat label="To review" value={toReview} tone={toReview ? 'amber' : undefined} sub={`${clean.length} clean, ready to approve`} />
        <Stat label="Disputed" value={k.invoices.filter((i) => i.status === 'Disputed').length} />
        <Stat label="Overbilling caught" value={inr(caught)} tone={caught ? 'red' : undefined} sub="against contract and events" />
        <Stat label="Credits recovered" value={inr(recovered)} tone={recovered ? 'ok' : undefined} />
        <Stat label="Matched first time" value={matched.value == null ? '—' : `${Math.round(matched.value * 100)}%`} sub={matched.n ? `${matched.k} of ${matched.n} invoices · likely range ${Math.round(matched.lo * 100)} to ${Math.round(matched.hi * 100)}% · ${decided.length} approved` : 'no invoices yet'} />
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2">
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line">
          {(
            [
              ['open', 'Open'],
              ['Review', 'To review'],
              ['Clean', 'Clean'],
              ['Disputed', 'Disputed'],
              ['done', 'Approved'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} onClick={() => (setShow(v), setFlow(false))} className={cx('h-[26px] px-2.5 text-[12px]', show === v && !flow ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {l}
            </button>
          ))}
        </div>
        {k.invoices.length > 0 && (
          <button aria-pressed={flow} onClick={() => setFlow(!flow)} className={cx('h-[26px] rounded-control border border-line px-2.5 text-small', flow ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
            Where the money goes
          </button>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          <Btn
            kind="solid"
            disabled={!clean.length || !!busy || !k.can('INVOICE_APPROVED')}
            onClick={async () => {
              setBusy('Approving…');
              try {
                for (const i of clean) if (!sodBlocked(i)) await k.approveInvoice(i, i.total, 'Matched contract and events');
              } finally {
                setBusy(null);
              }
            }}
          >
            Approve {clean.length} clean
          </Btn>
          <Btn
            kind="line"
            disabled={!approvedNotExported.length || !k.canWrite}
            onClick={async () => {
              const batch = await k.exportInvoices(approvedNotExported.map((i) => i.id));
              const rows = [['Batch', 'Carrier', 'Invoice', 'Date', 'Currency', 'Billed', 'Approved', 'INR', 'Shipments'].join(',')];
              for (const i of approvedNotExported)
                // carrier names and invoice numbers come from carriers' documents: quoted, and never run as a formula (#487)
                rows.push([batch, PARTY[i.partyId]?.name ?? '', i.number, new Date(i.date).toISOString().slice(0, 10), i.ccy, i.total.toFixed(2), (i.approvedAmount ?? i.total).toFixed(2), conv(i.approvedAmount ?? i.total, i.ccy, 'INR').toFixed(0), [...new Set(i.matches.map((m) => shipOf(k, m.shipmentId)?.plan.ref).filter(Boolean))].join(' ')].map((v) => csvCell(v)).join(','));
              setExported(rows.join('\n'));
            }}
          >
            Export {approvedNotExported.length} approved
          </Btn>
        </div>
      </div>
      {busy && <div className="border-b border-line bg-panel px-5 py-1.5 text-body text-muted">{busy}</div>}
      {!k.rateCards.size && (
        <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-panel px-5 py-2 text-body">
          <span>No rate cards yet. An invoice for a tendered load is checked against the rate a person agreed or typed; any other goes to review with no contract to check it against.</span>
          <Btn kind="line" onClick={onRates}>Add rate cards</Btn>
        </div>
      )}
      {!k.invoices.length ? (
        k.workspace === 'live' ? <Empty title="No carrier invoices yet">Enter one by hand, or read a PDF or photo of one in Intake, Read a document. It is checked line by line as soon as it is added.</Empty> :
        <Empty title="No carrier invoices yet">Simulate a batch of carrier invoices for delivered shipments (about a third come with the kinds of errors audit exists to catch), enter one by hand, or send an invoice Claude read from a PDF in Intake.</Empty>
      ) : flow ? (
        <Loading>
          <MoneyFlow onOpen={(id) => (setShow(['Approved', 'Exported'].includes(k.invoices.find((i) => i.id === id)?.status ?? '') ? 'done' : 'open'), setSel(id), setFlow(false))} />
        </Loading>
      ) : (
        <div className="grid min-h-0 flex-1 max-lg:flex-none lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
          <ul className="scroll-y min-h-0 border-line max-lg:max-h-[40dvh] lg:border-r">
            {list.map((i) => (
              <li key={i.id}>
                <button onClick={() => setSel(i.id)} className={cx('w-full border-b border-line2 px-5 py-2 text-left', sel === i.id ? 'bg-sel' : 'hover:bg-hover')}>
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{PARTY[i.partyId]?.name}</span>
                    <span className={cx('ml-auto whitespace-nowrap text-[12px]', INV_TONE[i.status])}>{i.status}</span>
                  </div>
                  <div className="mt-0.5 flex text-[12px] text-muted">
                    <span className="mono">{i.number}</span>
                    <span className="tnum ml-auto">{money(i.total, i.ccy)}</span>
                  </div>
                  {i.overbilled > 0 && i.status !== 'Approved' && i.status !== 'Exported' && <div className="tnum text-[12px] text-red">{money(i.overbilled, i.ccy)} over contract</div>}
                </button>
              </li>
            ))}
            {!list.length && <li className="px-5 py-6 text-muted">Nothing here.</li>}
          </ul>
          <div className="min-h-0 max-lg:border-t max-lg:border-line">{inv ? <InvoicePanel key={inv.id + inv.status} inv={inv} sodBlocked={sodBlocked(inv)} /> : null}</div>
        </div>
      )}
      {entering && <EnterInvoice init={entering.init} onEntered={(id) => (entering.item ? settleInvoiceItem(k, entering.item, id) : undefined)} onClose={() => setEntering(null)} />}
      {fromDocs && (
        <DocPicker
          items={docItems}
          onPick={(s) => {
            setFromDocs(false);
            setEntering({ init: draftOf(s), item: s });
          }}
          onClose={() => setFromDocs(false)}
        />
      )}
      {exported && (
        <Modal title="Payment export" onClose={() => setExported(null)}>
          <div className="space-y-2 p-4">
            <p className="text-[12.5px] text-muted">These invoices are now marked exported. Copy the CSV into your ERP or AP upload.</p>
            <textarea readOnly value={exported} rows={10} className="mono w-full rounded-[4px] border border-line bg-raise p-2 text-[11.5px]" aria-label="Export CSV" />
          </div>
          <div className="flex gap-2 border-t border-line px-4 py-2.5">
            <Btn kind="solid" onClick={() => navigator.clipboard?.writeText(exported).catch(() => {})}>
              Copy CSV
            </Btn>
            <Btn onClick={() => setExported(null)}>Close</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

function InvoicePanel({ inv, sodBlocked }: { inv: InvoiceState; sodBlocked: boolean }) {
  const k = useKernel();
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const [ovLine, setOvLine] = useState<number | null>(null);
  const [ovReason, setOvReason] = useState('');
  const [disputing, setDisputing] = useState(false);
  const [lead, setLead] = useState<Lead>(null); // this person usually accepts a charge like this, so that comes first (#1413)
  const [credit, setCredit] = useState(inv.dispute ? String(inv.dispute.amount.toFixed(2)) : '');
  const flagged = inv.matches.filter((m) => m.status === 'over' || m.status === 'included' || m.status === 'unexpected' || m.status === 'duplicate');
  const blocking = inv.matches.filter((m) => m.status === 'no-evidence' || m.status === 'unmatched');
  const open = inv.status === 'Clean' || inv.status === 'Review';
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await f();
    } finally {
      setBusy(false);
    }
  };
  const ships = [...new Set(inv.matches.map((m) => m.shipmentId).filter(Boolean) as string[])];

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-semibold">{PARTY[inv.partyId]?.name}</h2>
          <span className="mono text-muted">{inv.number}</span>
          <span className={INV_TONE[inv.status]}>{inv.status}</span>
          <span className="rounded-[3px] bg-sel px-1.5 text-[11px] text-muted">{inv.source === 'sim' ? 'simulated' : inv.source}</span>
        </div>
        <div className="mt-0.5 text-[12.5px] text-muted">
          Dated {day(inv.date)} · received {rel(inv.receivedAt, k.now)}
          {inv.docRef ? ` · from ${inv.docRef}` : ''}
          {ships.length ? ' · ' : ''}
          {ships.map((sid, i) => (
            <span key={sid}>
              {i ? ', ' : ''}
              {k.shipments.has(sid) ? (
                <button className="mono underline decoration-dotted" onClick={() => ui.select(sid)}>
                  {shipOf(k, sid)?.plan.ref}
                </button>
              ) : (
                <span><span className="mono">{shipOf(k, sid)?.plan.ref}</span>, archived</span>
              )}{' '}
              ({CLIENT[shipOf(k, sid)?.plan.clientId ?? '']?.short})
            </span>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-6 text-[12.5px]">
          <span>
            Billed <b className="tnum">{money(inv.total, inv.ccy)}</b> <span className="text-muted">({inr(conv(inv.total, inv.ccy, 'INR'))})</span>
          </span>
          {inv.overbilled > 0 && (
            <span className="text-red">
              Over contract <b className="tnum">{money(inv.overbilled, inv.ccy)}</b>
            </span>
          )}
          {inv.approvedAmount != null && (
            <span className="text-ok">
              Approved <b className="tnum">{money(inv.approvedAmount, inv.ccy)}</b> by {k.nameOf(inv.approvedBy)}
              {inv.credit ? ` after a ${money(inv.credit, inv.ccy)} credit` : ''}
            </span>
          )}
        </div>
        {inv.duplicateOf && <p className="mt-1.5 rounded-[3px] bg-redbg px-2 py-1 text-[12.5px] text-red">This invoice number was already received. Every line is treated as a duplicate.</p>}
        {inv.holds.map((h) => (
          <p key={h} className="mt-1.5 rounded-[3px] bg-amberbg px-2 py-1 text-[12.5px] text-amber">
            Hold: {h}
          </p>
        ))}
      </div>
      <div className="scroll-y scroll-x min-h-0 flex-1">
        <InvoiceScene inv={inv} />
        <PriceSteps inv={inv} />
        <table className="w-full min-w-[600px] text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              {['#', 'Charge', 'Reference', 'Billed', 'Payable', 'Difference', 'Check'].map((h) => (
                <th key={h} className={cx('sticky top-0 border-b border-line bg-panel px-2 py-1.5 font-medium', (h === 'Billed' || h === 'Payable' || h === 'Difference') && 'text-right')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {inv.matches.map((m) => (
              <tr key={m.n} className="border-b border-line2 align-top">
                <td className="tnum px-2 py-1.5 text-muted">{m.n}</td>
                <td className="px-2 py-1.5">
                  {m.description}
                  <div className="text-[11px] text-faint">{CHARGE_LABEL[m.code]}</div>
                </td>
                <td className="mono px-2 py-1.5">{m.ref}</td>
                <td className="tnum whitespace-nowrap px-2 py-1.5 text-right">{money(m.amount, inv.ccy)}</td>
                <td className="tnum whitespace-nowrap px-2 py-1.5 text-right text-muted">{m.expected != null ? money(m.expected, inv.ccy) : '—'}</td>
                <td className={cx('tnum whitespace-nowrap px-2 py-1.5 text-right', m.variance > 0.5 ? 'text-red' : m.variance < -0.5 ? 'text-ok' : 'text-muted')}>{m.expected != null || m.variance ? `${m.variance > 0 ? '+' : ''}${money(m.variance, inv.ccy)}` : ''}</td>
                <td className="px-2 py-1.5">
                  <span className={cx('font-medium', ST[m.status].tone)}>{ST[m.status].label}</span>
                  <div className="text-[11.5px] text-muted">{m.override ? `Accepted: ${m.override}` : m.why}</div>
                  {open && k.canWrite && m.status !== 'ok' && m.status !== 'pass' && m.status !== 'accepted' && m.status !== 'under' && (
                    ovLine === m.n ? (
                      <form
                        className="mt-1 flex gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (ovReason.trim().length < 4) return;
                          run(async () => {
                            await k.overrideLine(inv, m.n, ovReason.trim());
                            setOvLine(null);
                            setOvReason('');
                          });
                        }}
                      >
                        <input autoFocus value={ovReason} onChange={(e) => setOvReason(e.target.value)} placeholder="Why it's payable (audit trail)" className="h-6 flex-1 rounded-[3px] border border-line bg-raise px-1.5 text-[12px]" />
                        <Btn kind="solid" type="submit" disabled={busy}>
                          Accept
                        </Btn>
                      </form>
                    ) : (
                      <button className="mt-0.5 text-[11.5px] text-ai hover:underline" onClick={() => setOvLine(m.n)}>
                        Accept anyway…
                      </button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <InvoiceMarketNotes inv={inv} />
        {inv.dispute && (
          <div className="m-4 rounded-[4px] border border-line bg-panel p-3 text-[12.5px]">
            <div className="font-medium">
              Disputed {money(inv.dispute.amount, inv.ccy)} · {k.nameOf(inv.dispute.by)} · {abs(inv.dispute.at)}
            </div>
            {inv.dispute.letter ? (
              <details className="mt-1" data-testid="dispute-recorded">
                <summary className="cursor-pointer text-muted">
                  Letter {inv.dispute.letter.by === 'claude' ? 'drafted with Claude' : 'drafted by the rules'} · {inv.dispute.attached?.length ?? 0} item{inv.dispute.attached?.length === 1 ? '' : 's'} attached · {inv.dispute.missing?.length ?? 0} not held
                </summary>
                <div className="mt-1 font-medium">{inv.dispute.letter.subject}</div>
                <div className="mt-1 whitespace-pre-wrap text-muted">{inv.dispute.letter.body}</div>
                {!!inv.dispute.attached?.length && (
                  <ul className="mt-1 list-disc pl-5">
                    {inv.dispute.attached.map((a, i) => (
                      <li key={i}>
                        {a.label}
                        {a.sha256 ? <span className="mono text-muted"> · SHA-256 {a.sha256.slice(0, 12)}…</span> : null}
                      </li>
                    ))}
                  </ul>
                )}
                {!!inv.dispute.missing?.length && (
                  <ul className="mt-1 list-disc pl-5 text-amber">
                    {inv.dispute.missing.map((m, i) => (
                      <li key={i}>
                        Not held, line {m.line}: {m.what}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            ) : (
              <div className="mt-1 whitespace-pre-wrap text-muted">{inv.dispute.note}</div>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-panel px-4 py-2">
        {sodBlocked && (inv.status === 'Clean' || inv.status === 'Review' || inv.status === 'Disputed') && <span className="w-full text-[12px] text-amber">You changed a rate card or tolerance this invoice is checked against within the last 7 days, so someone else must approve it (separation of duties).</span>}
        {inv.status === 'Clean' && (
          <Btn kind="solid" disabled={busy || sodBlocked || !k.can('INVOICE_APPROVED')} onClick={() => run(() => k.approveInvoice(inv, inv.total, 'Matched contract and events'))}>
            Approve {money(inv.total, inv.ccy)}
          </Btn>
        )}
        {inv.status === 'Review' && (
          <>
            {flagged.length > 0 && (
              <>
                <Suspense fallback={null}>
                  <InvoiceHabit inv={inv} onLead={setLead} />
                </Suspense>
                {lead && (
                  <Btn kind="solid" disabled={busy || !k.canWrite} onClick={() => setOvLine(flagged[0].n)}>
                    Accept with a reason
                  </Btn>
                )}
                <Btn kind={lead && !lead.beyond ? 'line' : 'solid'} disabled={busy || !k.canWrite} onClick={() => setDisputing(true)}>
                  Dispute {flagged.length} line{flagged.length > 1 ? 's' : ''} ({money(inv.overbilled, inv.ccy)})
                </Btn>
              </>
            )}
            {!flagged.length && !blocking.length && inv.holds.length > 0 && <span className="text-[12px] text-amber">{inv.totalOff ? 'The lines match but do not come to the total. Ask the carrier which is right.' : 'Lines match; waiting on the hold above.'}</span>}
            {blocking.length > 0 && <span className="text-[12px] text-amber">{blocking.length} line{blocking.length > 1 ? 's need' : ' needs'} a match or evidence before approval. Accept with a reason if you have proof outside the system.</span>}
            <Btn disabled={busy || sodBlocked || !k.canWrite} onClick={() => run(() => k.approveInvoice(inv, inv.total, 'Approved in full despite flags'))} title="Pay everything as billed; the flags stay on record">
              Approve in full anyway
            </Btn>
          </>
        )}
        {inv.status === 'Disputed' && (
          <>
            <label className="flex items-center gap-1.5 text-[12.5px]">
              Credit received ({inv.ccy})
              <input value={credit} onChange={(e) => setCredit(e.target.value)} inputMode="decimal" className="h-7 w-28 rounded-[4px] border border-line bg-raise px-2 text-right text-[16px] sm:text-[12.5px]" />
            </label>
            <Btn kind="solid" disabled={busy || sodBlocked || !(Number(credit) >= 0) || !k.canWrite} onClick={() => run(() => k.settleDispute(inv, Number(credit), 'Credit note received'))}>
              Settle and approve {money(inv.total - (Number(credit) || 0), inv.ccy)}
            </Btn>
            <Btn disabled={busy || sodBlocked || !k.canWrite} onClick={() => run(() => k.settleDispute(inv, 0, 'Carrier provided support; paid in full'))}>
              Carrier was right: pay in full
            </Btn>
          </>
        )}
        {(inv.status === 'Approved' || inv.status === 'Exported') && <span className="text-[12.5px] text-muted">{inv.status === 'Exported' ? `Exported in ${inv.exportBatch}` : 'Approved, waiting for the next payment export.'}</span>}
      </div>
      {disputing && <DisputeDialog inv={inv} onClose={() => setDisputing(false)} />}
    </div>
  );
}

function DisputeDialog({ inv, onClose }: { inv: InvoiceState; onClose: () => void }) {
  const k = useKernel();
  const flagged = flaggedLines(inv);
  // the dispute pack (#415): the evidence for each flagged line, from the record only
  const pack = useMemo(
    () => buildPack(inv, { shipments: withArchived(k.shipments, k.archived), cards: k.rateCards, contractFor: k.contractFor, gates: k.dockGates, simulated: k.workspace !== 'live' || inv.source === 'sim' }),
    [inv, k.shipments, k.archived, k.rateCards, k.contractFor, k.dockGates, k.workspace],
  );
  const amount = pack.amount; // the letter's own total
  const rules = useMemo(() => ruleLetter(pack), [pack]);
  const [subject, setSubject] = useState(rules.subject);
  const [body, setBody] = useState(rules.body);
  const [given, setGiven] = useState({ subject, body }); // the rules' letter: anything else was typed, or rewritten by Claude, and is asked about before it is lost
  const [by, setBy] = useState<'rules' | 'claude'>('rules');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string; url?: string } | null>(null);
  const recips = to.split(/[,;\s]+/).filter(Boolean);
  const valid = recips.length > 0 && recips.every((r) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r));
  const field = 'w-full rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[13px]';
  return (
    <Modal title={`Dispute ${inv.number} · ${exactMoney(amount, inv.ccy)}`} onClose={onClose} wide typed={!!to.trim() || subject !== given.subject || body !== given.body}>
      <div className="space-y-2 p-4">
        <div className="flex flex-wrap gap-2">
          <Btn
            kind="ai"
            disabled={!!busy}
            onClick={async () => {
              setBusy('Claude is drafting…');
              setMsg(null);
              try {
                const r = await draftDispute({
                  carrier: PARTY[inv.partyId]?.name ?? inv.partyId,
                  invoiceNo: inv.number,
                  invoiceDate: day(inv.date),
                  ccy: inv.ccy,
                  total: exactMoney(amount, inv.ccy),
                  lines: pack.lines.map((l) => ({ description: l.description, ref: l.ref, billed: exactMoney(l.billed, inv.ccy), expected: exactMoney(l.payable, inv.ccy), reason: l.why })),
                  pack: { letter: rules.body, passages: [...new Set(pack.lines.map((l) => l.passage?.text).filter((x): x is string => !!x))], simNote: pack.simulated ? SIM_NOTE : undefined },
                });
                // a draft that drops or changes a passage, or brings in a new figure, is refused (#415)
                const bad = letterProblem(pack, r.body);
                if (bad) setMsg({ ok: false, t: bad });
                else {
                  setSubject(r.subject);
                  setBody(r.body);
                  setBy('claude');
                }
              } catch (e) {
                setMsg({ ok: false, t: e instanceof AiError ? e.message : 'Drafting failed.' });
              } finally {
                setBusy(null);
              }
            }}
          >
            Rewrite with Claude
          </Btn>
          {by === 'claude' && (
            <Btn disabled={!!busy} onClick={() => (setSubject(rules.subject), setBody(rules.body), setGiven({ subject: rules.subject, body: rules.body }), setBy('rules'))}>
              Back to the rule-based letter
            </Btn>
          )}
          {busy && <span className="text-muted">{busy}</span>}
        </div>
        <PackEvidence pack={pack} />
        <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="To: carrier billing email (optional, for a Gmail draft)" className={cx(field, 'h-8')} aria-label="To" />
        <input value={subject} onChange={(e) => setSubject(e.target.value)} className={cx(field, 'h-8 font-medium')} aria-label="Subject" />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={14} className={cx(field, 'py-2')} aria-label="Dispute text" />
        <PackExport pack={pack} letter={{ subject, body }} />
        {msg && (
          <div className={msg.ok ? 'text-ok' : 'text-red'}>
            {msg.t}{' '}
            {msg.url && (
              <a href={msg.url} className="underline" target="_blank" rel="noreferrer">
                Open draft
              </a>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line px-4 py-2.5">
        <Btn kind="solid" disabled={!!busy || !k.canWrite} onClick={async () => { await k.disputeInvoice(inv, flagged.map((m) => m.n), amount, body, disputeRecord(pack, { subject, body, by })); onClose(); }}>
          Record dispute
        </Btn>
        <Btn
          kind="line"
          disabled={!valid || !!busy || !connectorsHere()}
          title={!connectorsHere() ? GMAIL_ONLY_IN_CLAUDE : undefined}
          onClick={async () => {
            setBusy('Saving…');
            try {
              const d = await gmailCreateDraft(recips, subject, body);
              setMsg({ ok: true, t: 'Saved to your Gmail drafts.', url: d.viewUrl });
            } catch (e) {
              setMsg({ ok: false, t: e instanceof AiError ? e.message : 'Saving failed; check Gmail before retrying.' });
            } finally {
              setBusy(null);
            }
          }}
        >
          Save to Gmail drafts
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </div>
    </Modal>
  );
}

function Modal({ title, onClose, children, wide, typed = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; /** something typed would be lost: Escape and a click outside ask first */ typed?: boolean }) {
  const [asking, setAsking] = useState(false);
  const leave = () => (typed ? setAsking(true) : onClose());
  const dialog = useDialog(leave); // focus stays inside, Escape closes, focus returns (#347)
  // a button that removes itself (a line, Back to the rule-based letter) drops the focus to the page, where Escape is not heard
  useEffect(() => {
    if (document.activeElement === document.body) dialog.current?.focus();
  });
  return (
    // a press outside leaves the focus where it was, so Keep typing returns to the same box
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/30 p-4 pt-[6vh]" onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()} onClick={leave}>
      <div className={cx('rounded-[6px] border border-line bg-raise shadow-2xl', wide ? 'w-[min(820px,96vw)]' : 'w-[min(600px,96vw)]')} onClick={(e) => e.stopPropagation()} ref={dialog} tabIndex={-1} aria-modal="true" role="dialog" aria-label={title}>
        <div className="flex items-center border-b border-line px-4 py-3">
          <div className="flex-1 text-[14px] font-semibold">{title}</div>
          <button onClick={onClose} className="px-2 text-muted hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
      {asking && <AskDiscard onKeep={() => setAsking(false)} onDiscard={onClose} />}
    </div>
  );
}

/** Asked over a dialog that holds typed text (#1548). Escape and a click outside keep the text. */
function AskDiscard({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const dialog = useDialog(onKeep);
  return (
    <div className="fixed inset-0 z-10 flex items-start justify-center bg-black/30 p-4 pt-[20vh]" onClick={(e) => (e.stopPropagation(), onKeep())}>
      <div className="w-[min(360px,92vw)] rounded-[6px] border border-line bg-raise p-4 shadow-2xl" onClick={(e) => e.stopPropagation()} ref={dialog} tabIndex={-1} aria-modal="true" role="alertdialog" aria-label="Discard what you typed?">
        <p className="text-[14px] font-semibold">Discard what you typed?</p>
        <div className="mt-3 flex gap-2">
          <Btn kind="solid" onClick={onKeep}>
            Keep typing
          </Btn>
          <Btn onClick={onDiscard}>Discard</Btn>
        </div>
      </div>
    </div>
  );
}

function DocPicker({ items, onPick, onClose }: { items: ReturnType<typeof useKernel>['staging']; onPick: (s: ReturnType<typeof useKernel>['staging'][number]) => void; onClose: () => void }) {
  return (
    <Modal title="Invoices read from documents" onClose={onClose}>
      <ul className="max-h-[60vh] overflow-auto">
        {items.map((s) => (
          <li key={s.id}>
            <button onClick={() => onPick(s)} className="w-full border-b border-line2 px-4 py-2 text-left hover:bg-hover">
              <div className="font-medium">{s.label}</div>
              <div className="text-[12px] text-muted">{s.raw?.summary}</div>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function EnterInvoice({ init, onEntered, onClose }: { init: Partial<Invoice>; onEntered?: (id: string) => Promise<void> | undefined; onClose: () => void }) {
  const k = useKernel();
  const [partyId, setPartyId] = useState(init.partyId ?? PARTIES[0].id);
  const [number, setNumber] = useState(init.number ?? '');
  // the reader gives midnight in India, which is the day before in UTC: show and keep the day the document says
  const asRead = new Date((init.date ?? Date.now()) + 5.5 * 36e5).toISOString().slice(0, 10);
  const [date, setDate] = useState(asRead);
  const [ccy, setCcy] = useState<Ccy>(init.ccy ?? 'INR');
  const [lines, setLines] = useState<InvoiceLine[]>(init.lines?.length ? init.lines : [{ n: 1, code: 'BASE', description: 'Freight charges', ref: '', amount: 0 }]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = JSON.stringify([partyId, number, date, ccy, lines]);
  const [given] = useState(now); // the form as it opened: anything else was typed
  const total = lines.reduce((a, l) => a + (Number(l.amount) || 0), 0);
  const set = (i: number, p: Partial<InvoiceLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const field = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px]';
  return (
    <Modal title={init.docRef ? `Invoice from ${init.docRef}` : 'Enter a carrier invoice'} onClose={onClose} wide typed={now !== given}>
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-2 gap-2 text-[12.5px] text-muted sm:grid-cols-4">
          <label>
            Carrier
            <select className={cx(field, 'mt-0.5 block w-full text-ink')} value={partyId} onChange={(e) => setPartyId(e.target.value)}>
              {PARTIES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Invoice number
            <input className={cx(field, 'mt-0.5 block w-full text-ink')} value={number} onChange={(e) => setNumber(e.target.value)} />
          </label>
          <label>
            Date
            <input type="date" className={cx(field, 'mt-0.5 block w-full text-ink')} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            Currency
            <select className={cx(field, 'mt-0.5 block w-full text-ink')} value={ccy} onChange={(e) => setCcy(e.target.value as Ccy)}>
              {['INR', 'USD', 'EUR'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="pb-1 font-medium">Description</th>
              <th className="pb-1 font-medium">Charge type</th>
              <th className="pb-1 font-medium">Container / AWB / LR / ref</th>
              <th className="pb-1 text-right font-medium">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="pr-1 pb-1">
                  <input aria-label={`Line ${i + 1} description`} className={cx(field, 'w-full')} value={l.description} onChange={(e) => set(i, { description: e.target.value, code: chargeFromText(e.target.value) })} />
                </td>
                <td className="pr-1 pb-1">
                  <select aria-label={`Line ${i + 1} charge type`} className={field} value={l.code} onChange={(e) => set(i, { code: e.target.value as ChargeCode })}>
                    {(Object.keys(CHARGE_LABEL) as ChargeCode[]).map((c) => (
                      <option key={c} value={c}>
                        {CHARGE_LABEL[c]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="pr-1 pb-1">
                  <input aria-label={`Line ${i + 1} container, AWB, LR or reference`} className={cx(field, 'mono w-full')} value={l.ref} onChange={(e) => set(i, { ref: e.target.value })} />
                </td>
                <td className="pr-1 pb-1">
                  <NumberBox aria-label={`Line ${i + 1} amount`} className={cx(field, 'w-28 text-right')} value={l.amount} onValue={(amount) => set(i, { amount })} />
                </td>
                <td className="pb-1">
                  <button className="px-1 text-muted hover:text-red" onClick={() => setLines(lines.filter((_, j) => j !== i).map((x, j) => ({ ...x, n: j + 1 })))} aria-label={`Remove line ${i + 1}`}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center justify-between">
          <Btn onClick={() => setLines([...lines, { n: lines.length + 1, code: 'OTHER', description: '', ref: lines[0]?.ref ?? '', amount: 0 }])}>+ Line</Btn>
          <span className="tnum font-medium">Total {money(total, ccy)}</span>
        </div>
        {init.total != null && Math.abs(init.total - total) > 0.01 && <p className="text-amber">The document’s total was read as {money(init.total, ccy)}. Check the lines against it before you add this.</p>}
        {err && <div className="text-red">{err}</div>}
      </div>
      <div className="flex gap-2 border-t border-line px-4 py-2.5">
        <Btn
          kind="solid"
          disabled={busy}
          onClick={async () => {
            if (!number.trim()) return setErr('Add the invoice number.');
            if (!lines.length || lines.some((l) => !l.ref.trim() || !l.amount)) return setErr('Every line needs a reference and an amount.');
            setBusy(true);
            try {
              const id = init.id ?? `I${hash(`${partyId}:${number}:${Date.now()}`).slice(0, 9).toUpperCase()}`;
              await k.addInvoices([{ id, partyId, number: number.trim(), date: (date === asRead && init.date) || Date.parse(date) || Date.now(), ccy, lines: lines.map((l, j) => ({ ...l, n: j + 1, ref: l.ref.trim() })), total: +total.toFixed(2), docRef: init.docRef }], init.docRef ? 'document' : 'manual');
              await onEntered?.(id);
              onClose();
            } catch (e) {
              setErr(e instanceof Error ? e.message : 'That did not work.');
            } finally {
              setBusy(false);
            }
          }}
        >
          Add to audit
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </div>
    </Modal>
  );
}

// ---------------- accruals ----------------
function Accruals() {
  const k = useKernel();
  const ui = useUi();
  const rows = k.accrualRows;
  const months = [...new Set(rows.map((r) => r.month))].sort();
  const byMonth = months.map((m) => {
    const rs = rows.filter((r) => r.month === m);
    return { m, accrue: rs.filter((r) => r.state === 'accrue').reduce((a, r) => a + r.expectedInr, 0), invoiced: rs.filter((r) => r.state === 'invoiced').reduce((a, r) => a + r.invoicedInr, 0), n: rs.filter((r) => r.state === 'accrue').length };
  });
  const max = Math.max(1, ...byMonth.map((b) => b.accrue + b.invoiced));
  const byCarrier = PARTIES.map((p) => {
    const rs = rows.filter((r) => r.partyId === p.id && r.state === 'accrue');
    return { p, n: rs.length, v: rs.reduce((a, r) => a + r.expectedInr, 0) };
  })
    .filter((x) => x.n)
    .sort((a, b) => b.v - a.v);
  const received = new Set(k.invoices.flatMap((i) => i.matches.map((m) => `${m.shipmentId}|${m.legSeq}`)));
  const stale = rows
    .filter((r) => r.state === 'accrue' && !received.has(`${r.shipmentId}|${r.legSeq}`))
    .map((r) => ({ r, s: k.shipments.get(r.shipmentId)! }))
    .filter(({ s, r }) => {
      const leg = s.legs.find((l) => l.seq === r.legSeq)!;
      const end = leg.milestones[leg.milestones.length - 1].act;
      return end != null && k.now - end > 10 * 864e5;
    })
    .slice(0, 12);
  const total = accruedTotal(rows);
  return (
    <div className="scroll-y h-full">
      <PageHead
        title={`${inr(total)} of freight cost with no approved invoice yet`}
        sub={
          <Intro className="" more="The contracted rate is the tender or rate card, plus demurrage and storage worked out from events. Other currencies are converted at the current exchange rates.">
            An estimate at contracted rates, for every leg that has started: those still on their way and those whose bill is in review count too.
          </Intro>
        }
      />
      <div className="grid gap-px bg-line xl:grid-cols-2">
        <section className="bg-bg px-5 pb-5 pt-4">
          <h2 className="mb-2 text-section font-semibold">By month of delivery</h2>
          <div className="space-y-1.5">
            {byMonth.length === 0 && <div className="text-[12.5px] text-muted">No leg has started yet, so there is nothing to accrue.</div>}
            {byMonth.map((b) => (
              <div key={b.m} className="grid grid-cols-[64px_minmax(0,1fr)_146px] sm:grid-cols-[72px_minmax(0,1fr)_170px] items-center gap-3 text-[12.5px]">
                <span className="text-muted">{new Date(`${b.m}-01T00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</span>
                <div className="flex h-4 overflow-hidden rounded-[2px] bg-line2">
                  <div className="h-full bg-ok/70" style={{ width: `${(b.invoiced / max) * 100}%` }} title="Invoiced and approved" />
                  <div className="h-full bg-amber" style={{ width: `${(b.accrue / max) * 100}%` }} title="To accrue" />
                </div>
                <span className="tnum text-right">
                  {inr(b.accrue)} <span className="text-muted">· {b.n} legs</span>
                </span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-muted">Green is invoiced and approved; amber is still to accrue.</p>
        </section>
        <section className="bg-bg px-5 pb-5 pt-4">
          <h2 className="mb-2 text-section font-semibold">By carrier</h2>
          {byCarrier.length === 0 && <div className="text-[12.5px] text-muted">{rows.length ? 'Nothing left to accrue: every started leg has an approved invoice.' : 'No leg has started yet, so no carrier has cost to accrue.'}</div>}
          <table className="w-full text-[12.5px]">
            <tbody>
              {byCarrier.map(({ p, n, v }) => (
                <tr key={p.id} className="border-t border-line2">
                  <td className="py-1">
                    <span className="inline-flex items-center gap-1.5">
                      <ModeIcon m={p.kind} className="text-muted" />
                      {p.name}
                    </span>
                  </td>
                  <td className="tnum py-1 text-right text-muted">{n} legs</td>
                  <td className="tnum py-1 text-right">{inr(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      {stale.length > 0 && (
        <section className="border-t border-line pb-5">
          <SectionHead title="Delivered over 10 days ago, still no invoice" note="Late invoices hide cost and often arrive with surprises. Worth chasing." />
          <div className="px-5">
          <table className="w-full text-body">
            <tbody>
              {stale.map(({ r, s }) => (
                <tr key={`${r.shipmentId}${r.legSeq}`} className="border-t border-line2">
                  <td className="py-1">
                    <button className="mono underline decoration-dotted" onClick={() => ui.select(s.id)}>
                      {s.plan.ref}
                    </button>{' '}
                    <span className="text-muted">leg {r.legSeq}</span>
                  </td>
                  <td className="py-1">{PARTY[r.partyId]?.name}</td>
                  <td className="tnum py-1 text-right">{inr(r.expectedInr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      )}
    </div>
  );
}

// ---------------- rate cards ----------------
function Cards() {
  const k = useKernel();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<string | null>(null);
  const list = useMemo(
    () =>
      [...k.rateCards.values()]
        .filter((c) => !q || `${PARTY[c.partyId]?.name} ${LOC[c.from]?.name} ${LOC[c.to]?.name}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => a.mode.localeCompare(b.mode) || a.from.localeCompare(b.from) || a.partyId.localeCompare(b.partyId)),
    [k.rateCards, q],
  );
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by carrier or place" className="h-7 w-[280px] rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" aria-label="Filter rate cards" />
        <span className="text-[12px] text-muted">{k.isAdmin ? 'Editing publishes a new version; old versions stay in the history.' : 'Read-only: only an admin can change rate cards.'}</span>
        <span className="ml-auto">
          <ExportXlsx spec={() => rateCardSheet(list, k.workspace === 'sandbox')} />
        </span>
      </div>
      <div className="scroll-y scroll-x min-h-0 flex-1">
        <table className="w-full min-w-[900px] text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              {['Carrier', 'Lane', 'Base rate', 'Surcharges', 'Free time', 'Version', ''].map((h) => (
                <th key={h} className="sticky top-0 border-b border-line bg-panel px-2 py-1.5 font-medium first:pl-5 last:pr-5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <CardRow key={c.id} c={c} editing={edit === c.id} onEdit={() => setEdit(edit === c.id ? null : c.id)} />
            ))}
            {list.length === 0 && q.trim() !== '' && (
              <tr>
                <td colSpan={7} className="px-5 py-3 text-muted">
                  No rate cards match “{q}”.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CardRow({ c, editing, onEdit }: { c: CardState; editing: boolean; onEdit: () => void }) {
  const k = useKernel();
  const [draft, setDraft] = useState<RateCard>(c);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [freeText, setFreeText] = useState(() => (c.containerTerms ?? []).map(describe).join('\n'));
  // The draft starts again only when the editor opens or the card gets a new version. Every event re-projects the
  // cards as new objects, so resetting on `c` itself threw away an edit in progress whenever the simulator or the
  // sample seed wrote anything (#810).
  const resetKey = `${c.id}|${c.version}|${editing}`;
  const [draftFor, setDraftFor] = useState(resetKey);
  if (draftFor !== resetKey) {
    setDraftFor(resetKey);
    setDraft(c);
    setErr(null);
    setFreeText((c.containerTerms ?? []).map(describe).join('\n'));
  }
  const schedules = freeText.split('\n').filter(line => line.trim()).map(parseSchedule);
  const num = 'h-6 w-24 rounded-[3px] border border-line bg-raise px-1 text-right text-[12px]';
  return (
    <>
      <tr className="border-b border-line2 align-top">
        <td className="px-2 py-1.5 first:pl-5 last:pr-5">
          <span className="inline-flex items-center gap-1.5">
            <ModeIcon m={c.mode} className="text-muted" />
            {PARTY[c.partyId]?.name}
          </span>
        </td>
        <td className="px-2 py-1.5 first:pl-5 last:pr-5">
          {c.mode === 'warehouse' ? LOC[c.from]?.name : `${LOC[c.from]?.name} → ${LOC[c.to]?.name}`}
          {c.clientId && <span className="block text-[11.5px] text-muted">Agreed for {CLIENT[c.clientId]?.name ?? c.clientId} only</span>}
          <div className="text-[11px] text-faint">{MODE_LABEL[c.mode]}</div>
        </td>
        <td className="tnum px-2 py-1.5 first:pl-5 last:pr-5">
          {Object.entries(c.base).map(([t, v]) => (
            <div key={t}>
              {money(v, c.ccy)} <span className="text-muted">{t === '*' ? `per ${c.basis}` : `per ${t}`}</span>
            </div>
          ))}
          <CardMarketLine c={c} />
          <ShouldCostCard c={c} />
        </td>
        <td className="tnum px-2 py-1.5 first:pl-5 last:pr-5 text-muted">
          {c.charges.map((x) => (
            <div key={x.code}>
              {CHARGE_LABEL[x.code].split(' (')[0]} {money(x.amount, x.ccy)}/{x.per}
            </div>
          ))}
          <CardTermsText c={c} />
          {!c.charges.length && !c.fuel && !c.extras?.length && '—'}
        </td>
        <td className="px-2 py-1.5 first:pl-5 last:pr-5 text-muted">
          {c.containerTerms?.map(t => <div key={describe(t)}>{describe(t)}</div>)}
          {c.demurrage ? `${c.demurrage.freeDays} d free, then ${money(c.demurrage.perDay, c.demurrage.ccy)}/day/ctr` : c.storage ? `${c.storage.freeHours} h free, then ${money(c.storage.perKgDay, c.storage.ccy)}/kg/day` : c.containerTerms?.length ? '' : '—'}
        </td>
        <td className="px-2 py-1.5 first:pl-5 last:pr-5">
          v{c.version}
          <div className="text-[11px] text-faint">
            {k.nameOf(c.publishedBy)} · {rel(c.publishedAt, k.now)}
            {c.mergedFrom && <div title="Its carrier or place was a merged duplicate. This card prices the lane; the duplicate’s terms count only for dates this card does not cover.">holds a merged duplicate’s card</div>}
            {c.source && <div title="Read from this document and approved before publishing">from {c.source}</div>}
          </div>
        </td>
        <td className="px-2 py-1.5 first:pl-5 last:pr-5">
          {k.isAdmin && k.canWrite && (
            <button className="text-[12px] text-ai hover:underline" onClick={onEdit}>
              {editing ? 'Close' : 'Edit'}
            </button>
          )}
        </td>
      </tr>
      {editing && (
        <tr className="border-b border-line bg-aibg/40">
          <td colSpan={7} className="px-5 py-3">
            <div className="flex flex-wrap gap-6 text-[12.5px]">
              <div>
                <div className="mb-1 font-medium">Base ({draft.ccy})</div>
                {Object.entries(draft.base).map(([t, v]) => (
                  <label key={t} className="mb-1 flex items-center gap-2">
                    <span className="w-20 text-muted">{t === '*' ? `per ${draft.basis}` : t}</span>
                    <NumberBox className={num} value={v} onValue={(n) => setDraft({ ...draft, base: { ...draft.base, [t]: n } })} />
                  </label>
                ))}
              </div>
              {draft.charges.length > 0 && (
                <div>
                  <div className="mb-1 font-medium">Surcharges</div>
                  {draft.charges.map((x, i) => (
                    <label key={x.code} className="mb-1 flex items-center gap-2">
                      <span className="w-32 text-muted">
                        {CHARGE_LABEL[x.code].split(' (')[0]} ({x.ccy}/{x.per})
                      </span>
                      <NumberBox className={num} value={x.amount} onValue={(amount) => setDraft({ ...draft, charges: draft.charges.map((y, j) => (j === i ? { ...y, amount } : y)) })} />
                    </label>
                  ))}
                </div>
              )}
              {draft.mode === 'ocean' && (
                <div className="w-full max-w-2xl">
                  <label className="font-medium">Free time by equipment
                    <textarea className="mono mt-1 w-full rounded border border-line bg-raise p-2" rows={4}
                      placeholder={example} value={freeText} onChange={e => setFreeText(e.target.value)} />
                  </label>
                  <p>One line per charge and equipment type. Use import at {draft.to} or export at {draft.from}, then demurrage or detention. Count from the first charged day. State weekends and holidays as included or excluded. List excluded dates in port time.</p>
                  <p className="text-muted">Example · {example}</p>
                  {schedules.map((t,i) => <div key={i} className={t ? 'text-ok' : 'text-red'}>{t ? describe(t) : 'Check line ' + (i + 1) + '. Use consecutive bands ending in a + band.'}</div>)}
                </div>
              )}
              {draft.demurrage && (
                <div>
                  <div className="mb-1 font-medium">Demurrage</div>
                  <label className="mb-1 flex items-center gap-2">
                    <span className="w-20 text-muted">Free days</span>
                    <input className={num} inputMode="numeric" value={draft.demurrage.freeDays} onChange={(e) => setDraft({ ...draft, demurrage: { ...draft.demurrage!, freeDays: Number(e.target.value) || 0 } })} />
                  </label>
                  <label className="flex items-center gap-2">
                    <span className="w-20 text-muted">{draft.demurrage.ccy}/day/ctr</span>
                    <NumberBox className={num} value={draft.demurrage.perDay} onValue={(perDay) => setDraft({ ...draft, demurrage: { ...draft.demurrage!, perDay } })} />
                  </label>
                </div>
              )}
              {(draft.mode === 'road' || draft.fuel || draft.extras?.length) && <CardTermsEditor draft={draft} setDraft={setDraft} />}
              <div className="flex items-end">
                <Btn
                  kind="solid"
                  disabled={busy || schedules.includes(undefined)}
                  onClick={async () => {
                    setBusy(true);
                    setErr(null);
                    try {
                      // a passage whose term was edited no longer says what the card says (#415)
                      if (schedules.includes(undefined)) throw new Error('Check the free time terms.');
                      const { history, versions, earlier, mergedFrom, publishedBy, publishedAt, ...base } = draft as CardState;
                      const changed = freeText !== (c.containerTerms ?? []).map(describe).join('\n');
                      const passages = keptPassages(c, draft)?.filter(p => !changed || (p.code !== 'DEMURRAGE' && p.code !== 'DETENTION'));
                      await k.publishCards([{ ...base, containerTerms: schedules as Schedule[], version: c.version + 1, passages }]);
                      onEdit();
                    } catch (e) {
                      setErr(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Publish v{c.version + 1}
                </Btn>
              </div>
            </div>
            {err && <p className="mt-2 text-[12px] text-red">{err}</p>}
            <p className="mt-2 text-[11.5px] text-muted">Invoices are always checked against the latest version. You won’t be able to approve invoices checked against this card for 7 days after publishing it.</p>
          </td>
        </tr>
      )}
    </>
  );
}

// ---------------- FX ----------------
function Fx() {
  const k = useKernel();
  const [ccy, setCcy] = useState<Ccy>('USD');
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = (c: Ccy) => [...k.fxEntries].reverse().find((f) => f.ccy === c);
  return (
    <div className="scroll-y h-full">
      <PageHead title="Exchange rates to INR" sub="Tender rankings, invoice checks and accruals use the latest rate entered here. Until one is entered, a sample rate is used." />
      <div className="max-w-[760px] space-y-4 px-5 py-4">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 font-medium">Currency</th>
              <th className="py-1 text-right font-medium">Rate in use</th>
              <th className="py-1 font-medium pl-4">Source</th>
            </tr>
          </thead>
          <tbody>
            {(['USD', 'EUR'] as Ccy[]).map((c) => {
              const l = latest(c);
              return (
                <tr key={c} className="border-t border-line2">
                  <td className="py-1.5 font-medium">{c}</td>
                  <td className="tnum py-1.5 text-right">₹{fxRate(c).toFixed(2)}</td>
                  <td className="py-1.5 pl-4 text-muted">{l ? `Entered by ${k.nameOf(l.by)} · ${abs(l.at)}` : `Sample rate (₹${FX_SAMPLE[c]})`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {k.isAdmin && k.canWrite ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const v = Number(rate);
              if (!(v > 1 && v < 1000)) return;
              setBusy(true);
              try {
                await k.setFxRate(ccy, v);
                setRate('');
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="text-[12.5px] text-muted">
              Currency
              <select value={ccy} onChange={(e) => setCcy(e.target.value as Ccy)} className="mt-0.5 block h-8 rounded-[4px] border border-line bg-raise px-1.5 text-[13px] text-ink">
                <option>USD</option>
                <option>EUR</option>
              </select>
            </label>
            <label className="text-[12.5px] text-muted">
              ₹ per unit
              <input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" placeholder="e.g. 84.20" className="mt-0.5 block h-8 w-32 rounded-[4px] border border-line bg-raise px-2 text-[16px] text-ink sm:text-[13px]" />
            </label>
            <Btn kind="solid" type="submit" disabled={busy}>
              Set rate
            </Btn>
          </form>
        ) : (
          <p className="text-[12.5px] text-muted">Only an admin can set exchange rates.</p>
        )}
        {k.fxEntries.length > 0 && (
          <div>
            <h2 className="mb-1 text-section font-semibold">History</h2>
            <ul className="text-[12.5px]">
              {[...k.fxEntries].reverse().map((f, i) => (
                <li key={i} className="border-t border-line2 py-1">
                  {f.ccy} ₹{f.rate} · {k.nameOf(f.by)} · {abs(f.at)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
