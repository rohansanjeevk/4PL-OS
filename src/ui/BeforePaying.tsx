// Freight audit → Before paying (#1403): every carrier invoice from arrival to one of three places, with the money held
// back and the time each has waited against its due date. The joining is kernel/beforepaying.ts and the figures are in
// metrics.ts; disputing stays on the Invoices tab and approving keeps its own checks. Loads when its tab is opened.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PARTY } from '@/kernel/ref';
import { money, withArchived } from '@/kernel/audit';
import { filterPayRows, payBoard, toEnter, type PayQueue, type PayRow } from '@/kernel/beforepaying';
import { BEFORE_PAYING, beforePaying } from '@/kernel/metrics';
import { projectPay } from '@/kernel/payables';
import { publishedLately } from '@/kernel/financeaudit';
import type { StagingItem } from '@/kernel/intake';
import { Btn, cx, Empty, Intro, PageHead, SectionHead, Stat } from './bits';
import { QueueFilter, queueFilterVisible, type QueueOption } from './QueueFilter';
import { Def } from './Explore';
import { day, dur } from './format';
import { settleInvoiceItem } from './invoiceitem';

const D = 864e5;
const inr = (v: number) => money(Math.round(v), 'INR');
const inv = (n: number) => `${n} invoice${n === 1 ? '' : 's'}`;
const nameOf = (id?: string) => (id ? (PARTY[id]?.name ?? id) : 'Carrier not read');
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

