// A shipment's Documents tab → Electronic trade documents (#1035): our own record of its bill of lading, the checks
// before it is issued and who holds it, and an eFTI-style data set for a leg in the EU. Practice only for now.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { LegState, ShipmentState } from '@/kernel/types';
import {
  billKey, draftBill, eftiDataSet, eftiFile, eftiLegs, filterBillFields, filterEftiRows, FORM_LABEL, issueEvent, NOT_CERTIFIED, NOT_TITLE, oceanLeg, practicePapers, projectBills, STANDARDS, stepEvent,
  type BillField, type BillFieldQueue, type BillForm, type BillState, type EftiQueue, type ETradeEvent, type Standard,
} from '@/kernel/etrade';
import { PARTY } from '@/kernel/ref';
import { Btn, cx } from './bits';
import { QueueFilter, queueFilterVisible, queueShown, type QueueOption } from './QueueFilter';
import { abs, day } from './format';
import { saveFile } from './savefile';

const input = 'h-7 w-full rounded-control border border-line bg-bg px-2 text-[16px] sm:text-body';
type Act = (f: () => Promise<unknown>, done: string) => Promise<void>;

export function ETradeDocs({ s, canWrite }: { s: ShipmentState; canWrite: boolean }) {
  const k = useKernel();
  const bills = useMemo(() => projectBills(k.events), [k.events]);
  const legs = useMemo(() => eftiLegs(s), [s]);
  const ocean = oceanLeg(s);
  if (!k.canSimulate || (!ocean && !legs.length)) return null;
  return (
    <>
      {ocean && <Bill s={s} bill={bills.get(s.id)} canWrite={canWrite} />}
      {legs.length > 0 && <Efti s={s} legs={legs} />}
    </>
  );
}

function Source({ std }: { std: Standard }) {
  return (
    <details className="text-small text-muted">
      <summary className="cursor-pointer">
        {std.name}, version {std.version}, checked {day(Date.parse(std.checked))}
      </summary>
      <ul className="mt-1 list-disc pl-5">
        {std.sources.map((x) => (
          <li key={x.url}>
            <a className="underline" href={x.url} target="_blank" rel="noreferrer">
              {x.label}
            </a>
          </li>
        ))}
      </ul>
      <p className="mt-1">{std.unverified}</p>
    </details>
  );
}

