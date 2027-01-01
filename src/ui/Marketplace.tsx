import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import {
  MARKET_MODES,
  compare,
  filterMarketRequests,
  listingErrors,
  practiceQuotes,
  projectMarket,
  quoteErrors,
  requestErrors,
  requestId,
  type Listing,
  type MarketLane,
  type MarketMode,
  type MarketQuote,
  type MarketRequest,
  type MarketRequestQueue,
  type QuoteLine,
} from '@/kernel/marketplace';
import { practiceAwardValue, projectPracticeMarket } from '@/kernel/marketpractice';
import { excludedPracticeAwards } from '@/kernel/marketstatementview';
import { Btn, cx, Intro, PageHead } from './bits';
import { PracticeMarketTrust } from './PracticeMarketTrust';

const D = 864e5;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
/** "1 trip a week", "3 containers". */
const volume = (l: MarketLane) => `${l.volume} ${l.volume === 1 && l.unit !== 'kg' ? l.unit.slice(0, -1) : l.unit}${l.per === 'once' ? '' : ` a ${l.per}`}`;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Practice statement months are in UTC, so recorded times use the same zone. */
const practiceRecordedAt = (t: number) => new Date(t).toISOString().replace('T', ' ').replace('Z', ' UTC');
type Rec = { type: string } & Record<string, unknown>;
const UNIT_FOR: Record<MarketMode, QuoteLine['unit']> = { road: 'trip', rail: 'container', ocean: 'container', air: 'kg' };

/** Orders → Marketplace (#503): post a lane request and compare quotes; list the team and quote on requests that fit. */
export function Marketplace() {
  const k = useKernel();
  const api = k.workspace === 'live' ? k.marketplace : undefined;
  const st = useMemo(() => projectMarket(k.events), [k.events]);
  const practice = useMemo(() => projectPracticeMarket(k.events), [k.events]);
  const mine = [...st.requests.values()].sort((a, b) => b.at - a.at);
  const [queue, setQueue] = useState<MarketRequestQueue>('all');
  const rows = mine.map((r) => ({
    r,
    closed: r.closed,
    awarded: [...practice.awards.values()].some((a) => a.requestId === r.id),
    liveQuotes: compare(r, st.received.get(r.id) ?? [], k.now).providers.length,
  }));
  const shown = filterMarketRequests(rows, queue);
  return (
    <div className="scroll-y h-full text-body" aria-label="Marketplace">
      <PageHead
        title="Marketplace"
        sub={
          <>
            <Intro
              className=""
              more="Listed providers whose modes fit your request quote from their own workspace. Nothing your team holds privately (rates, clients, volumes, notes) is shared: only what you type here. A company that is already a client of a provider on the platform is pointed to its own provider."
            >
              Post a lane request and compare providers’ quotes side by side. A quote is seen only by you and the provider that sent it.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice: in the sandbox, requests stay in your workspace and get quotes from simulated providers.</div>}
            {k.workspace === 'live' && !api && <div className="text-small">The marketplace needs the team database (standalone, signed in).</div>}
          </>
        }
      />
      <div className="px-5 pb-6">
      <PostRequest />
      <section className="mt-4" aria-label="Your lane requests">
        <h2 className="text-section font-semibold">Your lane requests</h2>
        {mine.length === 0 ? (
          <p className="text-muted" data-testid="market-none">
            No request posted yet.
          </p>
        ) : (
          <>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['attention', 'Needs attention', 'Queue: requests still waiting for a live quote'],
                  ['open', 'Open', 'Queue: requests still open'],
                  ['quoted', 'With live quotes', 'Queue: requests with a live quote'],
                  ['finished', 'Finished', 'Queue: requests closed or awarded'],
                  ['all', 'All requests', 'Queue: every lane request'],
                ] as [MarketRequestQueue, string, string][]
              ).map(([q, label, aria]) => (
                <button key={q} aria-label={aria} aria-pressed={queue === q} onClick={() => setQueue(q)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === q ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="text-[12px] text-muted">
                {shown.length} of {mine.length} shown
              </span>
            </div>
            {!shown.length && <p className="mt-2 text-muted">No lane requests in this queue.</p>}
            {shown.map(({ r, awarded }) => (
              <RequestCard key={r.id} r={r} quotes={st.received.get(r.id) ?? []} awarded={awarded} />
            ))}
          </>
        )}
      </section>
      {k.canSimulate && k.teamKind === '4pl' && <PracticeStatements />}
      {k.canSimulate && <PracticeMarketTrust />}
      {api && <ForUs />}
      </div>
    </div>
  );
}

