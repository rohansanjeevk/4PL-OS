import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOCATIONS, MODE_LABEL, PARTY } from '@/kernel/ref';
import type { Mode } from '@/kernel/types';
import { FALLBACK } from '@/kernel/lateness';
import { clientCopy, laneName, newLane, priceLane, projectQuotes, ratesFromQuote, winRate, type Quote, type QuoteLane, type QuoteState } from '@/kernel/quote';
import { Btn, cx, Empty, ModeIcon } from './bits';
import { day } from './format';

const D = 864e5;
const inr = (v: number | null | undefined) => (v == null ? '—' : `₹${Math.round(v).toLocaleString('en-IN')}`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const STATUS: Record<QuoteState['status'], [string, string]> = { draft: ['Draft', 'text-muted'], sent: ['Sent', 'text-amber'], won: ['Won', 'text-ok'], lost: ['Lost', 'text-red'], withdrawn: ['Withdrawn', 'text-muted'] };

/** Quotes and the sales pipeline (#121): price new lanes, approve and send, track to won or lost. */
export function QuotesView() {
  const k = useKernel();
  const quotes = useMemo(() => projectQuotes(k.events), [k.events]);
  const list = [...quotes.values()].sort((a, b) => b.draftedAt - a.draftedAt);
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const cur = (sel && quotes.get(sel)) || (!creating ? list[0] : undefined);
  const wr = winRate(list);
  return (
    <div className="scroll-y h-full">
      <div className="border-b border-line bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-[14px] font-semibold">Quotes</h2>
          <span className="text-[12.5px] text-muted" data-testid="win-rate">
            {wr.rate == null ? 'No quote has been won or lost yet.' : `Won ${wr.won} of ${wr.decided} decided: ${pct(wr.rate)} (${pct(wr.lo!)}–${pct(wr.hi!)}).`} {list.filter((q) => q.status === 'sent').length} out with clients.
          </span>
          <Btn kind="solid" className="ml-auto" disabled={!k.canWrite} onClick={() => (setCreating(true), setSel(null))}>
            New quote
          </Btn>
        </div>
        <p className="mt-1 max-w-[920px] text-[12.5px] text-muted">
          A lane’s price is its contract freight cost (the lowest rate card on the lane, or a cost you enter) divided by one minus the target margin. The lane’s expected lateness cost is an estimate from its carriers’ history and is kept on its own line, as an optional surcharge. The client’s copy shows prices only, never cost or margin. Nothing is sent from here: approving records that a person checked it.
        </p>
      </div>
      {list.length > 0 && (
        <table className="w-full text-[12.5px]" aria-label="Quotes">
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="px-4 py-1 font-normal">Quote</th>
              <th className="font-normal">Client</th>
              <th className="font-normal">What</th>
              <th className="text-right font-normal">Lanes</th>
              <th className="font-normal pl-4">Status</th>
              <th className="font-normal">Drafted</th>
            </tr>
          </thead>
          <tbody>
            {list.map((q) => (
              <tr key={q.id} onClick={() => (setSel(q.id), setCreating(false))} className={cx('cursor-pointer border-b border-line2', cur?.id === q.id ? 'bg-sel' : 'hover:bg-hover')}>
                <td className="mono px-4 py-1.5">{q.number}</td>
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
      {creating ? <NewQuote count={list.length} onDone={(id) => (setCreating(false), setSel(id))} /> : cur ? <QuoteDetail q={cur} /> : <Empty title="No quotes yet">Start one with “New quote”: pick the client, the lanes and the volume.</Empty>}
    </div>
  );
}

function NewQuote({ count, onDone }: { count: number; onDone: (id: string) => void }) {
  const k = useKernel();
  const [clientId, setClientId] = useState(CLIENTS[0]?.id ?? '');
  const [prospect, setProspect] = useState('');
  const [title, setTitle] = useState('New lanes');
  const [margin, setMargin] = useState(12);
  const [lateDay, setLateDay] = useState(FALLBACK.standard);
  const [surcharge, setSurcharge] = useState(false);
  const [lanes, setLanes] = useState<QuoteLane[]>([]);
  const [l, setL] = useState({ mode: 'ocean' as Mode, from: LOCATIONS[0]?.id ?? '', to: LOCATIONS[1]?.id ?? '', volume: '10', cost: '' });
  const add = () => {
    if (!l.from || !l.to || l.from === l.to || !(Number(l.volume) > 0)) return;
    const lane = { ...newLane(l.mode, l.from, l.to, Number(l.volume)), ...(Number(l.cost) > 0 ? { enteredCostInr: Number(l.cost) } : {}) };
    setLanes((xs) => [...xs.filter((x) => x.key !== lane.key), lane]);
  };
  const save = async () => {
    const t = Date.now();
    const d = new Date(t);
    const id = `q_${t.toString(36)}`;
    const quote: Quote = { id, number: `Q-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(count + 1).padStart(3, '0')}`, clientId, ...(clientId ? {} : { prospect: prospect.trim() || 'Prospect' }), title: title.trim() || 'Quote', lanes, margin: Math.min(0.9, Math.max(0, margin / 100)), lateCostPerDayInr: Math.max(0, lateDay), surcharge, validDays: 30 };
    await k.record({ type: 'QUOTE_DRAFTED', quote }, 'quote', `${id}:draft:${t}`);
    onDone(id);
  };
  return (
    <section className="space-y-3 px-4 py-3 text-[12.5px]" aria-label="New quote">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5">
          Client
          <select className={input} aria-label="Client for the quote" value={clientId} onChange={(e) => setClientId(e.target.value)}>
            {CLIENTS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="">A prospect</option>
          </select>
        </label>
        {!clientId && <input className={cx(input, 'w-[180px]')} placeholder="Prospect’s name" value={prospect} onChange={(e) => setProspect(e.target.value)} />}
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
  const send = () => k.record({ type: 'QUOTE_SENT', quoteId: q.id, version: q.versions.length + 1, lines, margin: q.margin, validTo }, 'quote', `${q.id}:v${q.versions.length + 1}`);
  const outcome = (o: 'won' | 'lost' | 'withdrawn') => k.record({ type: 'QUOTE_OUTCOME', quoteId: q.id, outcome: o, reason: reason.trim() || (o === 'won' ? 'Accepted' : o === 'lost' ? 'No reason given' : 'Withdrawn') }, 'quote', `${q.id}:outcome`);
  const rates = q.status === 'won' ? ratesFromQuote(q, now) : [];
  const made = rates.length > 0 && rates.every((r) => k.clientRates.some((x) => x.id === r.id));
  return (
    <section className="space-y-3 px-4 py-3 text-[12.5px]" aria-label="Quote">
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
      {open && (
        <div className="flex flex-wrap items-center gap-2">
          <Btn kind="solid" disabled={!k.canWrite || unpriced === lines.length} onClick={send} title="Records that a person checked this version before it goes to the client">
            {q.status === 'sent' ? 'Approve a new version' : 'Approve and mark as sent'}
          </Btn>
          <input className={cx(input, 'min-w-[220px]')} aria-label="Reason" placeholder="Reason (for won, lost or withdrawn)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Btn kind="line" disabled={!k.canWrite || q.status !== 'sent'} onClick={() => outcome('won')}>
            Won
          </Btn>
          <Btn kind="line" disabled={!k.canWrite || q.status !== 'sent'} onClick={() => outcome('lost')}>
            Lost
          </Btn>
          <Btn kind="ghost" disabled={!k.canWrite} onClick={() => outcome('withdrawn')}>
            Withdraw
          </Btn>
        </div>
      )}
      {q.status === 'won' && (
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