function Fields({ fields }: { fields: BillField[] }) {
  const [queue, setQueue] = useState<BillFieldQueue>('all');
  const shown = filterBillFields(fields, queue);
  return (
    <details className="text-small">
      <summary className="cursor-pointer">
        {filterBillFields(fields, 'held').length} of {fields.length} fields, with DCSA’s name for each
      </summary>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {(
          [
            ['missing', 'Still missing', 'Queue: bill fields still missing'],
            ['held', 'Held', 'Queue: bill fields held'],
            ['all', 'All fields', 'Queue: every bill field'],
          ] as const
        ).map(([v, label, aria]) => (
          <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted">
          {shown.length} of {fields.length} shown
        </span>
      </div>
      {shown.length === 0 && <p className="mt-1.5 text-muted">No fields in this queue.</p>}
      <dl className="mt-1 divide-y divide-line2" data-testid="bill-fields">
        {shown.map((f) => (
          <div key={f.key} className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 py-1 sm:grid-cols-[150px_minmax(0,1fr)]">
            <dt>{f.label}</dt>
            <dd className="min-w-0 break-words">
              {f.value ?? <span className="text-amber">Missing{f.note ? `. ${f.note}` : ''}</span>}
              <div className="text-label text-muted">
                <span className="mono">{f.dcsa}</span>
                {f.source ? ` · from ${f.source}` : ''}
              </div>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function Bill({ s, bill, canWrite }: { s: ShipmentState; bill?: BillState; canWrite: boolean }) {
  const k = useKernel();
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const act: Act = async (f, done) => {
    setBusy(true);
    try {
      await f();
      setMsg({ text: done, bad: false });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), bad: true });
    } finally {
      setBusy(false);
    }
  };
  const write = (e: ETradeEvent) => k.record(e as unknown as { type: string } & Record<string, unknown>, 'etrade', billKey(bill, e));
  const can = canWrite && !busy;
  return (
    <section aria-label="Bill of lading record" data-testid="bill-record" className="space-y-2 rounded-card border border-line bg-raise p-3 text-body">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="font-semibold">Bill of lading record</h3>
        <span className={cx('text-small', bill?.surrendered ? 'text-ok' : 'text-muted')}>
          {!bill ? 'Not issued' : bill.form === 'waybill' ? 'Sea waybill: no surrender needed' : bill.surrendered ? `Surrendered ${day(bill.surrendered.at)}` : `Held by ${bill.holder}`}
        </span>
      </div>
      <p className="text-small text-muted">Practice only. {NOT_TITLE}</p>
      {bill ? <Issued bill={bill} can={can} act={act} write={write} /> : <Draft s={s} can={can} act={act} write={write} />}
      {msg && (
        <p role={msg.bad ? 'alert' : 'status'} className={cx('text-small', msg.bad ? 'text-red' : 'text-muted')}>
          {msg.text}
        </p>
      )}
      <Source std={STANDARDS.dcsa} />
    </section>
  );
}

function Draft({ s, can, act, write }: { s: ShipmentState; can: boolean; act: Act; write: (e: ETradeEvent) => Promise<void> }) {
  const k = useKernel();
  const docs = k.docs.get(s.id) ?? [];
  const [form, setForm] = useState<BillForm>('electronic');
  const [toOrder, setToOrder] = useState(true);
  const [holder, setHolder] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const d = draftBill(s, docs, k.docDecisions, form, toOrder);
  const open = d.checks.filter((c) => !c.settled);
  const first = holder ?? d.fields.find((f) => f.key === 'shipper')?.value ?? '';
  return (
    <>
      {!docs.length && (
        <Btn
          kind="line"
          disabled={!can}
          onClick={() =>
            act(async () => {
              for (const doc of practicePapers(s)) await k.attachDoc(s.id, doc);
            }, 'Three made-up papers are attached: a bill, an invoice and a packing list.')
          }
        >
          Attach practice papers
        </Btn>
      )}
      <Fields fields={d.fields} />
      <p className="text-small">
        <span className="text-amber">Missing:</span> {d.missing.join(', ')}.
      </p>
      <div data-testid="bill-checks">
        <h4 className="text-small font-medium">Checks before issue</h4>
        {d.checks.length > 0 && (
          <ul className="mt-1 space-y-1 text-small">
            {d.checks.map((c, i) => (
              <li key={i} className={c.settled ? 'text-muted' : ''}>
                <span className={cx('font-medium', !c.settled && 'text-red')}>{c.settled ? 'Settled' : 'Differs'}</span> · {c.label}: {c.first.value} on {c.first.source}; {c.second.value} on {c.second.source}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-small text-muted">
          {open.length ? 'Settle a difference from the booking under Differences above. ' : docs.length ? 'No open differences among the fields that were read. ' : ''}
          {d.notCompared.length > 0 && `Not compared, because none is attached: ${d.notCompared.join(', ')}.`}
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-small text-muted">
          Kind of bill
          <select className={cx(input, 'mt-0.5 text-ink')} value={form} onChange={(e) => setForm(e.target.value as BillForm)}>
            {(['electronic', 'paper', 'waybill'] as const).map((x) => (
              <option key={x} value={x}>
                {FORM_LABEL[x]}
              </option>
            ))}
          </select>
        </label>
        {form !== 'waybill' && (
          <label className="text-small text-muted">
            Issued to (first holder)
            <input className={cx(input, 'mt-0.5 text-ink')} value={first} onChange={(e) => setHolder(e.target.value)} />
          </label>
        )}
      </div>
      {form !== 'waybill' && (
        <label className="flex items-center gap-2 text-small">
          <input type="checkbox" checked={toOrder} onChange={(e) => setToOrder(e.target.checked)} /> Made out to order, so it can change hands
        </label>
      )}
      {open.length > 0 && (
        <label className="block text-small text-muted">
          Why issue it with {open.length === 1 ? 'this difference' : `these ${open.length} differences`}
          <input className={cx(input, 'mt-0.5 text-ink')} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      {d.blocked.length > 0 && <p className="text-small text-amber">Not ready to issue: the shipment and its papers do not give {d.blocked.join(', ')}.</p>}
      <Btn kind="solid" disabled={!can || d.blocked.length > 0 || (open.length > 0 && !reason.trim())} onClick={() => act(async () => write(issueEvent(s, d, { form, toOrder, holder: first, reason, canSimulate: k.canSimulate })), 'Issued on our record.')}>
        Record the issue
      </Btn>
    </>
  );
}

function Issued({ bill, can, act, write }: { bill: BillState; can: boolean; act: Act; write: (e: ETradeEvent) => Promise<void> }) {
  const k = useKernel();
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState('');
  const [why, setWhy] = useState('');
  const holder = from ?? bill.holder ?? '';
  const step = (e: Exclude<ETradeEvent, { type: 'BL_ISSUED' }>, done: string) =>
    act(async () => {
      await write(stepEvent(bill, e));
      setFrom(null);
      setTo('');
      setWhy('');
    }, done);
  return (
    <>
      <p className="text-small">
        {FORM_LABEL[bill.form]} <span className="mono">{bill.number}</span>
        {bill.form !== 'waybill' && (bill.toOrder ? ', made out to order' : ', to a named consignee')}
      </p>
      {bill.accepted && (
        <p className="text-small text-amber">
          Issued with open differences ({bill.accepted.differences.join('; ')}): {bill.accepted.reason}
        </p>
      )}
      <ol className="list-decimal space-y-0.5 pl-5 text-small" data-testid="bill-history">
        {bill.history.map((h, i) => (
          <li key={i}>
            {h.what} <span className="text-muted">· {abs(h.at)}, {k.nameOf(h.by)}</span>
          </li>
        ))}
      </ol>
      {bill.refused.length > 0 && (
        <ul className="space-y-0.5 text-small text-red">
          {bill.refused.map((h, i) => (
            <li key={i}>
              Not counted: {h.what} · {abs(h.at)}
            </li>
          ))}
        </ul>
      )}
      {bill.holder && (
        <div className="space-y-2 border-t border-line2 pt-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-small text-muted">
              Handed over by
              <input className={cx(input, 'mt-0.5 text-ink')} value={holder} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="text-small text-muted">
              Received by
              <input className={cx(input, 'mt-0.5 text-ink')} placeholder="A bank, the buyer, or the carrier" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn kind="line" disabled={!can || !to.trim()} onClick={() => step({ type: 'BL_TRANSFERRED', billId: bill.id, from: holder, to: to.trim() }, 'Transfer recorded.')}>
              Record a transfer
            </Btn>
            <Btn kind="line" disabled={!can || !to.trim()} onClick={() => step({ type: 'BL_SURRENDERED', billId: bill.id, from: holder, to: to.trim() }, 'Surrender recorded.')}>
              Record the surrender
            </Btn>
          </div>
          {bill.form === 'electronic' && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-[180px] flex-1 text-small text-muted">
                Why it goes back to paper
                <input className={cx(input, 'mt-0.5 text-ink')} value={why} onChange={(e) => setWhy(e.target.value)} />
              </label>
              <Btn kind="line" disabled={!can || !why.trim()} onClick={() => step({ type: 'BL_TO_PAPER', billId: bill.id, from: holder, reason: why.trim() }, 'Returned to paper on our record.')}>
                Return to paper
              </Btn>
            </div>
          )}
        </div>
      )}
      <Fields fields={bill.fields} />
    </>
  );
}

function Efti({ s, legs }: { s: ShipmentState; legs: LegState[] }) {
  const k = useKernel();
  const [seq, setSeq] = useState(legs[legs.length - 1].seq);
  const [msg, setMsg] = useState('');
  const [queue, setQueue] = useState<EftiQueue>('all');
  const leg = legs.find((l) => l.seq === seq) ?? legs[0];
  const d = eftiDataSet(s, leg, k.docs.get(s.id) ?? [], k.docDecisions, (id) => PARTY[id]?.name);
  const queueOptions: QueueOption<EftiQueue>[] = (
    [
      ['attention', 'Needs attention', 'Queue: eFTI elements needing a look'],
      ['noted', 'Missing, with a reason', 'Queue: missing eFTI elements with a reason said'],
      ['present', 'Present', 'Queue: eFTI elements present'],
      ['all', 'All elements', 'Queue: every eFTI element'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterEftiRows(d.rows, v).length]);
  const shown = queueShown(d.rows, filterEftiRows(d.rows, queue), queueOptions.map((o) => o[3]));
  const effQueue: EftiQueue = queueFilterVisible(d.rows.length, queueOptions.map((o) => o[3])) ? queue : 'all';
  const missing = filterEftiRows(shown, 'attention');
  const present = filterEftiRows(shown, 'present');
  return (
    <section aria-label="eFTI-style data set" data-testid="efti-set" className="space-y-2 rounded-card border border-line bg-raise p-3 text-body">
      <h3 className="font-semibold">
        EU freight data set, leg {d.leg}: {d.from} to {d.to}
      </h3>
      <p className="text-small text-muted">Practice only. {NOT_CERTIFIED}</p>
      {legs.length > 1 && (
        <label className="block text-small text-muted">
          Leg
          <select className={cx(input, 'mt-0.5 text-ink')} value={leg.seq} onChange={(e) => setSeq(Number(e.target.value))}>
            {legs.map((l) => (
              <option key={l.seq} value={l.seq}>
                Leg {l.seq}, {l.mode}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="text-small">
        {d.present} of {d.rows.length} elements present.
      </p>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={d.rows.length} shown={shown.length} groupLabel="Filter eFTI elements by queue" className="" />
      {shown.length === 0 && <p className="text-small text-muted">No elements in this queue.</p>}
      {missing.length > 0 && (
        <ul className="space-y-0.5 text-small" data-testid="efti-missing">
          {missing.map((r) => (
            <li key={r.id}>
              <span className="text-amber">Missing</span> · {r.object}, {r.name} <span className="mono text-label text-muted">{r.id}</span>
              {r.note ? `. ${r.note}` : ''}
            </li>
          ))}
        </ul>
      )}
      {present.length > 0 && (
        <details key={effQueue} open={effQueue === 'present'} className="text-small">
          <summary className="cursor-pointer">What is present</summary>
          <ul className="mt-1 space-y-0.5">
            {present.map((r) => (
              <li key={r.id} className="break-words">
                {r.object}, {r.name}: {r.value}
                {r.unit ? ` ${r.unit}` : ''} <span className="text-label text-muted">
                  <span className="mono">{r.id}</span> · from {r.source}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <Btn kind="line" onClick={async () => setMsg(await saveFile(`efti-preparation-${d.ref}-leg${d.leg}.json`, eftiFile(d, Date.now(), true), 'application/json'))}>
        Save the preparation file
      </Btn>
      {msg && (
        <p role="status" className="text-small text-muted">
          {msg}
        </p>
      )}
      <Source std={STANDARDS.efti} />
    </section>
  );
}
