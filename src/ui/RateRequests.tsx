// Freight spend → weekly rate requests to transporters (#406). An admin sets up a request; each week a person makes
// one link per transporter and sends it themselves; the answers arrive as dated market figures, one series per
// transporter, beside the contracted rates (#398). Internal: never shown to a client.
import { useEffect, useMemo, useState } from 'react';
import { rateMoney } from '@/kernel/intl';
import { useKernel } from '@/kernel/kernel';
import { LOC, PARTIES, PARTY } from '@/kernel/ref';
import { sources } from '@/kernel/sources';
import { benchmark } from '@/kernel/spend';
import {
  filterRateRequests,
  practiceAnswers,
  projectRateRequests,
  quoteFigures,
  rateLinkState,
  requestErrors,
  requestEvent,
  transporterView,
  weekOf,
  weekSummary,
  WEEKDAYS,
  type RateLinkRow,
  type RateRequest,
  type RateRequestQueue,
} from '@/kernel/raterequest';
import { Btn, cx } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { gapText } from './MarketBeside';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const place = (id: string) => LOC[id]?.name ?? id;
const newId = () => `rr_${Math.random().toString(36).slice(2, 10)}`;

/** Road lanes the team runs: road legs of its lanes, and road rate cards. */
function useRoadLanes() {
  const k = useKernel();
  return useMemo(() => {
    const m = new Map<string, { from: string; to: string }>();
    for (const l of sources.lanes.all()) for (const g of l.legs) if (g.mode === 'road' && g.from !== g.to) m.set(`${g.from}>${g.to}`, { from: g.from, to: g.to });
    for (const c of k.rateCards.values()) if (c.mode === 'road' && c.from !== c.to) m.set(`${c.from}>${c.to}`, { from: c.from, to: c.to });
    return [...m.entries()].sort((a, b) => place(a[1].from).localeCompare(place(b[1].from)));
  }, [k.rateCards]);
}

