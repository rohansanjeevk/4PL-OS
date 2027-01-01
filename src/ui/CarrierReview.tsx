// The carrier review pack (#498) on the carrier scorecards screen: one carrier and one quarter, the actions agreed at
// earlier reviews carried forward and ticked here, printed on A4 or downloaded as Excel to hand to that carrier.
// Everything in it is that carrier's own (kernel/carrierreview.ts).
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useKernel } from '@/kernel/kernel';
import { carrierReview, filterActions, marketText, previousQuarter, projectCarrierActions, quarterOf, reviewSheets, reviewSummary, actionError, ACTION_TEXT_MAX, type ActionQueue, type Quarter } from '@/kernel/carrierreview';
import { carrierName } from '@/kernel/carrierscore';
import { LOC } from '@/kernel/ref';
import { toWorkbook } from '@/kernel/sheets';
import { sources } from '@/kernel/sources';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { useMarket } from './MarketBeside';
import { loadXlsx, saveFile } from './xlsx';

const place = (id: string) => LOC[id]?.name ?? id;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const d1 = (x: number) => x.toFixed(1);

export function CarrierReviewPanel({ ships, carriers, initial }: { ships: ShipmentState[]; carriers: string[]; initial: string }) {
  const k = useKernel();
  const market = useMarket();
  const quarters = useMemo(() => {
    const out: Quarter[] = [];
    let q = quarterOf(k.now);
    for (let i = 0; i < 5; i++) (out.push(q), (q = previousQuarter(q)));
    return out;
  }, [k.now]);
  const [partyId, setPartyId] = useState(initial);
  const [qi, setQi] = useState(1); // the last full quarter
  const [text, setText] = useState('');
  const [owner, setOwner] = useState<'us' | 'carrier'>('carrier');
  const [due, setDue] = useState('');
  const [msg, setMsg] = useState('');
  const [printing, setPrinting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<ActionQueue>('all');
  useEffect(() => setPartyId(initial), [initial]);
  const qr = quarters[qi];
  const actions = useMemo(() => projectCarrierActions(k.events), [k.events]);
  const costInputs = sources.costInputs.read(k.events);
  const r = useMemo(
    () => carrierReview({ partyId, quarter: qr, ships, invoices: k.invoices, tenders: k.tenders, exceptions: k.exceptions, claims: k.claims, cards: k.rateCards, market: { series: market.series, settings: market.settings }, costInputs, actions }),
    [partyId, qr, ships, k.invoices, k.tenders, k.exceptions, k.claims, k.rateCards, market, costInputs, actions],
  );
  const simulated = k.workspace === 'sandbox';
  const canWrite = k.can('CARRIER_ACTION_SET');

  useEffect(() => {
    if (!printing) return;
    document.body.classList.add('print-sheet');
    const done = () => {
      document.body.classList.remove('print-sheet');
      window.removeEventListener('afterprint', done);
      setPrinting(false);
    };
    window.addEventListener('afterprint', done);
    const timer = setTimeout(() => {
      try {
        window.print();
      } catch {
        done();
      }
    }, 50);
    return () => clearTimeout(timer);
  }, [printing]);

  const download = async () => {
    setBusy(true);
    try {
      const X = await loadXlsx();
      const specs = reviewSheets(r, simulated);
      const now = Date.now();
      const wb = toWorkbook(X, specs[0], now);
      for (const s of specs.slice(1)) {
        const one = toWorkbook(X, s, now);
        X.utils.book_append_sheet(wb, one.Sheets[one.SheetNames[0]], one.SheetNames[0]);
      }
      const buf = X.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
      saveFile(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `carrier-review-${slug(r.name)}-${slug(qr.key)}.xlsx`);
    } finally {
      setBusy(false);
    }
  };

  const agree = async () => {
    const err = actionError({ text, partyId });
    if (err) return setMsg(err);
    const id = `ca_${partyId}_${Date.now().toString(36)}`;
    await k.record({ type: 'CARRIER_ACTION_SET', actionId: id, partyId, text: text.trim(), owner, dueAt: due ? Date.parse(due) : null, quarter: quarters[0].key }, 'caction', id);
    setText('');
    setDue('');
    setMsg('Action saved. It is carried into each review until it is ticked.');
  };
  const tick = (actionId: string, done: boolean) => k.record({ type: 'CARRIER_ACTION_DONE', actionId, partyId, done }, 'caction', `${actionId}:${done ? 'done' : 'open'}:${Date.now()}`);

  const summary = reviewSummary(r);
  const queueOptions: readonly QueueOption<ActionQueue>[] = [
    ['open', 'Open', 'Queue: review actions open', filterActions(r.actions, 'open', k.now).length],
    ['overdue', 'Overdue', 'Queue: review actions overdue', filterActions(r.actions, 'overdue', k.now).length],
    ['carried', 'Carried forward', 'Queue: review actions carried forward', filterActions(r.actions, 'carried', k.now).length],
    ['done', 'Done', 'Queue: review actions done', filterActions(r.actions, 'done', k.now).length],
    ['all', 'All actions', 'Queue: every review action', r.actions.length],
  ];
  const shownActions = queueShown(r.actions, filterActions(r.actions, queue, k.now), queueOptions.map((o) => o[3]));
  return (
    <section className="border-t border-line bg-bg px-5 py-3" data-testid="carrier-review">
      <h3 className="text-[13px] font-semibold">Quarterly review pack for one carrier</h3>
      <p className="mt-0.5 text-[12px] text-muted">Only that carrier&apos;s own records, so it can be handed to them: no other carrier&apos;s name, rates or volume, and nothing the team charges its clients.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
        <select aria-label="Carrier" className="rounded border border-line bg-raise px-1.5 py-1" value={partyId} onChange={(e) => setPartyId(e.target.value)}>
          {carriers.map((id) => (
            <option key={id} value={id}>
              {carrierName(id)}
            </option>
          ))}
        </select>
        <select aria-label="Quarter" className="rounded border border-line bg-raise px-1.5 py-1" value={qi} onChange={(e) => setQi(Number(e.target.value))}>
          {quarters.map((q, i) => (
            <option key={q.key} value={i}>
              {q.label}
              {i === 0 ? ' (so far)' : ''}
            </option>
          ))}
        </select>
        <Btn kind="line" disabled={busy} onClick={download}>
          {busy ? 'Preparing…' : 'Download (Excel)'}
        </Btn>
        <Btn kind="line" onClick={() => setPrinting(true)} title="Opens the print dialog: choose Save as PDF to keep a file">
          Print or save as PDF
        </Btn>
        {simulated && <span className="text-[12px] text-amber">Practice data: every figure here is simulated.</span>}
      </div>
      <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-[12.5px]" data-testid="carrier-review-summary">
        {summary.slice(2).map((x) => (
          <div key={x.item} className="contents">
            <dt className="text-muted">{x.item}</dt>
            <dd>{x.value}</dd>
          </div>
        ))}
      </dl>
      {r.lanes.length > 0 && (
        <table className="mt-3 w-full max-w-[720px] text-[12.5px]" aria-label="Transit by lane">
          <thead>
            <tr className="text-left text-muted">
              <th className="font-normal">Lane</th>
              <th className="font-normal">Legs</th>
              <th className="font-normal">Median days</th>
              <th className="font-normal">10th to 90th percentile</th>
            </tr>
          </thead>
          <tbody>
            {r.lanes.slice(0, 10).map((l) => (
              <tr key={`${l.from}|${l.to}`} className="border-t border-line">
                <td>
                  {place(l.from)} to {place(l.to)}
                </td>
                <td className="tnum">{l.legs}</td>
                <td className="tnum">{d1(l.p50)}</td>
                <td className="tnum">
                  {d1(l.p10)} to {d1(l.p90)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {r.rates.length > 0 && (
        <table className="mt-3 w-full text-[12.5px]" aria-label="The carrier's rates">
          <thead>
            <tr className="text-left text-muted">
              <th className="font-normal">Lane</th>
              <th className="font-normal">Rate</th>
              <th className="font-normal">Against market</th>
              <th className="font-normal">Against the should-cost estimate</th>
            </tr>
          </thead>
          <tbody>
            {r.rates.slice(0, 12).map((x) => (
              <tr key={`${x.cardId}|${x.equipment}`} className="border-t border-line align-top">
                <td>
                  {place(x.from)} to {place(x.to)}
                  {x.equipment !== '*' ? `, ${x.equipment}` : ''}
                </td>
                <td className="tnum">
                  {x.rate.toLocaleString('en-IN')} {x.ccy} per {x.basis}
                </td>
                <td>{marketText(x.market)}</td>
                <td>{x.should ? x.should.text : x.mode === 'road' ? 'Estimate incomplete' : 'Road only'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h4 className="mt-3 text-[12.5px] font-semibold">Agreed actions</h4>
      {!r.actions.length ? (
        <p className="text-[12.5px] text-muted">None agreed or carried forward for this quarter.</p>
      ) : (
        <>
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={r.actions.length} shown={shownActions.length} groupLabel="Review action queue" countTestId="carrier-review-action-queue-count" />
        {!shownActions.length && <p className="mt-2 text-[12.5px] text-muted">No actions in this queue.</p>}
        <ul className="mt-1 space-y-1 text-[12.5px]">
          {shownActions.map((a) => (
            <li key={a.id} className="flex items-start gap-2">
              <input type="checkbox" aria-label={`Done: ${a.text}`} checked={a.ticked} disabled={!canWrite} onChange={(e) => tick(a.id, e.target.checked)} className="mt-[3px]" />
              <span className={cx(a.ticked && 'text-muted line-through')}>
                {a.text}
                <span className="ml-1 text-[11.5px] text-muted">
                  {a.owner === 'us' ? 'us' : r.name}, agreed {a.quarter}
                  {a.carried && !a.ticked ? ', carried forward' : ''}
                  {a.dueAt ? `, due ${new Date(a.dueAt).toISOString().slice(0, 10)}` : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
        </>
      )}
      {canWrite && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
          <input aria-label="New action" className="w-[320px] rounded border border-line bg-raise px-2 py-1" placeholder="What was agreed" maxLength={ACTION_TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} />
          <select aria-label="Who" className="rounded border border-line bg-raise px-1.5 py-1" value={owner} onChange={(e) => setOwner(e.target.value as 'us' | 'carrier')}>
            <option value="carrier">The carrier</option>
            <option value="us">Us</option>
          </select>
          <input aria-label="Due" type="date" className="rounded border border-line bg-raise px-1.5 py-1" value={due} onChange={(e) => setDue(e.target.value)} />
          <Btn kind="line" onClick={agree} disabled={!text.trim()}>
            Add action
          </Btn>
          {msg && <span className="text-[12px] text-muted">{msg}</span>}
        </div>
      )}
      {printing &&
        createPortal(
          <div data-print-sheet className="hidden bg-white p-6 text-[11.5px] text-black print:block">
            <h1 className="text-[15px] font-semibold">
              {r.name}: quarterly review, {qr.label}
            </h1>
            {simulated && <p>Practice data: every figure in this pack is simulated.</p>}
            <table className="mt-2 w-full border-collapse">
              <tbody>
                {summary.slice(1).map((x) => (
                  <tr key={x.item} className="border-b border-gray-300 align-top">
                    <th className="w-1/4 py-1 pr-3 text-left font-medium">{x.item}</th>
                    <td className="py-1">{x.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {r.lanes.length > 0 && (
              <>
                <h2 className="mt-3 text-[12.5px] font-semibold">Transit by lane (days)</h2>
                <table className="w-full border-collapse">
                  <tbody>
                    {r.lanes.map((l) => (
                      <tr key={`${l.from}|${l.to}`} className="border-b border-gray-200">
                        <td>
                          {place(l.from)} to {place(l.to)}
                        </td>
                        <td>{l.legs} legs</td>
                        <td>
                          median {d1(l.p50)}, {d1(l.p10)} to {d1(l.p90)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {r.rates.length > 0 && (
              <>
                <h2 className="mt-3 text-[12.5px] font-semibold">Your rates</h2>
                <table className="w-full border-collapse">
                  <tbody>
                    {r.rates.map((x) => (
                      <tr key={`${x.cardId}|${x.equipment}`} className="border-b border-gray-200 align-top">
                        <td>
                          {place(x.from)} to {place(x.to)}
                          {x.equipment !== '*' ? `, ${x.equipment}` : ''}
                        </td>
                        <td>
                          {x.rate.toLocaleString('en-IN')} {x.ccy} per {x.basis}
                        </td>
                        <td>{marketText(x.market)}</td>
                        <td>{x.should ? x.should.text : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <h2 className="mt-3 text-[12.5px] font-semibold">Agreed actions</h2>
            {r.actions.length ? (
              <ul>
                {r.actions.map((a) => (
                  <li key={a.id}>
                    {a.ticked ? '☑' : '☐'} {a.text} ({a.owner === 'us' ? 'us' : r.name}, agreed {a.quarter})
                  </li>
                ))}
              </ul>
            ) : (
              <p>None.</p>
            )}
          </div>,
          document.body,
        )}
    </section>
  );
}