const blankLane = (): MarketLane => ({ from: '', to: '', mode: 'road', volume: 1, unit: 'trips', per: 'week' });
function PostRequest() {
  const k = useKernel();
  const api = k.workspace === 'live' ? k.marketplace : undefined;
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [lanes, setLanes] = useState<MarketLane[]>([blankLane()]);
  const [starts, setStarts] = useState(isoDay(Date.now() + 7 * D));
  const [ends, setEnds] = useState(isoDay(Date.now() + 97 * D));
  const [kind, setKind] = useState<'contract' | 'spot'>('contract');
  const [needs, setNeeds] = useState('');
  const [tax, setTax] = useState('');
  const [company, setCompany] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const canPost = k.canWrite && (k.canSimulate || !!api);
  const set = (i: number, p: Partial<MarketLane>) => setLanes(lanes.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const post = async () => {
    const now = Date.now();
    const r: MarketRequest = { id: requestId(title, now), title: title.trim(), lanes: lanes.map((l) => ({ ...l, from: l.from.trim(), to: l.to.trim() })), starts, ends, kind, needs: needs.trim(), closesAt: now + 14 * D };
    const e = requestErrors(r);
    if (api && !tax.trim() && !company.trim()) e.push('Give your company’s GSTIN or PAN, or its name, so the marketplace can check it is not already a provider’s client.');
    if (e.length) return setMsg({ ok: false, t: e.join(' ') });
    try {
      if (api) await api.post(r, tax.trim(), company.trim());
      else await k.record({ type: 'MARKET_REQUEST_POSTED', request: r, sample: true } as Rec, 'market', `request:${r.id}`);
      setOpen(false);
      setTitle('');
      setLanes([blankLane()]);
      setMsg({ ok: true, t: api ? 'Request posted to listed providers whose modes fit.' : 'Practice request posted. Add practice quotes from it below.' });
    } catch (x) {
      setMsg({ ok: false, t: (x as Error).message });
    }
  };
  return (
    <section className="mt-4">
      {msg && (
        <p className={cx('mb-1', msg.ok ? 'text-ok' : 'text-red')} role="status">
          {msg.t}
        </p>
      )}
      <Btn kind="line" disabled={!canPost} onClick={() => setOpen(!open)}>
        Post a lane request
      </Btn>
      {open && (
        <div className="mt-2 max-w-[980px] space-y-2 rounded-[4px] border border-line p-3" aria-label="New lane request">
          <input className={cx(input, 'w-full')} aria-label="Request title" placeholder="For example: North India road contract, Q1" value={title} onChange={(e) => setTitle(e.target.value)} />
          {lanes.map((l, i) => (
            <div key={i} className="flex flex-wrap items-center gap-1.5">
              <span className="w-12 text-muted">Lane {i + 1}</span>
              <input className={cx(input, 'w-36')} aria-label={`Lane ${i + 1} from`} placeholder="From" value={l.from} onChange={(e) => set(i, { from: e.target.value })} />
              <input className={cx(input, 'w-36')} aria-label={`Lane ${i + 1} to`} placeholder="To" value={l.to} onChange={(e) => set(i, { to: e.target.value })} />
              <select className={input} aria-label={`Lane ${i + 1} mode`} value={l.mode} onChange={(e) => set(i, { mode: e.target.value as MarketMode })}>
                {MARKET_MODES.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <input className={cx(input, 'w-20')} aria-label={`Lane ${i + 1} volume`} inputMode="numeric" value={l.volume} onChange={(e) => set(i, { volume: Number(e.target.value) })} />
              <select className={input} aria-label={`Lane ${i + 1} unit`} value={l.unit} onChange={(e) => set(i, { unit: e.target.value as MarketLane['unit'] })}>
                {(['trips', 'tonnes', 'containers', 'kg'] as const).map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
              <select className={input} aria-label={`Lane ${i + 1} per`} value={l.per} onChange={(e) => set(i, { per: e.target.value as MarketLane['per'] })}>
                {(['week', 'month', 'once'] as const).map((u) => (
                  <option key={u} value={u}>
                    {u === 'once' ? 'once' : `a ${u}`}
                  </option>
                ))}
              </select>
              {lanes.length > 1 && <Btn onClick={() => setLanes(lanes.filter((_, j) => j !== i))}>Remove</Btn>}
            </div>
          ))}
          <Btn kind="line" onClick={() => setLanes([...lanes, blankLane()])} disabled={lanes.length >= 20}>
            Add a lane
          </Btn>
          <div className="flex flex-wrap items-center gap-2">
            <label>
              From <input type="date" className={input} aria-label="Starts" value={starts} onChange={(e) => setStarts(e.target.value)} />
            </label>
            <label>
              to <input type="date" className={input} aria-label="Ends" value={ends} onChange={(e) => setEnds(e.target.value)} />
            </label>
            <select className={input} aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as 'contract' | 'spot')}>
              <option value="contract">A contract</option>
              <option value="spot">A spot load</option>
            </select>
          </div>
          <textarea className="h-14 w-full rounded-[4px] border border-line bg-raise p-2" aria-label="Service needs" placeholder="Service needs: temperature, insurance, delivery windows…" value={needs} onChange={(e) => setNeeds(e.target.value)} />
          {api && (
            <div className="flex flex-wrap items-center gap-2">
              <input className={cx(input, 'w-48')} aria-label="Your GSTIN or PAN" placeholder="Your GSTIN or PAN" value={tax} onChange={(e) => setTax(e.target.value)} />
              <input className={cx(input, 'w-64')} aria-label="Your company name" placeholder="Your company name" value={company} onChange={(e) => setCompany(e.target.value)} />
              <span className="text-small text-muted">Checked on the server and not shown to providers.</span>
            </div>
          )}
          <Btn kind="solid" onClick={post}>
            Post the request
          </Btn>
        </div>
      )}
    </section>
  );
}

function RequestCard({ r, quotes, awarded }: { r: MarketRequest & { closed: boolean; sample: boolean }; quotes: MarketQuote[]; awarded: boolean }) {
  const k = useKernel();
  const api = k.workspace === 'live' ? k.marketplace : undefined;
  const cmp = compare(r, quotes, k.now);
  const [awardQuote, setAwardQuote] = useState(''), [feePct, setFeePct] = useState('0'), [gstPct, setGstPct] = useState('0'), [awardMsg, setAwardMsg] = useState('');
  const award = async () => {
    if (!k.canSimulate || !r.sample || awarded || r.closed || ((Number(feePct) !== 0 || Number(gstPct) !== 0) && k.role !== 'admin')) return;
    const q = quotes.find(q => q.id === awardQuote && q.sample && q.validTo >= Date.now());
    if (q && quotes.some(other => other.provider === q.provider && other.version > q.version)) { setAwardMsg('Choose the latest practice quote for this provider.'); return; }
    if (q && !practiceAwardValue(r, q)) { setAwardMsg('The practice quote must price each lane in the requested unit; spot quantities must be one-time.'); return; }
    const f = Number(feePct), g = Number(gstPct);
    if (!q || !feePct.trim() || !gstPct.trim() || !Number.isFinite(f) || f < 0 || f > 100 || !Number.isFinite(g) || g < 0 || g > 100) { setAwardMsg('Choose a practice quote and valid percentages.'); return; }
    try { await k.record({ type: 'PRACTICE_MARKET_AWARDED', requestId: r.id, quoteId: q.id, feePct: f, gstPct: g }, 'market', `practice-award:${r.id}`); setAwardMsg('Practice award recorded.'); } catch (e) { setAwardMsg((e as Error).message); }
  };
  return (
    <div className="mt-2 rounded-[4px] border border-line" data-testid="market-request">
      <div className="flex flex-wrap items-baseline gap-x-3 border-b border-line bg-raise px-3 py-1.5">
        <b>{r.title}</b>
        <span className="text-muted">
          {r.kind === 'contract' ? 'Contract' : 'Spot load'}, {r.starts} to {r.ends} · {r.lanes.length} lane{r.lanes.length === 1 ? '' : 's'} · {awarded ? 'awarded (practice)' : r.closed ? 'closed' : 'open'}
        </span>
        {r.sample && <span className="text-small text-amber">practice</span>}
        <span className="ml-auto flex gap-2">
          {k.canSimulate && r.sample && !quotes.length && (
            <Btn
              kind="line"
              disabled={!k.canWrite}
              onClick={async () => {
                for (const e of practiceQuotes(r, Date.now())) await k.record(e as unknown as Rec, 'market', `quote:${e.quote.id}`);
              }}
            >
              Add practice quotes
            </Btn>
          )}
          {!r.closed && !awarded && k.canWrite && (r.sample ? k.canSimulate : !!api) && (
            <Btn
              kind="line"
              onClick={async () => {
                if (api) await api.close(r.id);
                else await k.record({ type: 'MARKET_REQUEST_CLOSED', requestId: r.id } as Rec, 'market', `close:${r.id}`);
              }}
            >
              Close the request
            </Btn>
          )}
        </span>
      </div>
      {cmp.providers.length === 0 ? (
        <p className="px-3 py-2 text-muted">{cmp.expired.length ? `The quotes from ${cmp.expired.join(', ')} have expired.` : 'No quote yet.'}</p>
      ) : (
        <div className="overflow-x-auto">
        <table className="tnum w-full" aria-label={`Quotes for ${r.title}`}>
          <thead className="text-left text-muted">
            <tr>
              <th className="px-3 py-1 font-normal">Lane</th>
              {cmp.providers.map((p) => (
                <th key={p} className="px-2 py-1 font-normal">
                  {p}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cmp.rows.map((row) => {
              const l = r.lanes[row.lane];
              return (
                <tr key={row.lane} className="border-t border-line align-top">
                  <td className="px-3 py-1">
                    {l.from} → {l.to} <span className="text-muted">by {l.mode}, {volume(l)}</span>
                  </td>
                  {cmp.providers.map((p) => {
                    const c = row.cells.find((x) => x.provider === p);
                    return (
                      <td key={p} className="px-2 py-1">
                        {c ? (
                          <>
                            <span className={cx(c.lowest && 'font-semibold text-ok')}>
                              {inr(c.rateInr)} a {c.unit}
                            </span>
                            <span className={cx('text-muted', c.fastest && 'text-ok')}> · {c.transitDays} d</span>
                          </>
                        ) : (
                          <span className="text-muted">not quoted</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
      {k.canSimulate && r.sample && !r.closed && !awarded && quotes.some((q) => q.sample) && (
        <div className="border-t border-line px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex max-w-full flex-wrap items-center gap-x-2">
              Practice quote
              <select className={cx(input, 'max-w-full')} aria-label="Practice award quote" value={awardQuote} onChange={(e) => setAwardQuote(e.target.value)}>
                <option value="">Choose</option>
                {quotes
                  .filter((q) => q.sample)
                  .map((q) => (
                    <option value={q.id} key={q.id}>
                      {q.provider}
                    </option>
                  ))}
              </select>
            </label>
            {k.teamKind === '4pl' && k.role === 'admin' && (
              <>
                <label className="flex items-center gap-2">
                  Practice referral fee %
                  <input className={cx(input, 'w-16')} aria-label="Practice fee percent" type="number" min="0" max="100" value={feePct} onChange={(e) => setFeePct(e.target.value)} />
                </label>
                <label className="flex items-center gap-2">
                  Practice GST %
                  <input className={cx(input, 'w-16')} aria-label="Practice GST percent" type="number" min="0" max="100" value={gstPct} onChange={(e) => setGstPct(e.target.value)} />
                </label>
              </>
            )}
            <Btn kind="line" disabled={!k.canWrite} onClick={award}>
              Award practice quote
            </Btn>
          </div>
          {awardMsg && (
            <p className="mt-1" role="status">
              {awardMsg}
            </p>
          )}
          <p className="mt-1 text-small text-muted">Simulated only. Practice fee and GST assumptions start at zero; only a practice admin can change them; no money is collected or held.</p>
        </div>
      )}
      {awarded && k.canSimulate && <p className="border-t border-line px-3 py-2 text-amber">Practice award recorded (simulated).</p>}
      {cmp.providers.length > 1 && <p className="border-t border-line px-3 py-2 text-small text-muted">Green marks the lowest rate and the fastest transit on each lane. Rates are what each provider quoted, not checked against a contract.</p>}
    </div>
  );
}

/** Live only: this team's listing, and the requests it may quote on. */
function ForUs() {
  const k = useKernel();
  const api = k.marketplace!;
  const [listings, setListings] = useState<(Listing & { mine: boolean })[]>([]);
  const [reqs, setReqs] = useState<(MarketRequest & { at: number })[]>([]);
  const [ours, setOurs] = useState<MarketQuote[]>([]);
  const [tick, setTick] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([api.listings(), api.forUs(), api.ourQuotes()]).then(
      ([l, r, q]) => alive && (setListings(l), setReqs(r), setOurs(q)),
      (x) => alive && setMsg({ ok: false, t: (x as Error).message }),
    );
    return () => {
      alive = false;
    };
  }, [api, tick]);
  const own = listings.find((l) => l.mine);
  return (
    <section className="mt-6" aria-label="Requests for your team">
      <h2 className="text-section font-semibold">Quoting on requests</h2>
      {msg && <p className={msg.ok ? 'text-ok' : 'text-red'}>{msg.t}</p>}
      <ListingForm own={own} onSaved={() => setTick(tick + 1)} />
      {!own?.active ? (
        <p className="mt-1 text-muted">With an active listing, requests whose modes you serve appear here.</p>
      ) : reqs.length === 0 ? (
        <p className="mt-1 text-muted">No open request fits your listing.</p>
      ) : (
        reqs.map((r) => <QuoteForm key={r.id} r={r} last={ours.filter((q) => q.requestId === r.id).sort((a, b) => b.version - a.version)[0]} onSent={() => setTick(tick + 1)} />)
      )}
    </section>
  );
}

function ListingForm({ own, onSaved }: { own?: Listing; onSaved: () => void }) {
  const k = useKernel();
  const [l, setL] = useState<Listing>(own ?? { name: '', modes: ['road'], regions: [], lanes: [], published: '', active: true });
  const [err, setErr] = useState('');
  useEffect(() => {
    if (own) setL(own);
  }, [own]);
  if (k.role !== 'admin') return own ? <p className="mt-1 text-muted">Listed as {own.name} ({own.modes.join(', ')}).</p> : <p className="mt-1 text-muted">An admin can list the team.</p>;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2" aria-label="Your listing">
      <input className={cx(input, 'w-48')} aria-label="Listing name" placeholder="Name shown to shippers" value={l.name} onChange={(e) => setL({ ...l, name: e.target.value })} />
      {MARKET_MODES.map((m) => (
        <label key={m} className="flex items-center gap-1">
          <input type="checkbox" checked={l.modes.includes(m)} onChange={(e) => setL({ ...l, modes: e.target.checked ? [...l.modes, m] : l.modes.filter((x) => x !== m) })} />
          {m}
        </label>
      ))}
      <input className={cx(input, 'w-56')} aria-label="Regions" placeholder="Regions, comma separated" value={l.regions.join(', ')} onChange={(e) => setL({ ...l, regions: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
      <input className={cx(input, 'w-72')} aria-label="Published figures" placeholder="Figures you choose to publish, if any" value={l.published} onChange={(e) => setL({ ...l, published: e.target.value })} />
      <label className="flex items-center gap-1">
        <input type="checkbox" checked={l.active} onChange={(e) => setL({ ...l, active: e.target.checked })} />
        Listed
      </label>
      <Btn
        kind="line"
        onClick={async () => {
          const e = listingErrors(l);
          if (e.length) return setErr(e.join(' '));
          try {
            await k.marketplace!.setListing(l);
            setErr('');
            onSaved();
          } catch (x) {
            setErr((x as Error).message);
          }
        }}
      >
        Save the listing
      </Btn>
      {err && <span className="text-red">{err}</span>}
    </div>
  );
}

function QuoteForm({ r, last, onSent }: { r: MarketRequest & { at: number }; last?: MarketQuote; onSent: () => void }) {
  const k = useKernel();
  const [rates, setRates] = useState<Record<number, { rate: string; days: string }>>({});
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const send = async () => {
    const lines: QuoteLine[] = Object.entries(rates)
      .filter(([, v]) => v.rate.trim())
      .map(([i, v]) => ({ lane: Number(i), rateInr: Number(v.rate.replace(/[,\s₹]/g, '')), unit: UNIT_FOR[r.lanes[Number(i)].mode], transitDays: Number(v.days) }));
    const e = quoteErrors(lines, r);
    if (e.length) return setErr(e.join(' '));
    try {
      await k.marketplace!.quote(r.id, lines, note, 14);
      setErr('');
      onSent();
    } catch (x) {
      setErr((x as Error).message);
    }
  };
  return (
    <div className="mt-2 rounded-[4px] border border-line px-3 py-2" data-testid="market-for-us">
      <div className="flex flex-wrap items-baseline gap-2">
        <b>{r.title}</b>
        <span className="text-muted">
          {r.kind === 'contract' ? 'Contract' : 'Spot load'}, {r.starts} to {r.ends}
        </span>
        {last && <span className="text-ok">You quoted (version {last.version}), valid to {isoDay(last.validTo)}</span>}
      </div>
      {r.needs && <p className="text-muted">{r.needs}</p>}
      {r.lanes.map((l, i) => (
        <div key={i} className="mt-1 flex flex-wrap items-center gap-1.5">
          <span className="w-72">
            {l.from} → {l.to} <span className="text-muted">by {l.mode}, {volume(l)}</span>
          </span>
          <input className={cx(input, 'w-28')} aria-label={`Rate for lane ${i + 1}`} placeholder={`₹ a ${UNIT_FOR[l.mode]}`} value={rates[i]?.rate ?? ''} onChange={(e) => setRates({ ...rates, [i]: { rate: e.target.value, days: rates[i]?.days ?? '' } })} />
          <input className={cx(input, 'w-20')} aria-label={`Transit days for lane ${i + 1}`} placeholder="days" value={rates[i]?.days ?? ''} onChange={(e) => setRates({ ...rates, [i]: { rate: rates[i]?.rate ?? '', days: e.target.value } })} />
        </div>
      ))}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <input className={cx(input, 'w-96')} aria-label="Note to the shipper" placeholder="Note to the shipper (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <Btn kind="line" disabled={!k.canWrite} onClick={send}>
          {last ? 'Send a new version' : 'Send the quote'}
        </Btn>
        {err && <span className="text-red">{err}</span>}
      </div>
    </div>
  );
}

/** Practice statements are visible only to a 4PL team in the sandbox, never to a shipper. */
function PracticeStatements() {
  const k = useKernel();
  const state = useMemo(() => projectPracticeMarket(k.events), [k.events]);
  const awards = [...state.awards.values()];
  const keys = [...new Set(awards.map(a => `${a.provider}|${new Date(a.at).toISOString().slice(0, 7)}`))].sort();
  const title = new Map([...projectMarket(k.events).requests.values()].map((r) => [r.id, r.title]));
  return (
    <section className="mt-6" aria-label="Practice referral statements">
      <h2 className="text-section font-semibold">Practice referral statements (simulated)</h2>
      <p className="mt-0.5 max-w-[90ch] text-muted">Estimated quote-based values and assumed GST; no money is collected or held. Actual platform fees and tax details are not configured.</p>
      {!keys.length && <p className="mt-1 text-muted">No practice awards yet.</p>}
      {keys.map((key) => {
        const [provider, month] = key.split('|');
        const rows = awards.filter((a) => a.provider === provider && new Date(a.at).toISOString().slice(0, 7) === month);
        const statement = state.statements.find((s) => s.provider === provider && s.month === month);
        const visible = statement?.awards ?? rows;
        const excluded = excludedPracticeAwards(awards, statement);
        const approve = async () => {
          if (!k.canSimulate || !k.canWrite || statement) return;
          await k.record({ type: 'PRACTICE_FEE_APPROVED', provider, month, awardIds: rows.map((a) => a.id) }, 'market', `practice-statement:${key}`);
        };
        return (
          <article key={key} className="mt-2 rounded-[4px] border border-line">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line bg-raise px-3 py-1.5">
              <strong>
                {provider} · {month}
              </strong>
              {!statement && (
                <Btn kind="line" disabled={!k.canWrite} onClick={() => void approve()}>
                  Approve practice statement
                </Btn>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="tnum w-full" aria-label={`Practice awards for ${provider}, ${month}`}>
                <thead className="text-left text-muted">
                  <tr>
                    <th className="px-3 py-1 font-normal">Request</th>
                    <th className="hidden px-2 py-1 text-right font-normal sm:table-cell">Estimated freight</th>
                    <th className="hidden px-2 py-1 text-right font-normal sm:table-cell">Estimated fee</th>
                    <th className="hidden px-3 py-1 text-right font-normal sm:table-cell">Estimated GST</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((a) => (
                    <tr key={a.id} className="border-t border-line align-top">
                      <td className="px-3 py-1">
                        {title.get(a.requestId) ?? a.requestId} <span className="text-muted">({a.kind})</span>
                        <div className="text-small text-muted">Practice award recorded {practiceRecordedAt(a.at)}</div>
                        <div className="sm:hidden">
                          Estimated freight {inr(a.amount)} · fee {inr(a.fee)} ({a.feePct}%) · estimated GST {inr(a.gst)} ({a.gstPct}%)
                        </div>
                        <div className="text-small text-muted">{a.assumption}</div>
                      </td>
                      <td className="hidden px-2 py-1 text-right sm:table-cell">{inr(a.amount)}</td>
                      <td className="hidden px-2 py-1 text-right sm:table-cell">
                        {inr(a.fee)} <span className="text-muted">({a.feePct}%)</span>
                      </td>
                      <td className="hidden px-3 py-1 text-right sm:table-cell">
                        {inr(a.gst)} <span className="text-muted">({a.gstPct}%)</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="border-t border-line px-3 py-1.5">
              Estimated fee {inr(visible.reduce((n, a) => n + a.fee, 0))} · estimated GST {inr(visible.reduce((n, a) => n + a.gst, 0))}
              {statement && (
                <span className="text-muted">
                  {' '}
                  · Approved in practice by {statement.approvedBy} · approval recorded {practiceRecordedAt(statement.approvedAt)}
                  {excluded.length > 0 && `; ${excluded.length} award${excluded.length === 1 ? ' is' : 's are'} not included`}.
                </span>
              )}
            </p>
            {excluded.length > 0 && <div className="border-t border-line px-3 py-1.5" aria-label="Practice awards excluded from approved statement">
              <p className="text-muted">Practice awards not included in the approved statement (estimated; no payment):</p>
              <ul>{excluded.map((a) => <li key={a.id}>{title.get(a.requestId) ?? a.requestId} · practice award recorded {practiceRecordedAt(a.at)} · estimated freight {inr(a.amount)} · fee {inr(a.fee)} · estimated GST {inr(a.gst)}</li>)}</ul>
            </div>}
          </article>
        );
      })}
    </section>
  );
}