function RequestForm({ start, onDone }: { start?: RateRequest; onDone: () => void }) {
  const k = useKernel();
  const lanes = useRoadLanes();
  const carriers = useMemo(() => {
    const ids = new Set(PARTIES.filter((p) => p.kind === 'road').map((p) => p.id));
    for (const c of k.rateCards.values()) if (c.mode === 'road') ids.add(c.partyId);
    return [...ids].sort((a, b) => (PARTY[a]?.name ?? a).localeCompare(PARTY[b]?.name ?? b));
  }, [k.rateCards]);
  const [f, setF] = useState<RateRequest>(
    () => start ?? { id: newId(), name: '', lanes: [], trucks: ['32 ft MXL closed'], carriers: [], weekday: 1, openDays: 3, validDays: 14, active: true },
  );
  const [trucks, setTrucks] = useState(f.trucks.join(', '));
  const [err, setErr] = useState('');
  const toggle = <T,>(list: T[], v: T, same: (a: T, b: T) => boolean) => (list.some((x) => same(x, v)) ? list.filter((x) => !same(x, v)) : [...list, v]);
  const save = async () => {
    const r = { ...f, trucks: trucks.split(',').map((t) => t.trim()).filter(Boolean) };
    const errs = requestErrors(r);
    if (errs.length) return setErr(errs.join(' '));
    try {
      await k.record(requestEvent(r, k.role === 'admin') as unknown as { type: string } & Record<string, unknown>, 'ratequote', `request:${r.id}:${Date.now()}`);
      onDone();
    } catch (x) {
      setErr((x as Error).message);
    }
  };
  return (
    <div className="space-y-2 rounded-[4px] border border-line px-3 py-2 text-[12.5px]" data-testid="rate-request-form">
      <label className="flex items-center gap-2">
        <span className="w-28 text-muted">Name</span>
        <input aria-label="Request name" className={cx(input, 'w-64')} value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Weekly North India rates" />
      </label>
      <div className="flex gap-2">
        <span className="w-28 shrink-0 text-muted">Lanes</span>
        <div className="flex max-h-32 flex-wrap gap-x-3 gap-y-1 overflow-auto">
          {lanes.length === 0 && <span className="text-muted">No road lanes yet: add lanes or road rate cards first.</span>}
          {lanes.map(([key, l]) => (
            <label key={key} className="flex items-center gap-1">
              <input type="checkbox" checked={f.lanes.some((x) => x.from === l.from && x.to === l.to)} onChange={() => setF({ ...f, lanes: toggle(f.lanes, l, (a, b) => a.from === b.from && a.to === b.to) })} />
              {place(l.from)} → {place(l.to)}
            </label>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-2">
        <span className="w-28 text-muted">Truck types</span>
        <input aria-label="Truck types" className={cx(input, 'w-80')} value={trucks} onChange={(e) => setTrucks(e.target.value)} placeholder="32 ft MXL closed, 20 ft open" />
        <span className="text-muted">separated by commas</span>
      </label>
      <div className="flex gap-2">
        <span className="w-28 shrink-0 text-muted">Transporters</span>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {carriers.map((c) => (
            <label key={c} className="flex items-center gap-1">
              <input type="checkbox" checked={f.carriers.includes(c)} onChange={() => setF({ ...f, carriers: toggle(f.carriers, c, (a, b) => a === b) })} />
              {PARTY[c]?.name ?? c}
            </label>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-28 text-muted">Goes out on</span>
        <select aria-label="Day it goes out" className={input} value={f.weekday} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })}>
          {WEEKDAYS.map((d, i) => (
            <option key={d} value={i}>
              {d}
            </option>
          ))}
        </select>
        <span className="text-muted">open for</span>
        <input aria-label="Days open" type="number" min={1} max={7} className={cx(input, 'w-14')} value={f.openDays} onChange={(e) => setF({ ...f, openDays: Number(e.target.value) })} />
        <span className="text-muted">days; an answer holds</span>
        <input aria-label="Days an answer holds" type="number" min={1} max={30} className={cx(input, 'w-14')} value={f.validDays} onChange={(e) => setF({ ...f, validDays: Number(e.target.value) })} />
        <span className="text-muted">days</span>
        <label className="ml-2 flex items-center gap-1">
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          Active
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Btn kind="solid" onClick={save}>
          Save the request
        </Btn>
        <Btn kind="line" onClick={onDone}>
          Cancel
        </Btn>
        {err && <span className="text-red">{err}</span>}
      </div>
    </div>
  );
}

function RequestWeek({ r }: { r: RateRequest & { by: string; at: number } }) {
  const k = useKernel();
  const st = useMemo(() => projectRateRequests(k.events), [k.events]);
  const week = weekOf(k.now, r.weekday);
  const sum = weekSummary(st, r.id, week);
  const [links, setLinks] = useState<RateLinkRow[]>([]);
  const [made, setMade] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [edit, setEdit] = useState(false);
  const live = k.workspace === 'live';
  const api = live ? k.rateLinks : undefined;
  useEffect(() => {
    let alive = true;
    api?.list(r.id).then((x) => alive && setLinks(x), () => undefined);
    return () => {
      alive = false;
    };
  }, [api, r.id, made]);
  const linkFor = (c: string) => links.find((l) => l.partyId === c && l.week === week);
  const make = async (c: string) => {
    if (!api) return;
    try {
      const token = await api.create(r.id, c, transporterView(r, c));
      const url = api.url(token);
      setMade((m) => ({ ...m, [c]: url }));
      navigator.clipboard?.writeText(url).then(() => setMsg(`Link for ${PARTY[c]?.name ?? c} copied. Send it yourself; it is shown once.`), () => setMsg('Copy the link below and send it yourself; it is shown once.'));
    } catch (x) {
      setMsg((x as Error).message);
    }
  };
  if (edit) return <RequestForm start={r} onDone={() => setEdit(false)} />;
  return (
    <section className="rounded-[4px] border border-line px-3 py-2 text-[12.5px]" data-testid="rate-request">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-semibold">{r.name}</span>
        <span className="text-muted">
          {r.lanes.length} lane{r.lanes.length === 1 ? '' : 's'}, {r.trucks.join(', ')} · {WEEKDAYS[r.weekday]}s, open {r.openDays} day{r.openDays === 1 ? '' : 's'} · {r.active ? 'active' : 'paused'}
        </span>
        {k.role === 'admin' && (
          <Btn kind="line" onClick={() => setEdit(true)}>
            Change
          </Btn>
        )}
      </div>
      <div className="mt-1 text-muted">
        Week of {week}: {sum?.answered.length ?? 0} of {r.carriers.length} answered
        {sum && sum.notAnswered.length > 0 && `; not yet: ${sum.notAnswered.map((c) => PARTY[c]?.name ?? c).join(', ')}`}.
      </div>
      <table className="mt-2 w-full">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-1">Transporter</th>
            <th>Link this week</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {r.carriers.map((c) => {
            const l = linkFor(c);
            const answered = sum?.answered.includes(c);
            return (
              <tr key={c} className="border-t border-line2 align-top">
                <td className="py-1">{PARTY[c]?.name ?? c}</td>
                <td>
                  {answered ? <span className="text-ok">Answered</span> : l ? (rateLinkState(l, k.now) === 'expired' ? 'Closed without an answer' : `Open until ${new Date(l.expiresAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`) : <span className="text-muted">No link yet</span>}
                  {made[c] && <div className="break-all text-[11.5px] text-muted">{made[c]}</div>}
                </td>
                <td className="text-right">
                  {api && r.active && !answered && (
                    <Btn kind="line" disabled={!k.canWrite} onClick={() => make(c)}>
                      {l ? 'Make a new link' : 'Make link'}
                    </Btn>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!live && <p className="mt-1 text-muted">Links to transporters are made in the live workspace, with a team database. The sandbox can add practice answers.</p>}
      {live && !k.rateLinks && <p className="mt-1 text-muted">Links need the team database (standalone, signed in).</p>}
      {k.canSimulate && !sum?.answers.length && (
        <Btn
          kind="line"
          onClick={async () => {
            for (const { event, key } of practiceAnswers(r, week, k.canSimulate, k.now)) await k.record(event as unknown as { type: string } & Record<string, unknown>, 'ratequote', key);
          }}
        >
          Add practice answers
        </Btn>
      )}
      {msg && <p className="mt-1 text-muted">{msg}</p>}
      <Answers r={r} week={week} />
    </section>
  );
}

/** This week's answers, each beside the contracted rate for the same lane and truck (#398's comparison). */
function Answers({ r, week }: { r: RateRequest; week: string }) {
  const k = useKernel();
  const st = useMemo(() => projectRateRequests(k.events), [k.events]);
  const sum = weekSummary(st, r.id, week);
  const rows = useMemo(() => {
    if (!sum) return [];
    return sum.answers.flatMap((q) => {
      const figs = quoteFigures({ requests: st.requests, quotes: [q] });
      return figs.map((f) => ({ q, f, contract: benchmark([f], k.rateCards)[0]?.contracts.find((c) => c.valid) }));
    });
  }, [sum, st.requests, k.rateCards]);
  if (!rows.length) return null;
  return (
    <table className="mt-2 w-full" data-testid="rate-answers">
      <thead>
        <tr className="text-left text-muted">
          <th className="py-1">Transporter</th>
          <th>Lane</th>
          <th>Truck</th>
          <th className="text-right">Quoted per trip</th>
          <th>Against the contract</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ q, f, contract }, i) => (
          <tr key={i} className="border-t border-line2">
            <td className="py-1">
              {PARTY[q.partyId]?.name ?? q.partyId}
              {q.via === 'sample' && <span className="text-amber"> (practice)</span>}
            </td>
            <td>
              {place(f.from)} → {place(f.to)}
            </td>
            <td>{f.truck}</td>
            <td className="tnum text-right">{rateMoney(f.value, 'INR')}</td>
            <td>{contract ? `${PARTY[contract.carrier]?.name ?? contract.carrier}'s contract ${rateMoney(contract.rate, contract.ccy)}, ${gapText(contract.diffPct)}` : <span className="text-muted">no contract on this lane and truck</span>}</td>
          </tr>
        ))}
      </tbody>
      <caption className="caption-bottom pt-1 text-left text-[11.5px] text-muted">
        Quotes are indications from the transporters, not bookings. Each also appears under the market figures as &quot;Carrier rate request: transporter&quot;.
      </caption>
    </table>
  );
}

/** Freight spend → Rate requests to transporters (#406). */
export function RateRequestsSection() {
  const k = useKernel();
  const st = useMemo(() => projectRateRequests(k.events), [k.events]);
  const [adding, setAdding] = useState(false);
  const [queue, setQueue] = useState<RateRequestQueue>('all');
  const list = [...st.requests.values()];
  const queueOptions: readonly QueueOption<RateRequestQueue>[] = (
    [
      ['waiting', 'Waiting for answers', 'Queue: rate requests waiting for answers'],
      ['answered', 'All answered', 'Queue: rate requests where every transporter answered'],
      ['paused', 'Paused', 'Queue: paused rate requests'],
      ['all', 'All requests', 'Queue: every rate request'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterRateRequests(st, v, k.now).length]);
  const shown = queueShown(list, filterRateRequests(st, queue, k.now), queueOptions.map((o) => o[3]));
  return (
    <section aria-label="Rate requests to transporters" className="space-y-2 px-4 py-3">
      <div className="flex items-center gap-2">
        <h3 className="text-[12.5px] font-semibold">Rate requests to transporters</h3>
        {k.role === 'admin' && !adding && (
          <Btn kind="line" onClick={() => setAdding(true)}>
            New weekly request
          </Btn>
        )}
      </div>
      <p className="text-[12px] text-muted">Ask a few transporters each week for their rate on your main road lanes. Each gets a link with no login; you send it yourself. Answers become dated market figures beside your contracted rates.</p>
      {adding && <RequestForm onDone={() => setAdding(false)} />}
      {!list.length && !adding && <p className="text-[12px] text-muted">No rate requests yet{k.role === 'admin' ? '.' : ': an admin sets them up.'}</p>}
      {list.length > 0 && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={list.length} shown={shown.length} groupLabel="Filter rate requests by queue" countTestId="rate-request-queue-count" className="" />
      )}
      {list.length > 0 && !shown.length && <p className="text-[12px] text-muted">No rate requests in this queue.</p>}
      {shown.map((r) => (
        <RequestWeek key={r.id} r={r} />
      ))}
    </section>
  );
}
