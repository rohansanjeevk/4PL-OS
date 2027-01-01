// Orders → Returns (#131): returns linked to their shipments, moved through their steps by a person, with their
// SLAs, the estimated cost apart from the agreed charge, and return rates with ranges.
import { useMemo, useState } from 'react';
import { rateMoney } from '@/kernel/intl';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOC, LOCATIONS } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { DISPOSITION_LABEL, REASON_LABEL, STEP_LABEL, chargeFor, costEstimate, dispositionFor, filterReturns, projectGoodsReturns, rateFor, requestErrors, returnLineId, returnRates, returnSla, sampleReturns, suggestSite, type Condition, type Disposition, type RateRow, type ReturnQueue, type ReturnReason, type ReturnState, type Step } from '@/kernel/returns';
import { projectBilling } from '@/kernel/billing';
import { Btn, cx, Empty, PageHead, Stat, rowOpen } from './bits';
import { day } from './format';
import { Def } from './Explore';

const D = 864e5;
const place = (id: string) => LOC[id]?.name ?? id;
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pct = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%` : '—');
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const cell = 'px-3 py-1.5 first:pl-5 last:pr-5';
const CONDITIONS: Condition[] = ['resaleable', 'repairable', 'beyond repair'];
const DefOf = ({ id }: { id: string }) => <Def name={OTHER_DEFINITIONS[id].name} text={OTHER_DEFINITIONS[id].definition} />;

function Rates({ title, rows, label }: { title: string; rows: RateRow[]; label: string }) {
  return (
    <div>
      <div className="mb-1 text-[12px] font-medium">{title}</div>
      {!rows.length ? (
        <p className="text-[12px] text-muted">No deliveries in the period.</p>
      ) : (
        <table className="w-full text-[12.5px]" aria-label={label}>
          <tbody>
            {rows.slice(0, 8).map((r) => (
              <tr key={r.key} className="border-t border-line">
                <td className="py-1 pr-2">{CLIENT[r.label]?.short ?? r.label}</td>
                <td className="tnum py-1 text-right">{pct(r.rate)}</td>
                <td className="tnum py-1 pl-2 text-right text-muted">
                  {pct(r.lo)} to {pct(r.hi)}
                </td>
                <td className="tnum py-1 pl-2 text-right text-muted">
                  {r.k} of {r.n.toLocaleString('en-IN')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function ReturnsView() {
  const k = useKernel();
  const now = k.now;
  const st = useMemo(() => projectGoodsReturns(k.events, now), [k.events, now]);
  const billed = useMemo(() => projectBilling(k.events).billed, [k.events]);
  const allShips = useMemo(() => new Map([...k.archived, ...k.shipments]), [k.archived, k.shipments]);
  const [sel, setSel] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [when, setWhen] = useState('');
  const [insp, setInsp] = useState<Record<string, Condition>>({});
  const [disp, setDisp] = useState<Record<string, Disposition>>({});
  const [refuseWhy, setRefuseWhy] = useState('');
  const delivered = useMemo(() => [...allShips.values()].filter((s) => s.actualDelivery && s.actualDelivery > now - 120 * D).sort((a, b) => b.actualDelivery! - a.actualDelivery!), [allShips, now]);
  const [form, setForm] = useState({ sid: '', sku: '', qty: '1', reason: 'damaged' as ReturnReason, to: '' });
  const [rateForm, setRateForm] = useState({ clientId: CLIENTS[0]?.id ?? '', perReturn: '1500', restock: '100', repair: '1200', scrap: '200' });
  const from = now - 90 * D;
  const rates = useMemo(() => returnRates(allShips.values(), st, from, now), [allShips, st, from, now]);
  const sla = useMemo(() => returnSla(st, from, now), [st, from, now]);
  const admin = k.can('RETURN_DECIDED');
  const [queue, setQueue] = useState<ReturnQueue>('all');
  const open = filterReturns(st.returns, 'open');
  const overdue = filterReturns(st.returns, 'overdue');
  const shown = filterReturns(st.returns, queue);
  const cur = st.returns.find((r) => r.id === sel) ?? null;
  const ship = form.sid ? allShips.get(form.sid) : undefined;
  const sites = ship ? LOCATIONS.filter((l) => l.id !== ship.plan.destination && l.kind !== 'customer') : [];
  const site = ship ? form.to || suggestSite(ship.plan.destination) || sites[0]?.id || '' : '';
  const lines = ship?.plan.lines?.length ? ship.plan.lines : ship ? [{ sku: 'PCS', description: 'Pieces', qty: ship.plan.pieces }] : [];

  const run = async (f: () => Promise<void>, ok: string) => {
    try {
      await f();
      setMsg({ ok: true, t: ok });
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) });
    }
  };
  const useSample = async () => {
    if (!k.canSimulate) return;
    const t = Date.now();
    await run(async () => {
      for (const [i, x] of sampleReturns(allShips.values(), t).sort((a, b) => a.at - b.at).entries()) await k.record(x.e, 'ret', `sample:${t}:${i}`);
    }, 'Sample returns added.');
  };
  const act = async (r: ReturnState, step: Step) => {
    const key = `${r.id}:${step}:${Date.now()}`;
    const last = Math.max(r.requestedAt, ...r.steps.map((s) => s.at ?? 0));
    const t = when ? Math.min(Date.now(), new Date(when).getTime()) : Date.now();
    if (!(t >= last)) return setMsg({ ok: false, t: `That time is before the step before it (${day(last)}).` });
    setWhen('');
    const at = () => t;
    if (step === 'pick up') return run(() => k.record({ type: 'RETURN_PICKED_UP', returnId: r.id, at: at() }, 'ret', key), 'Pickup recorded.');
    if (step === 'receive') return run(() => k.record({ type: 'RETURN_RECEIVED', returnId: r.id, at: at() }, 'ret', key), 'Receipt recorded.');
    if (step === 'inspect') {
      const results = r.lines.map((l) => ({ sku: l.sku, qty: l.qty, condition: insp[l.sku] ?? 'resaleable' }));
      return run(() => k.record({ type: 'RETURN_INSPECTED', returnId: r.id, at: at(), results }, 'ret', key), 'Inspection recorded.');
    }
    if (step === 'dispose') {
      const lines = (r.results ?? []).map((l) => ({ sku: l.sku, qty: l.qty, disposition: disp[`${l.sku}|${l.condition}`] ?? dispositionFor(l.condition) }));
      return run(() => k.record({ type: 'RETURN_DISPOSED', returnId: r.id, at: at(), lines }, 'ret', key), 'Disposal recorded.');
    }
  };
  const decide = (r: ReturnState, decision: 'authorised' | 'refused') =>
    run(
      () => k.record({ type: 'RETURN_DECIDED', returnId: r.id, decision, ...(decision === 'authorised' ? { rma: `RMA-${r.id.slice(2)}` } : { reason: refuseWhy.trim() || 'Refused' }) }, 'ret', `${r.id}:decide`),
      decision === 'authorised' ? 'Return authorised. Nothing has been sent to the client or the carrier.' : 'Return refused.',
    );
  const request = async () => {
    if (!ship) return;
    const line = lines.find((l) => l.sku === form.sku) ?? lines[0];
    const to = site;
    const ret = { id: `RT${Date.now().toString(36).toUpperCase()}`, shipmentId: ship.id, clientId: ship.plan.clientId, reason: form.reason, lines: [{ sku: line.sku, description: line.description, qty: Number(form.qty) }], from: ship.plan.destination, to, requestedAt: Date.now() };
    const err = requestErrors(ret, ship, st.returns);
    if (err.length) return setMsg({ ok: false, t: err.join(' ') });
    await run(() => k.record({ type: 'RETURN_REQUESTED', ret }, 'ret', ret.id), `Return requested for ${ship.plan.ref}.`);
    setSel(ret.id);
  };
  const saveRate = () =>
    run(
      () =>
        k.record(
          { type: 'RETURN_RATE_SET', rate: { clientId: rateForm.clientId, perReturnInr: Number(rateForm.perReturn), perUnitInr: { restock: Number(rateForm.restock), repair: Number(rateForm.repair), scrap: Number(rateForm.scrap) }, validFrom: Date.now() } },
          'ret',
          `rate:${rateForm.clientId}:${Date.now()}`,
        ),
      'Return rate saved.',
    );

  return (
    <section className="scroll-y h-full" aria-label="Returns desk">
      <PageHead
        title={open.length ? `${open.length} return${open.length === 1 ? '' : 's'} open` : 'No return is open'}
        sub={
          <>
            <div>Goods coming back from a delivery: authorised, collected, inspected and settled.</div>
            {(st.hasSample || k.canSimulate) && <div className="text-small text-amber">{st.hasSample ? 'Includes sample returns: practice data, not real.' : 'Sandbox: practice data only.'}</div>}
          </>
        }
      >
        {k.canSimulate && !st.hasSample && (
          <Btn onClick={useSample} disabled={!k.canWrite || !delivered.length}>
            Add sample returns
          </Btn>
        )}
        {msg && (
          <span role="status" className={msg.ok ? 'text-muted' : 'text-red'}>
            {msg.t}
          </span>
        )}
      </PageHead>

      <div className="stat-row border-b border-line bg-panel">
        {[
          ['Open returns', String(open.length), `${overdue.length} with a step overdue`],
          ['Return rate, 90 days', pct(rates.all.rate), rates.all.n ? `${pct(rates.all.lo)} to ${pct(rates.all.hi)} of ${rates.all.n} shipments` : 'no deliveries', 'returnRate'],
          ['Returns on time', pct(sla.rate), sla.closed ? `${pct(sla.lo)} to ${pct(sla.hi)} of ${sla.closed} closed` : 'none closed in 90 days', 'returnSla'],
          ['Request to disposal', sla.medianDays == null ? '—' : `${sla.medianDays.toFixed(1)} days`, sla.daysRange ? `median, ${sla.daysRange[0].toFixed(1)} to ${sla.daysRange[1].toFixed(1)} days` : 'median; range from 6 returns', 'returnSla'],
        ].map(([l, v, sub, def]) => (
          <Stat
            key={l}
            label={
              <>
                {l}
                {def && <DefOf id={def} />}
              </>
            }
            value={<span data-testid={`ret-${l}`}>{v}</span>}
            sub={sub}
          />
        ))}
      </div>

      <div className="grid gap-px bg-line xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="bg-bg">
          {!st.returns.length ? (
            <Empty title="No returns yet">{k.canSimulate ? 'Add sample returns to practise, or request one below for a delivered shipment.' : 'Request a return below for a delivered shipment.'}</Empty>
          ) : (
            <>
            <div className="flex flex-wrap items-center gap-1 px-5 pt-2">
              {(
                [
                  ['open', 'Open'],
                  ['overdue', 'A step overdue'],
                  ['finished', 'Finished'],
                  ['all', 'All returns'],
                ] as const
              ).map(([v, label]) => (
                <button key={v} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="ml-auto text-[12px] text-muted" data-testid="return-queue-count">
                {shown.length} of {st.returns.length} shown
              </span>
            </div>
            {!shown.length && <p className="px-5 py-2 text-muted">No returns in this queue.</p>}
            <div className="max-lg:overflow-x-auto">
            <table className="w-full text-[12.5px]" aria-label="Returns list">
              <thead>
                <tr className="text-left text-[11.5px] text-muted">
                  <th className={cell}>Return</th>
                  <th className={cell}>Shipment</th>
                  <th className={cell}>Reason</th>
                  <th className={cx(cell, 'text-right')}>Units</th>
                  <th className={cell}>Status</th>
                  <th className={cell}>Next step</th>
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 60).map((r) => {
                  const nx = r.steps.find((s) => s.step === r.next);
                  return (
                    <tr key={r.id} className={cx('cursor-pointer border-t border-line hover:bg-hover', sel === r.id && 'bg-hover')} {...rowOpen(() => setSel(r.id))}>
                      <td className={cell}>{r.rma ?? r.id}</td>
                      <td className={cell}>
                        <span className="whitespace-nowrap">{allShips.get(r.shipmentId)?.plan.ref ?? r.shipmentId}</span> <span className="text-muted">{CLIENT[r.clientId]?.short ?? r.clientId}</span>
                      </td>
                      <td className={cell}>{REASON_LABEL[r.reason]}</td>
                      <td className={cx(cell, 'tnum text-right')}>{r.units}</td>
                      <td className={cell}>{r.status}</td>
                      <td className={cx(cell, nx?.overdue && 'text-amber')}>{nx ? `${STEP_LABEL[nx.step]}${nx.due ? `, due ${day(nx.due)}` : ''}${nx.overdue ? ' (overdue)' : ''}` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            </>
          )}
        </div>

        <div className="bg-bg p-4 text-[12.5px]">
          {cur ? (
            <div data-testid="return-detail">
              <h2 className="text-section font-semibold">
                {cur.rma ?? cur.id}: {cur.lines.map((l) => `${l.qty} × ${l.description}`).join(', ')}
              </h2>
              <p className="mt-0.5 text-muted">
                From {place(cur.from)} to {place(cur.to)}, for {allShips.get(cur.shipmentId)?.plan.ref ?? cur.shipmentId}. {REASON_LABEL[cur.reason]}. Requested {day(cur.requestedAt)}.
              </p>
              <table className="mt-2 w-full" aria-label="Return steps">
                <tbody>
                  {cur.steps.map((s) => (
                    <tr key={s.step} className="border-t border-line">
                      <td className="py-1">{STEP_LABEL[s.step]}</td>
                      <td className="py-1 text-muted">{s.due ? `due ${day(s.due)}` : ''}</td>
                      <td className={cx('py-1 text-right', s.late && 'text-amber', s.overdue && 'text-amber')}>{s.at ? `${day(s.at)}${s.late ? ', late' : ''}` : s.overdue ? 'overdue' : cur.status === 'refused' ? `refused${cur.refusedWhy ? `: ${cur.refusedWhy}` : ''}` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {cur.next === 'authorise' && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Btn kind="solid" disabled={!admin} onClick={() => decide(cur, 'authorised')} title={admin ? 'Commits the trip back and the handling' : 'Authorising a return needs admin access'}>
                    Authorise
                  </Btn>
                  <input className={input} placeholder="Reason to refuse" aria-label="Reason to refuse" value={refuseWhy} onChange={(e) => setRefuseWhy(e.target.value)} />
                  <Btn disabled={!admin} onClick={() => decide(cur, 'refused')}>
                    Refuse
                  </Btn>
                </div>
              )}
              {cur.next && cur.next !== 'authorise' && (
                <div className="mt-3 space-y-2">
                  {cur.next === 'inspect' &&
                    cur.lines.map((l) => (
                      <label key={l.sku} className="flex items-center gap-2">
                        <span>
                          {l.qty} × {l.description}
                        </span>
                        <select aria-label={`Condition of ${l.sku}`} className={input} value={insp[l.sku] ?? 'resaleable'} onChange={(e) => setInsp({ ...insp, [l.sku]: e.target.value as Condition })}>
                          {CONDITIONS.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                  {cur.next === 'dispose' &&
                    (cur.results ?? []).map((l) => (
                      <label key={`${l.sku}|${l.condition}`} className="flex items-center gap-2">
                        <span>
                          {l.qty} × {l.sku}, {l.condition}
                        </span>
                        <select aria-label={`What happens to ${l.sku} ${l.condition}`} className={input} value={disp[`${l.sku}|${l.condition}`] ?? dispositionFor(l.condition)} onChange={(e) => setDisp({ ...disp, [`${l.sku}|${l.condition}`]: e.target.value as Disposition })}>
                          {(Object.keys(DISPOSITION_LABEL) as Disposition[]).map((d) => (
                            <option key={d} value={d}>
                              {DISPOSITION_LABEL[d]}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1 text-[11.5px] text-muted">
                      When
                      <input type="datetime-local" aria-label="When it happened" className={input} value={when} onChange={(e) => setWhen(e.target.value)} />
                      {!when && 'now'}
                    </label>
                    <Btn kind="solid" disabled={!k.canWrite} onClick={() => act(cur, cur.next!)}>
                      Record {STEP_LABEL[cur.next].toLowerCase()}
                    </Btn>
                  </div>
                </div>
              )}

              {(() => {
                const c = costEstimate(cur);
                const ch = chargeFor(cur, st.rates);
                const rate = rateFor(st.rates, cur.clientId, now);
                return (
                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3">
                    <div>
                      <div className="text-[11.5px] text-muted">
                        Charge to the client
                        <DefOf id="returnCharge" />
                      </div>
                      <div className="font-medium" data-testid="return-charge">
                        {ch ? inr(ch.inr) : cur.status === 'refused' ? 'None: refused' : !rate ? 'No return rate for this client' : 'Once disposed of'}
                      </div>
                      {ch && <div className="text-[11.5px] text-muted">{billed.has(returnLineId(cur.id)) ? 'On a client invoice' : 'Not yet invoiced: it goes on the next draft for the period'}</div>}
                    </div>
                    <div>
                      <div className="text-[11.5px] text-muted">
                        Cost, estimated (internal)
                        <DefOf id="returnCost" />
                      </div>
                      <div className="font-medium">
                        {inr(c.tripInr)} trip, {inr(c.handlingInr)} handling
                      </div>
                      <div className="text-[11.5px] text-muted">{c.km.toLocaleString('en-IN')} km by road; never added to the charge</div>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            <p className="text-muted">Choose a return to see its steps and record the next one.</p>
          )}
        </div>
      </div>

      <div className="grid gap-px border-t border-line bg-line lg:grid-cols-3">
        <div className="bg-bg p-4">
          <h2 className="mb-2 text-section font-semibold">
            Return rates, last 90 days
            <DefOf id="returnRate" />
          </h2>
          <div className="space-y-3">
            <Rates title="By client: shipments with a return" rows={rates.byClient} label="Return rate by client" />
            <Rates title="By lane" rows={rates.byLane} label="Return rate by lane" />
          </div>
        </div>
        <div className="bg-bg p-4">
          <Rates title="By item: units returned" rows={rates.byItem} label="Return rate by item" />
          {sla.lateBy.size > 0 && (
            <p className="mt-3 text-[12px] text-muted">
              Late steps on closed returns: {[...sla.lateBy].map(([s, n]) => `${STEP_LABEL[s].toLowerCase()} ${n}`).join(', ')}.
            </p>
          )}
        </div>
        <div className="space-y-4 bg-bg p-4 text-[12.5px]">
          <form
            className="space-y-2"
            aria-label="Request a return"
            onSubmit={(e) => {
              e.preventDefault();
              void request();
            }}
          >
            <h2 className="text-section font-semibold">Request a return</h2>
            <select aria-label="Delivered shipment" className={cx(input, 'w-full')} value={form.sid} onChange={(e) => setForm({ ...form, sid: e.target.value, sku: '', to: '' })}>
              <option value="">Delivered shipment…</option>
              {delivered.slice(0, 200).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.plan.ref}, {CLIENT[s.plan.clientId]?.short ?? s.plan.clientId}, to {place(s.plan.destination)}, {day(s.actualDelivery!)}
                </option>
              ))}
            </select>
            {ship && (
              <>
                <div className="flex gap-2">
                  <select aria-label="Item" className={cx(input, 'min-w-0 flex-1')} value={form.sku || lines[0]?.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })}>
                    {lines.map((l) => (
                      <option key={l.sku} value={l.sku}>
                        {l.description} ({l.qty})
                      </option>
                    ))}
                  </select>
                  <input aria-label="Quantity" type="number" min={1} className={cx(input, 'w-[70px]')} value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} />
                </div>
                <div className="flex gap-2">
                  <select aria-label="Reason" className={cx(input, 'flex-1')} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value as ReturnReason })}>
                    {(Object.keys(REASON_LABEL) as ReturnReason[]).map((x) => (
                      <option key={x} value={x}>
                        {REASON_LABEL[x]}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Return site" className={cx(input, 'flex-1')} value={site} onChange={(e) => setForm({ ...form, to: e.target.value })}>
                    {sites.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <Btn kind="solid" type="submit" disabled={!ship || !k.canWrite}>
              Request return
            </Btn>
            <p className="text-[11.5px] text-muted">A request is a record here. An admin authorises it; nothing goes to the client or a carrier from this screen.</p>
          </form>
          <form
            className="space-y-2 border-t border-line pt-3"
            aria-label="Return rate"
            onSubmit={(e) => {
              e.preventDefault();
              void saveRate();
            }}
          >
            <h2 className="text-section font-semibold">Client return rate</h2>
            <select aria-label="Client for the rate" className={cx(input, 'w-full')} value={rateForm.clientId} onChange={(e) => setRateForm({ ...rateForm, clientId: e.target.value })}>
              {CLIENTS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['perReturn', 'Fee per return (₹)'],
                  ['restock', 'Per unit restocked (₹)'],
                  ['repair', 'Per unit repaired (₹)'],
                  ['scrap', 'Per unit scrapped (₹)'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex flex-col gap-0.5">
                  <span className="text-[11.5px] text-muted">{label}</span>
                  <input aria-label={label} type="number" min={0} className={input} value={rateForm[key]} onChange={(e) => setRateForm({ ...rateForm, [key]: e.target.value })} />
                </label>
              ))}
            </div>
            <Btn type="submit" disabled={!admin || [rateForm.perReturn, rateForm.restock, rateForm.repair, rateForm.scrap].some((v) => !(Number(v) >= 0) || v === '')} title={admin ? undefined : 'Setting a rate needs admin access'}>
              Save rate
            </Btn>
            {(() => {
              const r = rateFor(st.rates, rateForm.clientId, now);
              return <p className="text-[11.5px] text-muted">{r ? `In force: ${rateMoney(r.perReturnInr, 'INR')} a return; ${rateMoney(r.perUnitInr.restock, 'INR')} restocked, ${rateMoney(r.perUnitInr.repair, 'INR')} repaired, ${rateMoney(r.perUnitInr.scrap, 'INR')} scrapped a unit.` : 'No return rate for this client yet.'}</p>;
            })()}
          </form>
        </div>
      </div>
    </section>
  );
}
