import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOCATIONS, MODE_LABEL, PARTY } from '@/kernel/ref';
import type { Mode } from '@/kernel/types';
import { FALLBACK } from '@/kernel/lateness';
import { clientCopy, filterQuotes, laneName, newLane, priceLane, projectQuotes, ratesFromQuote, winRate, type Quote, type QuoteLane, type QuoteQueue, type QuoteState } from '@/kernel/quote';
import { askedByLabel, offerFor, orderFromRequest, orderIdFor, projectRequests, quoteFromRequest, REQUEST_STATUS, type QuoteRequest, type RequestState, type Via } from '@/kernel/portalquote';
import { Btn, cx, Empty, Intro, ModeIcon, PageHead, rowOpen } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { QuoteRequestForm } from './QuoteRequestForm';
import { day } from './format';

const D = 864e5;
const inr = (v: number | null | undefined) => (v == null ? '—' : `₹${Math.round(v).toLocaleString('en-IN')}`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const quoteNumber = (t: number, n: number) => {
  const d = new Date(t);
  return `Q-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(n).padStart(3, '0')}`;
};
const STATUS: Record<QuoteState['status'], [string, string]> = { draft: ['Draft', 'text-muted'], sent: ['Sent', 'text-amber'], won: ['Won', 'text-ok'], lost: ['Lost', 'text-red'], withdrawn: ['Withdrawn', 'text-muted'] };

/** Quotes and the sales pipeline (#121): price new lanes, approve and send, track to won or lost. */
export function QuotesView() {
  const k = useKernel();
  const quotes = useMemo(() => projectQuotes(k.events), [k.events]);
  const list = [...quotes.values()].sort((a, b) => b.draftedAt - a.draftedAt);
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [fromReq, setFromReq] = useState<QuoteRequest | null>(null);
  const [queue, setQueue] = useState<QuoteQueue>('all');
  const requests = useMemo(() => projectRequests(k.events, quotes, Date.now()), [k.events, quotes]);
  const cur = (sel && quotes.get(sel)) || (!creating ? list[0] : undefined);
  const wr = winRate(list);
  const queueOptions: readonly QueueOption<QuoteQueue>[] = (
    [
      ['draft', 'Draft', 'Queue: draft quotes'],
      ['sent', 'Out with clients', 'Queue: quotes out with clients'],
      ['won', 'Won', 'Queue: won quotes'],
      ['lost', 'Lost', 'Queue: lost quotes'],
      ['withdrawn', 'Withdrawn', 'Queue: withdrawn quotes'],
      ['all', 'All quotes', 'Queue: every quote'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterQuotes(list, v).length]);
  const shown = queueShown(list, filterQuotes(list, queue), queueOptions.map((o) => o[3]));
  return (
    <div className="scroll-y h-full">
      <PageHead
        title="Quotes"
        sub={
          <>
            <div data-testid="win-rate">
              {wr.rate == null ? 'No quote has been won or lost yet.' : `Won ${wr.won} of ${wr.decided} decided: ${pct(wr.rate)} (${pct(wr.lo!)}–${pct(wr.hi!)}).`} {filterQuotes(list, 'sent').length} out with clients.
            </div>
            <Intro className="" more={<>A lane’s price is its contract freight cost (the lowest rate card on the lane, or a cost you enter) divided by one minus the target margin. The lane’s expected lateness cost is an estimate from its carriers’ history and is kept on its own line, as an optional surcharge. The client’s copy shows prices only, never cost or margin. Approving records that a person checked it. Nothing is emailed from here, but a quote that prices a client’s request appears in that client’s portal as soon as it is approved, in the live workspace.</>}>
              Prices come from contract freight cost and the target margin. A person approves each quote.
            </Intro>
          </>
        }
      >
          <Btn kind="solid" disabled={!k.canWrite} onClick={() => (setFromReq(null), setCreating(true), setSel(null))}>
            New quote
          </Btn>
      </PageHead>
      <Requests requests={requests} onPick={(id) => (setSel(id), setCreating(false))} onPrice={(r) => (setFromReq(r), setCreating(true), setSel(null))} />
      {list.length > 0 && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={list.length} shown={shown.length} groupLabel="Filter quotes by queue" countTestId="quote-queue-count" className="px-5" />
      )}
      {list.length > 0 && (
        <table className="w-full text-[12.5px]" aria-label="Quotes">
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="px-5 py-1 font-normal">Quote</th>
              <th className="font-normal">Client</th>
              <th className="font-normal">What</th>
              <th className="text-right font-normal">Lanes</th>
              <th className="font-normal pl-4">Status</th>
              <th className="font-normal">Drafted</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((q) => (
              <tr key={q.id} {...rowOpen(() => (setSel(q.id), setCreating(false)))} className={cx('cursor-pointer border-b border-line2', cur?.id === q.id ? 'bg-sel' : 'hover:bg-hover')}>
                <td className="mono px-5 py-1.5">{q.number}</td>
                <td>{q.clientId ? CLIENT[q.clientId]?.name ?? q.clientId : `${q.prospect ?? 'Prospect'} (prospect)`}</td>
                <td>{q.title}</td>
                <td className="tnum text-right">{q.lanes.length}</td>
                <td className={cx('pl-4', STATUS[q.status][1])}>{STATUS[q.status][0]}</td>
                <td className="text-muted">{day(q.draftedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.length > 0 && !shown.length && <p className="px-5 py-2 text-muted">No quote in this queue.</p>}
      {creating ? <NewQuote key={fromReq?.id ?? 'new'} count={list.length} from={fromReq} onDone={(id) => (setCreating(false), setFromReq(null), setSel(id))} /> : cur ? <QuoteDetail q={cur} /> : <Empty title="No quotes yet">Start one with “New quote”: pick the client, the lanes and the volume.</Empty>}
    </div>
  );
}

function NewQuote({ count, from, onDone }: { count: number; from?: QuoteRequest | null; onDone: (id: string) => void }) {
  const k = useKernel();
  // priced from a client's request (#188): its client, one lane for one shipment, and the request's id
  const seed = useMemo(() => (from ? quoteFromRequest(from, '', { id: '', margin: 0.12, lateCostPerDayInr: FALLBACK.standard }) : null), [from]);
  const [clientId, setClientId] = useState(from?.clientId ?? CLIENTS[0]?.id ?? '');
  const [prospect, setProspect] = useState('');
  const [title, setTitle] = useState(seed?.title ?? 'New lanes');
  const [margin, setMargin] = useState(12);
  const [lateDay, setLateDay] = useState(FALLBACK.standard);
  const [surcharge, setSurcharge] = useState(false);
  const [lanes, setLanes] = useState<QuoteLane[]>(seed?.lanes ?? []);
  const [l, setL] = useState(from ? { mode: from.mode, from: from.from, to: from.to, volume: '1', cost: '' } : { mode: 'ocean' as Mode, from: LOCATIONS[0]?.id ?? '', to: LOCATIONS[1]?.id ?? '', volume: '10', cost: '' });
  const add = () => {
    if (!l.from || !l.to || l.from === l.to || !(Number(l.volume) > 0)) return;
    const was = lanes.find((x) => x.key === `${l.mode}|${l.from}|${l.to}`);
    const lane = { ...newLane(l.mode, l.from, l.to, Number(l.volume)), ...(was ? { units: was.units } : {}), ...(Number(l.cost) > 0 ? { enteredCostInr: Number(l.cost) } : {}) };
    setLanes((xs) => [...xs.filter((x) => x.key !== lane.key), lane]);
  };
  const save = async () => {
    const t = Date.now();
    const id = `q_${t.toString(36)}`;
    const quote: Quote = { id, number: quoteNumber(t, count + 1), clientId, ...(clientId ? {} : { prospect: prospect.trim() || 'Prospect' }), title: title.trim() || 'Quote', lanes, margin: Math.min(0.9, Math.max(0, margin / 100)), lateCostPerDayInr: Math.max(0, lateDay), surcharge, validDays: seed?.validDays ?? 30, ...(from && clientId === from.clientId ? { requestId: from.id } : {}) };
    await k.record({ type: 'QUOTE_DRAFTED', quote }, 'quote', `${id}:draft:${t}`);
    onDone(id);
  };
  return (
    <section className="space-y-3 px-5 py-3 text-[12.5px]" aria-label="New quote">
      {from && (
        <p className="text-muted">
          Pricing {CLIENT[from.clientId]?.name ?? from.clientId}’s request: one shipment, {from.description}, {from.weightKg.toLocaleString('en-IN')} kg, {from.volumeCbm} cubic metres. If no rate card prices the lane, enter a freight cost below and add the lane again. Valid for {seed?.validDays} days once approved.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5">
          Client
          <select className={input} aria-label="Client for the quote" value={clientId} disabled={!!from} onChange={(e) => setClientId(e.target.value)}>
            {CLIENTS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="">A prospect</option>
          </select>
        </label>
        {!clientId && <input className={cx(input, 'w-[180px]')} aria-label="Prospect’s name" placeholder="Prospect’s name" value={prospect} onChange={(e) => setProspect(e.target.value)} />}
        <label className="flex items-center gap-1.5">
          Title <input className={cx(input, 'w-[200px]')} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="flex items-center gap-1.5">
          Target margin <input type="number" min={0} max={90} aria-label="Target margin" className={cx(input, 'w-[60px]')} value={margin} onChange={(e) => setMargin(Number(e.target.value) || 0)} />%
        </label>
        <label className="flex items-center gap-1.5">
          Cost of a day late ₹ <input type="number" min={0} step={1000} className={cx(input, 'w-[90px]')} value={lateDay} onChange={(e) => setLateDay(Number(e.target.value) || 0)} />
          {lateDay === FALLBACK.standard && <span className="text-muted">(standard fallback, an assumption)</span>}
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={surcharge} onChange={(e) => setSurcharge(e.target.checked)} /> Offer a delay-risk surcharge
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className={input} aria-label="Mode" value={l.mode} onChange={(e) => setL({ ...l, mode: e.target.value as Mode })}>
          {(['ocean', 'air', 'road'] as Mode[]).map((m) => (
            <option key={m} value={m}>
              {MODE_LABEL[m]}
            </option>
          ))}
        </select>
        <select className={input} aria-label="From" value={l.from} onChange={(e) => setL({ ...l, from: e.target.value })}>
          {LOCATIONS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        →
        <select className={input} aria-label="To" value={l.to} onChange={(e) => setL({ ...l, to: e.target.value })}>
          {LOCATIONS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <input className={cx(input, 'w-[110px]')} aria-label="Shipments a month" placeholder="Shipments a month" value={l.volume} onChange={(e) => setL({ ...l, volume: e.target.value })} />
        <input className={cx(input, 'w-[190px]')} aria-label="Freight cost a shipment" placeholder="Freight cost ₹, if no rate card" value={l.cost} onChange={(e) => setL({ ...l, cost: e.target.value })} />
        <Btn kind="line" onClick={add}>
          Add lane
        </Btn>
      </div>
      {lanes.length > 0 && (
        <ul className="space-y-0.5">
          {lanes.map((x) => (
            <li key={x.key}>
              <ModeIcon m={x.mode} className="mr-1 inline" /> {laneName(x)}, {x.volume} shipments a month{x.enteredCostInr ? `, entered cost ${inr(x.enteredCostInr)}` : ''}{' '}
              <button className="text-muted hover:text-ink" onClick={() => setLanes((xs) => xs.filter((y) => y.key !== x.key))}>
                remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <Btn kind="solid" disabled={!lanes.length || !k.canWrite} onClick={save}>
        Save the draft
      </Btn>
    </section>
  );
}

function QuoteDetail({ q }: { q: QuoteState }) {
  const k = useKernel();
  const ships = useMemo(() => (k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()]), [k.archived, k.shipments]);
  const now = Date.now();
  const sent = q.versions[q.versions.length - 1];
  const open = q.status === 'draft' || q.status === 'sent';
  // a draft is priced live; a decided quote shows what was sent
  const lines = useMemo(() => (open ? q.lanes.map((l) => priceLane(q, l, k.rateCards, ships, now)) : sent?.lines ?? []), [q, open, sent, k.rateCards, ships]); // eslint-disable-line react-hooks/exhaustive-deps
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const validTo = open ? now + q.validDays * D : sent?.validTo ?? now;
  const unpriced = lines.filter((x) => x.priceInr == null).length;
  const monthly = q.lanes.reduce((a, l) => a + l.volume * (lines.find((x) => x.laneKey === l.key)?.priceInr ?? 0), 0);
  const monthlyCost = q.lanes.reduce((a, l) => a + l.volume * (lines.find((x) => x.laneKey === l.key)?.freightInr ?? 0), 0);
  const offer = offerFor(q);
  const send = () => k.record({ type: 'QUOTE_SENT', quoteId: q.id, version: q.versions.length + 1, lines, margin: q.margin, validTo, ...(offer ? { offer } : {}) }, 'quote', `${q.id}:v${q.versions.length + 1}`);
  const outcome = (o: 'won' | 'lost' | 'withdrawn') =>
    k.record({ type: 'QUOTE_OUTCOME', quoteId: q.id, outcome: o, reason: reason.trim() || (o === 'won' ? 'Accepted' : o === 'lost' ? 'No reason given' : 'Withdrawn'), ...(q.requestId && q.clientId ? { clientId: q.clientId } : {}) }, 'quote', `${q.id}:outcome`);
  const req = useMemo(() => (q.requestId ? projectRequests(k.events, new Map([[q.id, q]]), now).find((r) => r.request.id === q.requestId) : undefined), [k.events, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const rates = q.status === 'won' && !q.requestId ? ratesFromQuote(q, now) : [];
  const made = rates.length > 0 && rates.every((r) => k.clientRates.some((x) => x.id === r.id));
  return (
    <section className="space-y-3 px-5 py-3 text-[12.5px]" aria-label="Quote">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="mono font-semibold">{q.number}</span>
        <span>{q.title}</span>
        <span className={STATUS[q.status][1]}>{STATUS[q.status][0]}</span>
        <span className="text-muted">
          target margin {pct(q.margin)} · cost of a day late {inr(q.lateCostPerDayInr)} · drafted by {k.nameOf(q.draftedBy)}
          {sent ? ` · version ${sent.version} approved by ${k.nameOf(sent.by)} ${day(sent.at)}` : ''}
          {q.outcome ? ` · ${q.outcome.reason}` : ''}
        </span>
      </div>
      <table className="w-full max-w-[1100px]" aria-label="Quote lanes, internal">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal">Lane</th>
            <th className="text-right font-normal">Shipments a month</th>
            <th className="text-right font-normal">Freight cost a shipment (contract)</th>
            <th className="text-right font-normal">Expected lateness (estimate)</th>
            <th className="text-right font-normal">Price a shipment</th>
            <th className="text-right font-normal">Margin a shipment</th>
          </tr>
        </thead>
        <tbody>
          {q.lanes.map((l) => {
            const p = lines.find((x) => x.laneKey === l.key);
            return (
              <tr key={l.key} className="tnum border-b border-line2">
                <td className="py-1.5">
                  <ModeIcon m={l.mode} className="mr-1 inline" /> {laneName(l)}
                </td>
                <td className="text-right">{l.volume}</td>
                <td className="text-right">
                  {inr(p?.freightInr)} <span className="text-[11px] text-muted">{p?.freightFrom === 'rate card' ? PARTY[p.carrier ?? '']?.name ?? 'rate card' : p?.freightFrom === 'entered' ? 'entered' : 'no rate card: enter a cost'}</span>
                </td>
                <td className="text-right">
                  {p?.lateInr == null ? <span className="text-muted">no history on the lane</span> : <>{inr(p.lateInr)} <span className="text-[11px] text-muted">({inr(p.lateLo)}–{inr(p.lateHi)})</span></>}
                </td>
                <td className="text-right font-medium">
                  {inr(p?.priceInr)}
                  {p?.surchargeInr != null && <span className="ml-1 text-[11px] font-normal text-muted">+ {inr(p.surchargeInr)} surcharge</span>}
                </td>
                <td className="text-right">{p?.priceInr != null && p.freightInr != null ? inr(p.priceInr - p.freightInr) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="text-muted">
        A month at these volumes: {inr(monthly)} of revenue against {inr(monthlyCost)} of contract freight{unpriced ? `, with ${unpriced} lane${unpriced > 1 ? 's' : ''} not yet priced` : ''}. Internal: cost and margin are not on the client’s copy.
      </div>
      <div>
        <div className="mb-1 text-[11.5px] text-muted">The client’s copy</div>
        <pre className="max-w-[900px] whitespace-pre-wrap rounded-[5px] border border-line bg-raise p-3 font-sans text-[12.5px]" data-testid="client-copy">
          {clientCopy(q, lines, validTo)}
        </pre>
      </div>
      {req && <RequestFacts r={req} />}
      {open && (
        <div className="flex flex-wrap items-center gap-2">
          <Btn kind="solid" disabled={!k.canWrite || unpriced === lines.length} onClick={send} title={offer ? 'Records that a person checked this version; the client then sees the price in their portal' : 'Records that a person checked this version before it goes to the client'}>
            {offer ? (q.versions.length ? 'Approve a new version for the client' : 'Approve and show the client') : q.status === 'sent' ? 'Approve a new version' : 'Approve and mark as sent'}
          </Btn>
          <input className={cx(input, 'min-w-[220px]')} aria-label="Reason" placeholder="Reason (for won, lost or withdrawn)" value={reason} onChange={(e) => setReason(e.target.value)} />
          {!q.requestId && (
            <>
              <Btn kind="line" disabled={!k.canWrite || q.status !== 'sent'} onClick={() => outcome('won')}>
                Won
              </Btn>
              <Btn kind="line" disabled={!k.canWrite || q.status !== 'sent'} onClick={() => outcome('lost')}>
                Lost
              </Btn>
            </>
          )}
          <Btn kind="ghost" disabled={!k.canWrite} onClick={() => outcome('withdrawn')}>
            Withdraw
          </Btn>
        </div>
      )}
      {req && sent && <ClientAnswer q={q} r={req.request} now={now} />}
      {q.status === 'won' && !q.requestId && (
        <div className="flex flex-wrap items-center gap-2">
          {!q.clientId ? (
            <span className="text-muted">Add the prospect as a client in Network → Master data, then set their rates in Audit → Client billing.</span>
          ) : made ? (
            <span className="text-ok">The quoted prices are now {CLIENT[q.clientId]?.short ?? 'the client'}’s rates on these lanes.</span>
          ) : (
            <Btn
              kind="solid"
              disabled={!k.can('CLIENT_RATE_SET') || !rates.length}
              title={k.can('CLIENT_RATE_SET') ? undefined : 'Setting client rates needs admin access'}
              onClick={async () => {
                for (const r of rates) await k.saveClientRate(r);
                setMsg(`${rates.length} lane rate${rates.length > 1 ? 's' : ''} set.`);
              }}
            >
              Make these the client’s rates
            </Btn>
          )}
          {msg && <span className="text-muted">{msg}</span>}
        </div>
      )}
    </section>
  );
}

const VIA_LABEL: Record<Via, string> = { portal: 'in the portal', email: 'by email', phone: 'by phone' };

/** Requests from clients (#188): new ones to price, and what came of the rest. */
function Requests({ requests, onPick, onPrice }: { requests: RequestState[]; onPick: (quoteId: string) => void; onPrice: (r: QuoteRequest) => void }) {
  const k = useKernel();
  const [recording, setRecording] = useState(false);
  const [clientId, setClientId] = useState(CLIENTS[0]?.id ?? '');
  const [via, setVia] = useState<Via>('email');
  const fresh = requests.filter((r) => r.status === 'new').length;
  return (
    <section className="border-b border-line px-5 py-3 text-[12.5px]" aria-label="Requests from clients">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h2 className="text-section font-semibold">Requests from clients</h2>
        <span className="text-muted">{requests.length ? `${fresh} new, ${requests.length} in all.` : 'Clients ask for a price in their portal; requests by email or phone can be recorded here.'}</span>
        {!recording && (
          <Btn kind="line" className="ml-auto" disabled={!k.canWrite} onClick={() => setRecording(true)}>
            Record a request
          </Btn>
        )}
      </div>
      {recording && (
        <div className="my-2 rounded-[6px] border border-line bg-raise p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5">
              Client
              <select className={input} aria-label="Client asking" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                {CLIENTS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5">
              Came
              <select className={input} aria-label="How the request came" value={via} onChange={(e) => setVia(e.target.value as Via)}>
                <option value="email">by email</option>
                <option value="phone">by phone</option>
              </select>
            </label>
          </div>
          <QuoteRequestForm
            key={clientId}
            clientId={clientId}
            submitLabel="Record the request"
            disabled={!k.canWrite || !clientId}
            onCancel={() => setRecording(false)}
            onSubmit={async (r) => {
              await k.record({ type: 'QUOTE_REQUESTED', request: r, via }, 'quote', `${r.id}:request`);
              setRecording(false);
            }}
          />
        </div>
      )}
      {requests.length > 0 && (
        <table className="w-full text-[12.5px]" aria-label="Quote requests">
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1 font-normal">Asked</th>
              <th className="font-normal">Client</th>
              <th className="font-normal">Shipment</th>
              <th className="font-normal">Goods</th>
              <th className="font-normal">Ready, needed by</th>
              <th className="font-normal">Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.request.id} className="border-b border-line2">
                <td className="py-1.5 text-muted">
                  {day(r.askedAt)}, {askedByLabel(r, k.nameOf)}
                </td>
                <td>{CLIENT[r.request.clientId]?.name ?? r.request.clientId}</td>
                <td>
                  <ModeIcon m={r.request.mode} className="mr-1 inline" /> {laneName(r.request)}
                </td>
                <td>
                  {r.request.description}, {r.request.weightKg.toLocaleString('en-IN')} kg
                </td>
                <td className="text-muted">
                  {day(r.request.readyAt)}, {day(r.request.requiredAt)}
                </td>
                <td className={r.status === 'new' ? 'font-medium text-amber' : r.status === 'accepted' ? 'text-ok' : 'text-muted'}>{REQUEST_STATUS[r.status]}</td>
                <td className="text-right">
                  {r.quote ? (
                    <Btn kind="ghost" onClick={() => onPick(r.quote!.id)}>
                      Open {r.quote.number}
                    </Btn>
                  ) : (
                    <Btn kind="line" disabled={!k.canWrite} onClick={() => onPrice(r.request)}>
                      Price it
                    </Btn>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function RequestFacts({ r }: { r: RequestState }) {
  const k = useKernel();
  const q = r.request;
  return (
    <div className="max-w-[1100px] rounded-[5px] border border-line bg-raise p-2 text-[12.5px]" aria-label="The client's request" data-testid="client-request">
      <span className="text-muted">Asked {day(r.askedAt)} by {askedByLabel(r, k.nameOf)}: </span>
      {q.description}, {q.pieces} pieces, {q.weightKg.toLocaleString('en-IN')} kg, {q.volumeCbm} cubic metres, {q.incoterm}; ready {day(q.readyAt)}, needed by {day(q.requiredAt)}
      {q.po ? `; their reference ${q.po}` : ''}.{q.note ? <span className="text-muted"> Note: {q.note}</span> : null}
    </div>
  );
}

/** The client's answer: given in the portal, or recorded here from an email or call; an acceptance becomes an order. */
function ClientAnswer({ q, r, now }: { q: QuoteState; r: QuoteRequest; now: number }) {
  const k = useKernel();
  const v = q.versions[q.versions.length - 1];
  const [via, setVia] = useState<Via>('email');
  const [why, setWhy] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const order = k.orders.get(orderIdFor(r.id));
  const makeOrder = () => k.createOrders([orderFromRequest(r)], 'manual');
  const record = async (answer: 'accepted' | 'declined') => {
    setErr(null);
    try {
      await k.record({ type: 'QUOTE_ANSWERED', quoteId: q.id, requestId: r.id, clientId: q.clientId, version: v.version, answer, via, ...(why.trim() ? { reason: why.trim().slice(0, 300) } : {}) }, 'quote', `${q.id}:answer`);
      if (answer === 'accepted') await makeOrder();
    } catch (e) {
      setErr((e as Error)?.message ?? String(e));
    }
  };
  if (q.answer) {
    const a = q.answer;
    return (
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className={a.answer === 'accepted' ? 'text-ok' : 'text-muted'}>
          {a.answer === 'accepted' ? 'Accepted' : 'Declined'} by the client {VIA_LABEL[a.via]} {day(a.at)}, version {a.version}
          {a.reason ? `: ${a.reason}` : ''}.
        </span>
        {a.answer === 'accepted' &&
          (order ? (
            <span>
              Order <span className="mono">{order.ref}</span> created; plan it in Orders.
            </span>
          ) : (
            <Btn kind="solid" disabled={!k.canWrite} onClick={() => void makeOrder()}>
              Create the order
            </Btn>
          ))}
      </div>
    );
  }
  if (q.status !== 'sent' && q.status !== 'draft') return null;
  const expired = now > v.validTo;
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      <span className="text-muted">{expired ? `Version ${v.version} expired ${day(v.validTo)} without an answer.` : `Waiting for the client’s answer to version ${v.version}, valid until ${day(v.validTo)}. They can answer in their portal, or record it here:`}</span>
      {!expired && (
        <>
          <select className={input} aria-label="How the answer came" value={via} onChange={(e) => setVia(e.target.value as Via)}>
            <option value="email">by email</option>
            <option value="phone">by phone</option>
          </select>
          <input className={cx(input, 'min-w-[180px]')} aria-label="Client's reason" placeholder="Their reason, if declined" value={why} onChange={(e) => setWhy(e.target.value)} />
          <Btn kind="line" disabled={!k.canWrite} onClick={() => void record('accepted')}>
            Client accepted
          </Btn>
          <Btn kind="line" disabled={!k.canWrite} onClick={() => void record('declined')}>
            Client declined
          </Btn>
        </>
      )}
      {err && <span className="text-red">{err}</span>}
    </div>
  );
}
