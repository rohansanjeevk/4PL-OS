import { FreightView } from './freight/FreightView';
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, LOCATIONS } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { LATE_GRACE_MIN, bookErrors, dayStart, dayView, isClientSite, filterProposals, projectDocks, proposals, sampleDocks, siteStats, tzOffset, type ApptState, type DockSetup, type Proposal, type ProposalQueue } from '@/kernel/docks';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { Def } from './Explore';
import { useUi } from './Shell';
import { YardView } from './Yard';

const D = 864e5;
const place = (id: string) => LOC[id]?.name ?? id;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
/** A time on the site's own clock. */
const at = (site: string, t: number, withDay = true) => {
  const d = new Date(t + tzOffset(t, LOC[site]?.tz));
  const hm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  return withDay ? `${d.getUTCDate()} ${d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })} ${hm}` : hm;
};
const hrs = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} h`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const TONE: Record<string, string> = { booked: 'border-line bg-raise', arrived: 'border-amber/50 bg-amber/10', 'on dock': 'border-ai/40 bg-ai/10', done: 'border-ok/40 bg-ok/10' };

/** Network → Docks (#129): a day at one site's docks, what to book and move, and waiting and detention as measured. */
export function DocksView() {
  const k = useKernel();
  const ui = useUi();
  const now = k.now;
  const st = useMemo(() => projectDocks(k.events, k.shipments, now, k.archived), [k.events, k.shipments, k.archived, now]);
  const sites = [...st.setup.keys()].sort();
  const [siteSel, setSite] = useState('');
  const site = st.setup.has(siteSel) ? siteSel : (sites[0] ?? '');
  const [dayOff, setDayOff] = useState(0);
  const [mode, setMode] = useState<'appts' | 'yard'>('appts');
  const [queue, setQueue] = useState<ProposalQueue>('all');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [reason, setReason] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ site: '', docks: '3', slotMin: '60', openFrom: '6', openTo: '22', freeH: '2' });
  const props = useMemo(() => proposals(st, k.shipments.values(), now), [st, k.shipments, now]);
  const mine = props.filter((p) => p.site === site);
  const day0 = site ? dayStart(site, now) + dayOff * D : 0;
  const view = site ? dayView(st, site, day0 + D / 2) : null;
  const stats = site ? siteStats(st, site, now - 30 * D, now + D) : null;
  const sim = k.workspace === 'sandbox';
  const useSample = async () => {
    if (!k.canSimulate) return;
    const t = Date.now();
    const all = [...k.archived.values(), ...k.shipments.values()];
    for (const [i, e] of sampleDocks(all, t).entries()) {
      await k.record(e, 'dock', `sample:${t}:${i}`);
      await new Promise((r) => setTimeout(r, 5)); // the setup must be recorded before the bookings that rely on it
    }
  };
  const book = async (ps: Proposal[]) => {
    const ok = ps.filter((p) => !bookErrors(st, p).length);
    if (!ok.length) return setMsg({ ok: false, t: 'Those slots are no longer free.' });
    const t = Date.now();
    await k.record({ type: 'DOCK_BOOKED', appts: ok.map((p) => ({ id: `ap_${p.sid}_${t.toString(36)}`, site: p.site, dock: p.dock, start: p.start, sid: p.sid })) }, 'dock', `book:${t}`);
    setMsg({ ok: true, t: `${ok.length} appointment${ok.length === 1 ? '' : 's'} booked. Nothing is sent to the site or the carrier from here.` });
  };
  const move = async (p: Proposal, why: string) => {
    const err = bookErrors(st, p, p.apptId);
    if (err.length) return setMsg({ ok: false, t: err.join(' ') });
    await k.record({ type: 'DOCK_MOVED', apptId: p.apptId!, dock: p.dock, start: p.start, reason: why }, 'dock', `move:${p.apptId}:${Date.now()}`);
    setMsg({ ok: true, t: `${p.ref} moved to dock ${p.dock}, ${at(p.site, p.start)}.${p.clientSite ? ' Tell the site: nothing is sent from here.' : ''}` });
  };
  const gate = async (a: ApptState) => {
    const t = Date.now();
    const row = a.status === 'booked' ? { apptId: a.id, arrivedAt: t } : a.status === 'arrived' ? { apptId: a.id, startedAt: t } : { apptId: a.id, releasedAt: t };
    await k.record({ type: 'DOCK_GATE', rows: [row] }, 'dock', `gate:${a.id}:${a.status}`);
  };
  const saveSetup = async () => {
    const s: DockSetup = { site: form.site, docks: Number(form.docks), slotMin: Number(form.slotMin), openFrom: Number(form.openFrom), openTo: Number(form.openTo), freeH: Number(form.freeH) };
    if (!s.site || !(s.docks >= 1) || !(s.openTo > s.openFrom)) return setMsg({ ok: false, t: 'Choose a site, at least one dock, and receiving hours that end after they start.' });
    await k.record({ type: 'DOCK_SETUP_SET', sites: [s] }, 'dock', `setup:${s.site}:${Date.now()}`);
    setSite(s.site);
    setMsg({ ok: true, t: `Docks set up at ${place(s.site)}.` });
  };
  const ownMoves = filterProposals(mine, 'move').filter((p) => !p.clientSite);
  const books = filterProposals(mine, 'book');
  const shown = filterProposals(mine, queue);
  return (
    <div className="scroll-y h-full text-body" aria-label="Dock appointments">
      <PageHead
        title={!sites.length ? 'Dock appointments' : mine.length ? `${mine.length} dock slot${mine.length === 1 ? '' : 's'} to book or move at ${place(site)}` : `No dock slot to book or move at ${place(site)}`}
        sub={
          <>
            <Intro className="" more={"When the expected arrival changes, a move is proposed. Times are on each site’s own clock."}>
              Each delivery’s slot on a dock, set against when the truck is expected. A person books and moves; nothing is sent to a site or a carrier from here.
            </Intro>
            {sim && <div className="text-small text-amber">Practice data: shipments are simulated{st.hasSample ? ', and the dock setup, appointments and gate times are sample records' : ''}.</div>}
          </>
        }
      />
      <div className="px-5 pb-6 pt-1">
      {msg && <div className={cx('mt-2', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      {sites.length === 0 ? (
        <div className="mt-3">
          <Empty title="No site has docks set up">{k.canSimulate ? 'Use sample dock records to practise, or set up a site below.' : 'Set up a site below: how many docks, the slot length and the receiving hours.'}</Empty>
          {k.canSimulate && (
            <div className="mt-2">
              <Btn kind="solid" disabled={!k.canWrite} title={k.canWrite ? undefined : 'Your role can read this, not change it'} onClick={useSample}>
                Use sample dock records
              </Btn>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-1" role="tablist">
            {(
              [
                ['appts', 'Appointments'],
                ['yard', 'Yard twin'],
              ] as const
            ).map(([m, label]) => (
              <button key={m} role="tab" aria-selected={mode === m} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', mode === m ? 'bg-ink text-bg' : 'hover:bg-hover')} onClick={() => setMode(m)}>
                {label}
              </button>
            ))}
          </div>
          <FreightView yard={mode === 'yard'} />
          {mode === 'yard' && <YardView st={st} site={site} sites={sites} setSite={setSite} />}
          {/* the appointments view, hidden while the yard twin is open */}
          <div hidden={mode === 'yard'}>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select className={input} value={site} onChange={(e) => (setSite(e.target.value), setDayOff(0))} aria-label="Site">
              {sites.map((s) => (
                <option key={s} value={s}>
                  {place(s)}
                </option>
              ))}
            </select>
            <Btn onClick={() => setDayOff(dayOff - 1)} title="Previous day">
              ←
            </Btn>
            <span className="tnum w-[120px] text-center font-medium">
              {at(site, day0 + D / 2).split(' ').slice(0, 2).join(' ')}
              {dayOff === 0 ? ' (today)' : ''}
            </span>
            <Btn onClick={() => setDayOff(dayOff + 1)} title="Next day">
              →
            </Btn>
            {view && (
              <span className="text-muted" data-testid="dock-free">
                {view.free} of {view.total} slots free · {st.setup.get(site)!.docks} docks, {st.setup.get(site)!.slotMin}-minute slots, {st.setup.get(site)!.openFrom}:00 to {st.setup.get(site)!.openTo}:00{isClientSite(site) ? ' · a client’s own site' : ''}
              </span>
            )}
          </div>
          {view && (
            <div className="scroll-x mt-2 max-w-full">
              <table className="border-separate border-spacing-0.5" aria-label="Day at the docks">
                <thead>
                  <tr className="text-muted">
                    <th className="pr-2 text-left font-medium">Dock</th>
                    {view.slots.map((s) => (
                      <th key={s} className={cx('tnum min-w-[76px] px-1 text-left font-medium', s <= now && now < s + st.setup.get(site)!.slotMin * 6e4 && 'text-ink')}>
                        {at(site, s, false)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((r) => (
                    <tr key={r.dock}>
                      <td className="pr-2 font-medium">{r.dock}</td>
                      {r.cells.map((a, i) => (
                        <td key={i} className={cx('h-[46px] rounded-[4px] border px-1.5 align-top', a ? (a.willMiss ? 'border-red/50 bg-red/10' : TONE[a.status]) : 'border-line2')}>
                          {a && (
                            <>
                              <button className="mono block text-[11.5px] hover:underline" onClick={() => ui.select(a.sid)}>
                                {a.ref}
                              </button>
                              <span className="text-[11px] text-muted">{a.willMiss ? `due ${at(site, a.eta!, false)}` : a.status === 'done' ? `waited ${hrs(a.waitH ?? 0)}` : a.status}</span>
                            </>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h2 className="mt-6 text-section font-semibold">
            To book and to move at {place(site)}
            <Def name={OTHER_DEFINITIONS.dockFit.name} text={OTHER_DEFINITIONS.dockFit.definition} />
          </h2>
          {mine.length === 0 ? (
            <p className="mt-1 text-muted">Every delivery on its way here has an appointment that fits when it is expected.</p>
          ) : (
            <>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {(
                  [
                    ['book', 'To book'],
                    ['move', 'To move'],
                    ['own-approval', 'Needs its own approval'],
                    ['all', 'All'],
                  ] as const
                ).map(([v, label]) => (
                  <button key={v} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                    {label}
                  </button>
                ))}
                <span className="ml-auto text-[12px] text-muted" data-testid="dock-queue-count">
                  {shown.length} of {mine.length} shown
                </span>
              </div>
              {!shown.length && <p className="mt-1 text-muted">Nothing in this queue at {place(site)}.</p>}
              <div className="mt-1 flex flex-wrap gap-2">
                {books.length > 0 && (
                  <Btn kind="solid" disabled={!k.canWrite} onClick={() => book(books)}>
                    Book all {books.length} proposed
                  </Btn>
                )}
                {ownMoves.length > 0 && (
                  <Btn
                    kind="line"
                    disabled={!k.canWrite}
                    onClick={async () => {
                      for (const p of ownMoves) await move(p, 'Expected later than its slot');
                    }}
                  >
                    Move {ownMoves.length} to fit the new arrival times
                  </Btn>
                )}
              </div>
              <div className="max-lg:overflow-x-auto">
              <table className="mt-2 w-full min-w-[640px] max-w-[1100px]" aria-label="Appointments to book or move">
                <tbody>
                  {shown.slice(0, 40).map((p) => (
                    <tr key={`${p.kind}:${p.sid}`} className="tnum border-b border-line2 align-middle">
                      <td className={cx('w-[70px] py-1.5 font-medium', p.kind === 'move' && 'text-amber')}>{p.kind === 'book' ? 'Book' : 'Move'}</td>
                      <td className="w-[130px] py-1.5">
                        <button className="mono hover:underline" onClick={() => ui.select(p.sid)}>
                          {p.ref}
                        </button>
                      </td>
                      <td className="py-1.5">
                        expected {at(p.site, p.eta)}
                        {p.from ? `, booked for ${at(p.site, p.from.start)} on dock ${p.from.dock}` : ''} → dock {p.dock}, {at(p.site, p.start)}
                        {p.kind === 'move' && p.clientSite && <div className="text-[12px] text-muted">A client’s own site: approve this move on its own, with the reason, and tell the site.</div>}
                      </td>
                      <td className="w-[330px] py-1.5 text-right">
                        {p.kind === 'book' ? (
                          <Btn disabled={!k.canWrite} onClick={() => book([p])}>
                            Book
                          </Btn>
                        ) : p.clientSite ? (
                          <span className="inline-flex items-center gap-1.5">
                            <input className={cx(input, 'w-[190px]')} placeholder="Reason for the site" value={reason[p.apptId!] ?? ''} onChange={(e) => setReason({ ...reason, [p.apptId!]: e.target.value })} aria-label={`Reason for moving ${p.ref}`} />
                            <Btn kind="solid" disabled={!k.canWrite || !(reason[p.apptId!] ?? '').trim()} onClick={() => move(p, reason[p.apptId!])}>
                              Approve the move
                            </Btn>
                          </span>
                        ) : (
                          <Btn disabled={!k.canWrite} onClick={() => move(p, 'Expected later than its slot')}>
                            Move
                          </Btn>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )}

          <h2 className="mt-6 text-section font-semibold">At the gate today</h2>
          {(() => {
            const today = st.appts.filter((a) => a.site === site && a.start >= dayStart(site, now) && a.start < dayStart(site, now) + D && (a.status === 'booked' || a.status === 'arrived' || a.status === 'on dock'));
            return today.length === 0 ? (
              <p className="mt-1 text-muted">No truck is due or on site.</p>
            ) : (
              <table className="mt-1 w-full max-w-[900px]" aria-label="At the gate">
                <tbody>
                  {today.map((a) => (
                    <tr key={a.id} className="tnum border-b border-line2">
                      <td className="mono w-[130px] py-1.5">{a.ref}</td>
                      <td>
                        dock {a.dock}, {at(site, a.start, false)} · {a.status}
                        {a.arrivedAt ? `, at the gate ${at(site, a.arrivedAt, false)}` : ''}
                      </td>
                      <td className="text-right">
                        <Btn disabled={!k.canWrite} onClick={() => gate(a)}>
                          {a.status === 'booked' ? 'Record arrival' : a.status === 'arrived' ? 'Record start on the dock' : 'Record release'}
                        </Btn>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          })()}

          <h2 className="mt-6 text-section font-semibold">
            Waiting and detention, last 30 days
            <Def name={OTHER_DEFINITIONS.dockWaiting.name} text={OTHER_DEFINITIONS.dockWaiting.definition} />
          </h2>
          <div className="max-lg:overflow-x-auto">
          <table className="mt-1 w-full max-w-[1100px]" aria-label="Waiting and detention by site">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">Site</th>
                <th className="text-right font-medium">Trucks handled</th>
                <th className="text-right font-medium">On time for the slot</th>
                <th className="text-right font-medium">Median wait</th>
                <th className="text-right font-medium">
                  Detention
                  <Def name={OTHER_DEFINITIONS.dockDetention.name} text={OTHER_DEFINITIONS.dockDetention.definition} />
                </th>
                <th className="text-right font-medium">Missed</th>
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => {
                const x = s === site && stats ? stats : siteStats(st, s, now - 30 * D, now + D);
                return (
                  <tr key={s} className={cx('tnum border-b border-line2', s === site && 'bg-sel/40')}>
                    <td className="py-1.5">
                      <button className="hover:underline" onClick={() => setSite(s)}>
                        {place(s)}
                      </button>
                    </td>
                    <td className="text-right">{x.handled}</td>
                    <td className="text-right">{x.onTime.value == null ? '—' : `${pct(x.onTime.value)} (${pct(x.onTime.lo)} to ${pct(x.onTime.hi)})`}</td>
                    <td className="text-right">{x.wait ? `${hrs(x.wait.value)} (${hrs(x.wait.lo)} to ${hrs(x.wait.hi)})` : '—'}</td>
                    <td className={cx('text-right', x.detentionH > 0 && 'text-amber')}>{x.detained ? `${x.detentionH} h on ${x.detained} truck${x.detained === 1 ? '' : 's'}` : 'none'}</td>
                    <td className="text-right">{x.missed}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          <p className="mt-1 text-[12px] text-muted">
            Measured from gate times{sim && st.hasSample ? ' (sample records here)' : ''}. On time means at the gate no later than {LATE_GRACE_MIN} minutes after the slot starts. Detention is hours on site beyond the site’s free time; what an hour costs is in the carrier’s contract.
          </p>
          </div>
        </>
      )}

      <h2 className="mt-6 text-section font-semibold">Set up a site’s docks</h2>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <select className={input} value={form.site} onChange={(e) => setForm({ ...form, site: e.target.value })} aria-label="Site to set up">
          <option value="">Site…</option>
          {LOCATIONS.filter((l) => l.kind === 'dc' || l.kind === 'plant' || l.kind === 'customer').map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          <input className={cx(input, 'w-[56px]')} inputMode="numeric" value={form.docks} onChange={(e) => setForm({ ...form, docks: e.target.value })} aria-label="Docks" /> docks
        </label>
        <select className={input} value={form.slotMin} onChange={(e) => setForm({ ...form, slotMin: e.target.value })} aria-label="Slot length">
          <option value="30">30-minute slots</option>
          <option value="60">60-minute slots</option>
          <option value="120">2-hour slots</option>
        </select>
        <label className="flex items-center gap-1">
          open <input className={cx(input, 'w-[52px]')} inputMode="numeric" value={form.openFrom} onChange={(e) => setForm({ ...form, openFrom: e.target.value })} aria-label="Opens at hour" /> to
          <input className={cx(input, 'w-[52px]')} inputMode="numeric" value={form.openTo} onChange={(e) => setForm({ ...form, openTo: e.target.value })} aria-label="Closes at hour" /> h
        </label>
        <label className="flex items-center gap-1">
          <input className={cx(input, 'w-[52px]')} inputMode="decimal" value={form.freeH} onChange={(e) => setForm({ ...form, freeH: e.target.value })} aria-label="Free hours" /> free hours
        </label>
        <Btn kind="line" disabled={!k.canWrite} onClick={saveSetup}>
          Save
        </Btn>
      </div>
      </div>
    </div>
  );
}