export function BeforePaying({ onOpen, onComplete }: { onOpen: (invoiceId: string) => void; onComplete: (item: StagingItem) => void }) {
  const k = useKernel();
  const terms = useMemo(() => projectPay(k.events, k.invoices, k.clientInvoices, 0).terms.carrier, [k.events, k.invoices, k.clientInvoices]);
  const board = useMemo(
    () => payBoard({ staging: k.staging, invoices: k.invoices, terms, ships: withArchived(k.shipments, k.archived), contractFor: k.contractFor }),
    [k.staging, k.invoices, terms, k.shipments, k.archived, k.contractFor],
  );
  const f = beforePaying(board.rows, k.now);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [queue, setQueue] = useState<PayQueue>('all');
  const waiting = board.rows.filter((r) => r.outcome !== 'decided');
  const queueOptions: readonly QueueOption<PayQueue>[] = [
    ['attention', 'Needs attention', 'Queue: invoices needing a look before paying', filterPayRows(board.rows, 'attention', k.now).filter((r) => r.outcome !== 'decided').length],
    ['pastdue', 'Past due', 'Queue: invoices past their due day', filterPayRows(board.rows, 'pastdue', k.now).filter((r) => r.outcome !== 'decided').length],
    ['duesoon', 'Due within a week', 'Queue: invoices due within a week', filterPayRows(board.rows, 'duesoon', k.now).filter((r) => r.outcome !== 'decided').length],
    ['later', 'Due later', 'Queue: invoices due after a week', filterPayRows(board.rows, 'later', k.now).filter((r) => r.outcome !== 'decided').length],
    ['nodue', 'No due date', 'Queue: invoices with no due day yet', filterPayRows(board.rows, 'nodue', k.now).filter((r) => r.outcome !== 'decided').length],
    ['all', 'All invoices', 'Queue: every invoice waiting', filterPayRows(board.rows, 'all', k.now).filter((r) => r.outcome !== 'decided').length],
  ];
  const shown = queueFilterVisible(waiting.length, queueOptions.map((o) => o[3])) ? filterPayRows(board.rows, queue, k.now) : board.rows;
  const of = (o: PayRow['outcome']) => shown.filter((r) => r.outcome === o);
  // the filter changes only which rows are shown; approving still covers every invoice that agrees
  const agrees = board.rows.filter((r) => r.outcome === 'agrees');
  const mine = agrees.filter((r) => publishedLately(r.invoice!, k.me, k.now));
  // a credit note is matched to its dispute, not paid
  const payable = agrees.filter((r) => r.invoice!.total > 0 && !mine.includes(r));
  const mayApprove = k.canWrite && k.can('INVOICE_APPROVED');
  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, t: await fn() });
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : 'That did not work.' });
    } finally {
      setBusy(false);
    }
  };
  const check = () =>
    act(async () => {
      const ready = toEnter(board.rows);
      await k.addInvoices(ready.map((x) => x.invoice), 'document');
      for (const x of ready) await settleInvoiceItem(k, x.item, x.invoice.id);
      return `${inv(ready.length)} checked against the contract.`;
    });
  const approve = () =>
    act(async () => {
      for (const r of payable) await k.approveInvoice(r.invoice!, r.invoice!.total, 'Matched contract and events');
      return `${inv(payable.length)} approved. They wait in Payables & cash for a payment run.`;
    });
  const practise = () =>
    act(async () => {
      const { practiceDay } = await import('@/kernel/practicebills');
      const made = practiceDay(k.shipments, k.contractFor, k.invoices, k.staging, Date.now());
      for (const x of made) await k.stage(x);
      return made.length ? `${made.length} practice papers arrived in Intake.` : 'No delivered shipment waits for an invoice yet, so no practice day was made.';
    });

  const title = f.n.arrived ? `${inv(f.n.arrived)} arrived and can be checked` : f.n.doubtful + f.n.cannot ? `${inr(f.heldInr)} held back on ${inv(f.n.doubtful + f.n.cannot)}` : f.n.agrees ? `${inv(f.n.agrees)} agree${f.n.agrees === 1 ? 's' : ''} and can be approved` : 'No invoice waits';
  const parts = [f.n.arrived && `${f.n.arrived} not checked yet`, f.n.doubtful && `${f.n.doubtful} in doubt`, f.n.cannot && `${f.n.cannot} cannot be checked`, f.n.agrees && `${f.n.agrees} agree${f.n.agrees === 1 ? 's' : ''}`, f.n.decided && `${f.n.decided} approved`].filter(Boolean);
  const aside = [board.copies.length && `${board.copies.length} ${board.copies.length === 1 ? 'is a copy' : 'are copies'} of one already here`, board.rejected && `${board.rejected} ${board.rejected === 1 ? 'was' : 'were'} put aside by a person`].filter(Boolean);
  const row = (r: PayRow) => <Line key={r.id} r={r} now={k.now} own={mine.includes(r)} onOpen={onOpen} onComplete={onComplete} canWrite={k.canWrite} />;
  return (
    <div data-testid="before-paying">
      <PageHead title={title} sub="Every carrier invoice, from the moment it arrives until it is safe to pay.">
        {k.canSimulate && (
          <Btn kind="line" disabled={busy || !k.canWrite} onClick={practise}>
            Add a practice day
          </Btn>
        )}
        {payable.length > 0 && (
          <Btn kind={f.n.arrived ? 'line' : 'solid'} disabled={busy || !mayApprove} title={mayApprove ? undefined : 'Approving a payment needs an admin'} onClick={approve}>
            Approve {payable.length} that agree{payable.length === 1 ? 's' : ''}
          </Btn>
        )}
        {f.n.arrived > 0 && (
          <Btn kind="solid" busy={busy} disabled={busy || !k.canWrite} onClick={check}>
            Check {inv(f.n.arrived)}
          </Btn>
        )}
      </PageHead>
      <div className="stat-row border-b border-line bg-panel">
        <Stat label={<>Held back <Def name={BEFORE_PAYING.name} text={BEFORE_PAYING.definition} /></>} value={inr(f.heldInr)} sub={f.noTotal ? `${inv(f.noTotal)} more with no total read` : 'full bills, in doubt or not checkable'} />
        <Stat label="In doubt" value={f.n.doubtful} tone={f.n.doubtful ? 'red' : undefined} sub={f.n.doubtful ? `${inr(f.doubtInr)} of it questioned` : 'none'} />
        <Stat label="Cannot be checked" value={f.n.cannot} tone={f.n.cannot ? 'amber' : undefined} sub={f.n.cannot ? 'something is missing' : 'none'} />
        <Stat label="Agrees with the contract" value={f.n.agrees} tone={f.n.agrees ? 'ok' : undefined} sub={f.n.agrees ? `${inr(f.agreesInr)} to approve` : 'none waiting'} />
        <Stat label="Past due" value={f.overdue} tone={f.overdue ? 'red' : undefined} sub={f.waitDays == null ? 'nothing waits' : `median wait ${dur(f.waitDays * D)}${f.waitRange && dur(f.waitRange[0] * D) !== dur(f.waitRange[1] * D) ? `, likely ${dur(f.waitRange[0] * D)} to ${dur(f.waitRange[1] * D)}` : ''}`} />
      </div>
      <div className="px-5 pt-2">
        <Intro more={<p>An invoice read in Intake is matched to its shipment and to the contract, line by line. It agrees, it is in doubt, or something is missing. Nothing is filled in for a missing value. A person approves, or the Finance desk inside the limit an admin set. Disputes are on the Invoices tab.</p>}>
          {f.all > 0 && (
            <span data-testid="before-paying-count">
              {f.all} arrived in all: {parts.join(', ')}.{aside.length ? ` Not counted: ${aside.join(', ')}.` : ''}
            </span>
          )}
          {k.workspace !== 'live' && <b className="font-medium text-amber"> Sandbox: these invoices are simulated.</b>}
        </Intro>
        {msg && <p role="status" className={cx('mt-1 text-body', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</p>}
      </div>
      {!f.open && !board.copies.length ? (
        <Empty title={f.all ? 'Every invoice is decided' : 'No carrier invoice has arrived'}>
          <p>Read an invoice in Intake, by document or email, and it appears here with its outcome.</p>
        </Empty>
      ) : (
        <div className="pb-6">
          {waiting.length > 0 && (
            <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={waiting.length} shown={shown.filter((r) => r.outcome !== 'decided').length} groupLabel="Invoices queue" countTestId="pay-queue-count" className="px-5 pt-3" />
          )}
          {waiting.length > 0 && shown.every((r) => r.outcome === 'decided') && <p className="px-5 pt-2 text-muted">No invoice in this queue.</p>}
          <Group id="arrived" title="Arrived, not checked yet" rows={of('arrived')} row={row} />
          <Group id="doubtful" title="In doubt" rows={of('doubtful')} row={row} />
          <Group id="cannot" title="Cannot be checked" rows={of('cannot')} row={row} />
          <Group id="agrees" title="Agrees with the contract" rows={of('agrees')} row={row} />
          {board.copies.length > 0 && (
            <section data-testid="pay-copies">
              <SectionHead title="Copies" note="Not counted, and never paid twice" />
              <ul className="border-t border-line">
                {board.copies.map((c) => (
                  <li key={c.item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line2 px-5 py-2.5 text-body">
                    <span className="min-w-0 flex-1 basis-60">
                      <span className="font-medium">{nameOf(c.partyId)}</span> <span className="mono text-small text-muted">{c.number}</span>
                      <span className="block text-muted">Same carrier, number and total as one already here.</span>
                    </span>
                    <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => act(async () => { await k.rejectStaging(c.item); return 'Copy put aside.'; })}>
                      Put aside
                    </Btn>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

const SHOWN = 20;
function Group({ id, title, rows, row }: { id: string; title: string; rows: PayRow[]; row: (r: PayRow) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  return (
    <section data-testid={`pay-${id}`} aria-label={title}>
      <SectionHead title={title} note={inv(rows.length)} />
      <ul className="border-t border-line">{(all ? rows : rows.slice(0, SHOWN)).map(row)}</ul>
      {rows.length > SHOWN && !all && (
        <div className="px-5 pt-2">
          <Btn onClick={() => setAll(true)}>Show all {rows.length}</Btn>
        </div>
      )}
    </section>
  );
}

function Line({ r, now, own, onOpen, onComplete, canWrite }: { r: PayRow; now: number; own: boolean; onOpen: (id: string) => void; onComplete: (item: StagingItem) => void; canWrite: boolean }) {
  const left = r.dueAt == null ? null : Math.ceil((r.dueAt - now) / D);
  const due = left == null ? 'No due date yet' : left < 0 || r.dueAt! < now ? `${days(Math.max(1, Math.floor((now - r.dueAt!) / D)))} past due` : left <= 1 ? 'Due within a day' : `Due in ${days(left)}`;
  const why =
    r.outcome === 'arrived' ? 'Everything needed was read.' : r.outcome === 'agrees' ? (own ? 'Every line matches. You changed a rate or tolerance it rests on, so someone else must approve it.' : r.invoice!.total <= 0 ? 'A credit note. It is matched to its dispute, not paid.' : 'Every line matches the contract and our own events.') : r.item ? `Missing: ${r.why[0]}` : r.why[0];
  return (
    <li className="flex flex-wrap items-start gap-x-5 gap-y-1.5 border-b border-line2 px-5 py-2.5 text-body" data-testid="pay-row" data-invoice={r.id}>
      <div className="min-w-0 flex-1 basis-72">
        <span className="font-medium">{nameOf(r.partyId)}</span> <span className="mono text-small text-muted">{r.number || 'number not read'}</span>
        <p className="break-words text-muted">
          {r.disputedAt != null && <span className="text-ink">Disputed {day(r.disputedAt)}. </span>}
          {why}
          {r.why.length > 1 && <span className="whitespace-nowrap"> (and {r.why.length - 1} more)</span>}
        </p>
      </div>
      <div className="tnum w-32 sm:text-right">
        <div className="font-medium">{r.total == null ? 'No total read' : money(r.total, r.ccy)}</div>
        {r.doubt > 0 && <div className="text-small text-red">{money(r.doubt, r.ccy)} in doubt</div>}
      </div>
      <div className="w-28 text-small">
        <div className={cx(left != null && r.dueAt! < now ? 'font-medium text-red' : left != null && left <= 7 ? 'text-amber' : 'text-muted')}>{due}</div>
        <div className="text-muted">{now - r.arrivedAt < 60_000 ? 'Just arrived' : `Waited ${dur(now - r.arrivedAt)}`}</div>
      </div>
      <div className="w-24 sm:text-right">
        {r.invoice ? (
          <Btn kind="line" onClick={() => onOpen(r.id)}>Open</Btn>
        ) : r.outcome === 'cannot' ? (
          <Btn kind="line" disabled={!canWrite} onClick={() => onComplete(r.item!)}>Complete it</Btn>
        ) : null}
      </div>
    </li>
  );
}
