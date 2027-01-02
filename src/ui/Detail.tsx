import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { shownText } from '@/kernel/privacy';
import { useKernel } from '@/kernel/kernel';
import { needsEway } from '@/kernel/eway';
import { EwayRecord } from './EwayForm';
import { askedPassport, onPassportAsked } from '@/kernel/passportlink';
import { ShipmentLines } from './Stock';
import { PromiseDates } from './PromiseDates';
import { VerifyHistory } from './Integrity';
import { Documents } from './Documents';
const ItemCustody = lazy(() => import('./ItemCustody'));
const Pieces = lazy(() => import('./Pieces'));
// cargo insurance (#514): practice only until a licensed partner is set up
const CargoInsurance = lazy(() => import('./CargoInsurance'));
import { ShipmentInstructions } from './Instructions';
import { DriverPod } from './DriverPod';
import { ShipmentSensors } from './Sensors';
import { project, predictedAt } from '@/kernel/projector';
import { COVERAGE, rangeFor } from '@/kernel/conformal';
import { useArrival } from './useArrival';
import { deriveExceptions } from '@/kernel/rules';
import { CLIENT, LOC, MILESTONE_LABEL, PARTY, STD_CODE, MODE_LABEL } from '@/kernel/ref';
import type { DisruptionKind, KernelEvent, ShipmentState } from '@/kernel/types';
import { Btn, cx, ModeIcon, Sev, SlaClock, Status, Waiting } from './bits';
import { REF_NAMES } from '@/kernel/work';
import { abs, absAt, dur, rel, signedH } from './format';
import { ExcActions } from './ExcActions';
import { LeadCardOn } from './LeadDesk';
import { useDraft, useGone } from './drafts';
import { profileLabel } from '@/kernel/lanes';
import { zonedToUtc } from '@/kernel/intake';
import { isLate } from '@/kernel/sla';
import { fmtKg, isSourced, legParts, partsText, shipmentCo2 } from '@/kernel/carbon';
import { SEA_SOURCE_LABEL } from '@/kernel/searoutes';
import { NotesPanel } from './Notes';
import { TrackingLink } from './TrackingLink';
import { bandsFor } from '@/kernel/tracklink';
import { primaryMode } from '@/kernel/analytics';
import { Journey, type JourneyTarget } from './Journey';
import { milestoneShape } from './journeyshapes';
import { DOT_SHAPE } from './markshape';
import { JourneyScene } from './JourneyScene';
import { SeeAsItWas, ThenAndNow } from './TimeMachine';

export function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const k = useKernel();
  const live = k.shipments.get(id)!;
  const [asOf, setAsOf] = useState<number | null>(null);
  const [tab, setTab] = useState<'timeline' | 'events' | 'documents' | 'pieces'>('timeline');
  // a passport link or code opens the Documents tab, where the file is prepared (#1037)
  const passport = useSyncExternalStore(onPassportAsked, askedPassport);
  useEffect(() => {
    if (passport?.shipmentId !== id) return;
    setAsOf(null);
    setTab('documents');
  }, [passport, id]);

  const view = useMemo(() => {
    if (asOf == null) return { s: live, exc: k.exceptions.filter((x) => x.shipmentId === id) };
    const evs = k.events.filter((e) => e.shipmentId === id);
    const m = project(evs, k.now, asOf);
    const s = m.get(id) ?? live;
    return { s, exc: deriveExceptions(m, evs, k.now, asOf) };
  }, [asOf, live, k.events, k.exceptions, k.now, id]);
  const s = view.s;
  // an exception that clears while someone is writing about it stays listed, with their text (#1164)
  const gone = useGone(k, id, asOf == null ? view.exc : k.exceptions.filter((x) => x.shipmentId === id));
  const excs = asOf == null && gone.length ? [...view.exc, ...gone] : view.exc;
  const { cal, errs } = useArrival();
  // when the log first held each delivery, so a replay learns only from those already known
  const knownAt = useCallback((sid: string) => { const d = k.shipments.get(sid) ?? k.archived.get(sid); return d?.legs[d.legs.length - 1].milestones.slice(-1)[0]?.actRecordedAt ?? Infinity; }, [k.shipments, k.archived]);
  const arrival = asOf == null ? rangeFor(s, cal, k.now) : null;
  const t0 = live.createdAt;
  const t1 = k.now;
  const body = useRef<HTMLDivElement>(null);
  const [goTo, setGoTo] = useState<string | null>(null);
  const openMark = (t: JourneyTarget) => {
    if (t.kind === 'step') setTab('timeline');
    if (t.kind === 'document') setTab('documents');
    setGoTo(t.kind === 'step' ? `step-${t.key}` : t.kind === 'document' ? `doc-${t.id}` : t.kind === 'exception' ? `exc-${t.id}` : 'shipment-readings');
  };
  useEffect(() => {
    if (!goTo) return;
    setGoTo(null);
    const el = [...(body.current?.querySelectorAll<HTMLElement>('[id]') ?? [])].find((x) => x.id === goTo);
    if (!el) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
    el.animate?.([{ backgroundColor: 'var(--aibg)' }, { backgroundColor: 'transparent' }], { duration: still ? 1 : 1600, easing: 'ease-in' });
  }, [goTo]);

  return (
    <aside data-testid="shipment-drawer" className="fixed inset-0 z-40 flex flex-col border-l border-line bg-panel md:left-auto md:w-[600px] md:shadow-xl lg:static lg:z-auto lg:w-[min(600px,48vw)] lg:shrink-0 lg:shadow-none" aria-label={`Shipment ${s.plan.ref}`}>
      <div className="flex items-start gap-3 border-b border-line px-4 pb-3 pt-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="mono whitespace-nowrap text-[15px] font-semibold">{s.plan.ref}</span>
            <Status s={s.status} />
            {s.plan.sim && <span className="rounded-[3px] bg-sel px-1.5 text-[11px] text-muted">simulated</span>}
          </div>
          <div className="mt-0.5 truncate text-muted">
            {CLIENT[s.plan.clientId]?.name} · {LOC[s.plan.origin]?.name} → {LOC[s.plan.destination]?.name} · {s.plan.incoterm} · {s.plan.pieces} pcs · {s.plan.weightKg.toLocaleString('en-IN')} kg
          </div>
        </div>
        {k.canWrite && (
          <button
            onClick={() => k.setWatch(s.id, !k.watching.has(s.id))}
            aria-pressed={k.watching.has(s.id)}
            title={k.watching.has(s.id) ? 'Stop watching: takes it off My work' : 'Watch: keeps this shipment on My work'}
            className={cx('h-7 shrink-0 rounded-[4px] border px-2 text-[12.5px] font-medium', k.watching.has(s.id) ? 'border-transparent bg-aibg text-ai' : 'border-line bg-raise hover:bg-hover')}
          >
            {k.watching.has(s.id) ? 'Watching' : 'Watch'}
          </button>
        )}
        <button onClick={onClose} className="rounded-[4px] px-2 py-1 text-muted hover:bg-hover hover:text-ink" aria-label="Close (Esc)" title="Close (Esc)">
          ✕
        </button>
      </div>

      <div className="grid grid-cols-3 border-b border-line">
        <div className="border-r border-line px-4 py-2">
          <div className="text-[11.5px] text-muted">Planned delivery</div>
          <div className="tnum font-medium">{abs(s.plannedEta)}</div>
        </div>
        <div className="border-r border-line px-4 py-2">
          <div className="text-[11.5px] text-muted">{s.actualDelivery ? 'Delivered' : 'Predicted delivery'}</div>
          <div className="tnum font-medium">{abs(s.predictedEta)}</div>
          {arrival && (
            <div className="tnum text-[11px] text-muted" title={`An ${Math.round(COVERAGE * 100)}% range from the OS's own past errors for ${arrival.band.from === 'bucket' ? 'this mode this far ahead' : 'this mode'} (${arrival.band.n} past predictions). Held-out coverage is shown in Analytics, Prediction quality.`} data-testid="arrival-range">
              {Math.round(COVERAGE * 100)}% range: {abs(arrival.lo)} to {abs(arrival.hi)}
            </div>
          )}
        </div>
        <div className="px-4 py-2">
          <div className="text-[11.5px] text-muted">Drift</div>
          <div className={cx('tnum font-semibold', isLate(s) ? 'text-amber' : 'text-ok')}>{signedH(s.driftH)}</div>
        </div>
      </div>

      {/* keyed: a form half filled in on one shipment must not still be there on the next (#1164) */}
      <div key={k.workspace + id} ref={body} className="scroll-y min-h-0 flex-1">
        <JourneyScene s={s} now={asOf ?? k.now} live={asOf == null} exceptions={view.exc} errs={errs} knownAt={knownAt} />
        <Journey key={id} s={s} now={asOf ?? k.now} live={asOf == null} exceptions={view.exc} errs={errs} knownAt={knownAt} onOpen={openMark} />
        {/* replay */}
        <div className={cx('border-y border-line px-4 py-2', asOf != null && 'bg-aibg')}>
          <div className="flex items-center gap-3">
            <label htmlFor="replay" className="whitespace-nowrap text-[12px] text-muted">
              Replay
            </label>
            <input
              id="replay"
              type="range"
              min={t0}
              max={t1}
              step={15 * 60_000}
              value={asOf ?? t1}
              onChange={(e) => {
                const v = Number(e.target.value);
                setAsOf(v >= t1 - 15 * 60_000 ? null : v);
              }}
              className="flex-1 accent-[var(--ai)]"
            />
            {asOf != null ? (
              <button className="whitespace-nowrap text-[12px] font-medium text-ai" onClick={() => setAsOf(null)}>
                Back to live
              </button>
            ) : (
              <span className="whitespace-nowrap text-[12px] text-muted">live</span>
            )}
          </div>
          {asOf != null && <div className="mt-1 text-[12px] text-ai">Showing what was known at {abs(asOf)} ({rel(asOf, k.now)}). Every view below is rebuilt from the event log as of then.</div>}
          {asOf != null && (
            <div className="mt-2 space-y-1.5" data-testid="then-and-now">
              <ThenAndNow shipmentId={id} at={asOf} />
              <div className="text-[12px] text-ai">
                <SeeAsItWas at={asOf} label="See every screen as it was then" />
              </div>
            </div>
          )}
        </div>

        <div className="sticky top-0 z-10 flex gap-1 border-b border-line bg-panel px-3 pt-1.5">
          {(['timeline', 'documents', 'pieces', 'events'] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={cx('-mb-px border-b-2 px-2 pb-1.5 text-[12.5px] capitalize', tab === t ? 'border-ink font-medium' : 'border-transparent text-muted hover:text-ink')}>
              {t === 'events' ? `Event log (${s.events.length})` : t === 'documents' ? `Documents${(k.docs.get(s.id)?.length ?? 0) ? ` (${k.docs.get(s.id)!.length})` : ''}` : t === 'pieces' ? 'Pieces' : 'Timeline'}
            </button>
          ))}
        </div>
        {excs.length > 0 && (
          <section className="border-b border-line px-4 py-3">
            <h3 className="mb-2 text-[12.5px] font-semibold">Exceptions</h3>
            <ul className="space-y-3">
              {excs.map((x) => (
                <li key={x.id} id={`exc-${x.id}`} className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <Sev s={x.severity} />
                    <span className="flex-1 font-medium">{x.title}</span>
                    <span className="text-[12px]">
                      <SlaClock x={x} now={asOf ?? k.now} />
                    </span>
                  </div>
                  <div className="text-[12.5px] text-muted">{x.detail}</div>
                  <div className="text-[12px] text-muted">
                    <SeeAsItWas at={x.openedAt} label="See it as it was when raised" />
                  </div>
                  {gone.includes(x) && (
                    <p role="status" className="text-[12.5px] text-amber">
                      This exception has cleared. It stays here, with what you wrote, while this shipment is open.
                    </p>
                  )}
                  {asOf == null && <LeadCardOn x={x} />}
                  {asOf == null && <ExcActions x={x} />}
                </li>
              ))}
            </ul>
          </section>
        )}
        <ShipmentInstructions s={s} canWrite={asOf == null && k.canWrite} asOf={asOf} />
        {tab === 'timeline' ? <Timeline s={s} now={asOf ?? k.now} canRecord={asOf == null && k.canWrite} /> : tab === 'documents' ? <Documents s={live} canWrite={asOf == null && k.canWrite} /> : tab === 'pieces' ? <Suspense fallback={<Waiting className="text-[12.5px]">Loading…</Waiting>}><Pieces s={live} canWrite={asOf == null && k.canWrite} /></Suspense> : (<>{asOf == null && <VerifyHistory s={live} />}<EventLog events={s.events} /></>)}
        {asOf == null && <PromiseDates s={s} />}
        {asOf == null && k.trackingLinks && k.workspace === 'live' && k.canWrite && !s.plan.sim && (
          <section className="border-t border-line px-4 py-3">
            <TrackingLink api={k.trackingLinks} shipmentId={s.id} bands={bandsFor(cal, primaryMode(s))} deliveredAt={s.actualDelivery ?? undefined} now={k.now} />
          </section>
        )}
        <DriverPod s={s} live={asOf == null} />
        <div id="shipment-readings">
          <ShipmentSensors s={s} live={asOf == null} now={asOf ?? k.now} />
        </div>
        <ShipmentLines s={s} canWrite={asOf == null && k.canWrite} />
        {asOf == null && (
          <Suspense fallback={null}>
            <CargoInsurance s={live} />
          </Suspense>
        )}
        {asOf == null && tab === 'documents' && (
          <Suspense fallback={<p className="px-4 py-2 text-muted">Loading item records…</p>}>
            <ItemCustody key={k.workspace + s.id} shipment={s} />
          </Suspense>
        )}
        {asOf == null && (
          <section className="border-t border-line px-4 py-3">
            <NotesPanel target={{ kind: 'shipment', id: s.id }} />
          </section>
        )}
        <section className="border-t border-line px-4 py-3">
          <h3 className="mb-1.5 text-[12.5px] font-semibold">References</h3>
          <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[12.5px]">
            {Object.entries(s.plan.refs).map(([a, b]) => (
              <div key={a} className="contents">
                <dt className="text-muted">{a}</dt>
                <dd className="mono">{b}</dd>
              </div>
            ))}
            <dt className="text-muted">Lane</dt>
            <dd>{profileLabel(s.plan.sim?.profile)}</dd>
          </dl>
          {asOf == null && k.canWrite && !s.plan.sim && <AddRef id={s.id} />}
        </section>
        {s.plan.sim && asOf == null && k.canWrite && !s.actualDelivery && <Inject s={live} />}
      </div>
    </aside>
  );
}

function Timeline({ s, now, canRecord }: { s: ShipmentState; now: number; canRecord: boolean }) {
  const k = useKernel();
  const draft = useDraft<{ rec: string; val: string; pod: boolean }>(k, { kind: 'shipment', id: s.id }, 'milestone');
  const { rec, val, pod } = draft.value ?? { rec: null, val: '', pod: true };
  const busy = draft.saving;
  const co2 = useMemo(() => shipmentCo2(s), [s, k.events]);
  const localInput = (t: number, tz: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  };
  return (
    <div className="px-4 py-3">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-2 rounded-[4px] border border-line bg-panel px-3 py-1.5 text-[12.5px]" title="Tonne-km x well-to-wheel intensity per leg, plus hub handling. Current estimates.">
        <span className="text-muted">{co2.measuredKg > 0 ? 'Carbon' : 'Carbon estimate'}</span>
        <span className="tnum font-semibold">{co2.measuredKg > 0 ? partsText(co2) : fmtKg(co2.estimatedKg)} CO2e</span>
        <span className="tnum text-muted">
          · {co2.tkm.toLocaleString('en-IN')} tonne-km · {co2.intensity} g per tonne-km
        </span>
      </div>
      {s.legs.map((l) => {
        const p = PARTY[l.partyId];
        const lc = co2.legs.find((x) => x.seq === l.seq);
        const det = Object.entries(l.details).filter(([kk, v]) => v !== undefined && kk !== 'ewayExpiresAt');
        const ewayExp = typeof l.details.ewayExpiresAt === 'number' ? l.details.ewayExpiresAt : null;
        return (
          <section key={l.seq} className="mb-4 last:mb-0">
            <div className="flex items-center gap-2">
              <span className={cx('flex h-6 w-6 items-center justify-center rounded-[4px]', l.status === 'done' ? 'bg-okbg text-ok' : l.status === 'active' ? 'bg-ink text-bg' : 'bg-sel text-muted')}>
                <ModeIcon m={l.mode} />
              </span>
              <span className="font-semibold">
                Leg {l.seq} · {MODE_LABEL[l.mode]} {l.mode === 'warehouse' ? `at ${LOC[l.from]?.name}` : `${LOC[l.from]?.name} → ${LOC[l.to]?.name}`}
              </span>
            </div>
            <div className="ml-8 mt-0.5 text-[12px] text-muted">
              {p?.name} <span className="text-faint">· feed: {p?.feed}</span>
              {lc && lc.kg > 0 && (
                <span className="tnum">
                  {' '}
                  · {isSourced(lc) ? partsText(legParts(lc)) : fmtKg(lc.kg)} CO2e{lc.km ? ` over ${lc.km.toLocaleString('en-IN')} km` : ''}{lc.seaSource ? ` (${SEA_SOURCE_LABEL[lc.seaSource]})` : ''}
                </span>
              )}
              {lc?.factor && <div>{isSourced(lc) ? 'Measured' : 'Estimated'} · {lc.factor.grams.toLocaleString('en-IN', { maximumFractionDigits: 6 })} g CO2e per tonne-km · {lc.factor.label}</div>}
              {det.length > 0 && (
                <span className="mono">
                  {' '}
                  · {det.map(([a, b]) => `${a} ${b}`).join(' · ')}
                </span>
              )}
              {ewayExp && (
                <span className={cx(now > ewayExp && l.status !== 'done' ? 'text-red' : '')}>
                  {' '}
                  · e-way valid to {abs(ewayExp)}
                </span>
              )}
            </div>
            {canRecord && needsEway(l) && l.status !== 'done' && (
              <div className="ml-8 mt-1">
                <EwayRecord s={s} leg={l} />
              </div>
            )}
            <table className="phone-cards mt-1.5 w-full text-[12.5px] sm:ml-8 sm:w-[calc(100%-2rem)]">
              <thead>
                <tr className="text-left text-[11px] text-muted">
                  <th className="pb-1 font-medium">Milestone</th>
                  <th className="pb-1 font-medium">Planned</th>
                  <th className="pb-1 font-medium">Estimated</th>
                  <th className="pb-1 font-medium">Actual</th>
                  <th className="pb-1 text-right font-medium">Δ</th>
                </tr>
              </thead>
              <tbody>
                {l.milestones.map((m) => {
                  const ref = m.act ?? m.est;
                  const delta = ref != null ? (ref - m.plannedAt) / 3600_000 : null;
                  const overdue = m.act == null && now > predictedAt(s, m);
                  const std = STD_CODE[l.mode]?.[m.code];
                  const key = `${l.seq}:${m.code}`;
                  const tz = LOC[m.locationId]?.tz ?? 'Asia/Kolkata';
                  if (rec === key)
                    return (
                      <tr key={m.code} className="border-t border-line2 bg-aibg">
                        <td colSpan={5} className="py-1.5">
                          <form
                            className="flex flex-wrap items-center gap-2"
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const mm = val.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/);
                              if (!mm) return;
                              const at = zonedToUtc(+mm[1], +mm[2], +mm[3], +mm[4], +mm[5], tz);
                              await draft.save(() => k.recordMilestone(s.id, l.seq, m.code, at, m.locationId, m.code === 'DELIVERED' ? pod : undefined));
                            }}
                          >
                            <span className="font-medium">{MILESTONE_LABEL[m.code]}</span>
                            <input type="datetime-local" value={val} max={localInput(Date.now(), tz)} onChange={(e) => draft.set({ rec: key, val: e.target.value, pod })} className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px]" aria-label="When it happened" required />
                            <span className="text-[11.5px] text-muted">{LOC[m.locationId]?.name} local time</span>
                            {m.code === 'DELIVERED' && (
                              <label className="flex items-center gap-1 text-[12px]">
                                <input type="checkbox" checked={pod} onChange={(e) => draft.set({ rec: key, val, pod: e.target.checked })} /> POD received
                              </label>
                            )}
                            <Btn kind="solid" type="submit" disabled={busy}>
                              Record actual
                            </Btn>
                            <Btn onClick={() => draft.set(null)}>Cancel</Btn>
                          </form>
                        </td>
                      </tr>
                    );
                  return (
                    <tr key={m.code} id={`step-${key}`} className="group border-t border-line2 align-top">
                      <td data-label="Milestone" className="py-1 pr-2">
                        <span aria-hidden className={cx('mr-1.5 inline-block h-2 w-2 rounded-full', m.act != null ? 'bg-ok' : overdue ? 'bg-red' : m.est != null ? 'bg-amber' : 'border border-faint', DOT_SHAPE[milestoneShape(m.act != null, overdue)])} />
                        <span title={std ? `Standard code: ${std}` : undefined}>{MILESTONE_LABEL[m.code]}</span>
                        {m.code === 'DELIVERED' && m.act != null && <span className={cx('ml-1 text-[11px]', s.podUploaded ? 'text-ok' : 'text-amber')}>{s.podUploaded ? 'POD' : 'no POD'}</span>}
                      </td>
                      <td data-label="Planned" className="tnum whitespace-nowrap py-1 pr-2 text-muted" title={absAt(m.plannedAt, m.locationId)}>
                        {abs(m.plannedAt)}
                      </td>
                      <td data-label="Estimated" className="tnum whitespace-nowrap py-1 pr-2 text-amber" title={m.est ? absAt(m.est, m.locationId) : undefined}>
                        {m.est != null && m.act == null ? abs(m.est) : ''}
                      </td>
                      <td data-label="Actual" className="tnum whitespace-nowrap py-1 pr-2" title={m.act ? absAt(m.act, m.locationId) : undefined}>
                        {m.act != null ? abs(m.act) : overdue ? <span className="text-red">overdue</span> : <span className="text-faint">~{abs(predictedAt(s, m))}</span>}
                        {m.act == null && canRecord && predictedAt(s, m) < now + 6 * 3600_000 && (
                          <button
                            className="ml-1.5 rounded-[3px] px-1 text-[11px] text-ai hover:bg-aibg"
                            onClick={() => draft.set({ rec: key, val: localInput(Math.min(Date.now(), predictedAt(s, m)), tz), pod: true })}
                          >
                            Record
                          </button>
                        )}
                      </td>
                      <td data-label="Δ" className={cx('tnum whitespace-nowrap py-1 text-right', delta == null ? '' : delta > 3 ? 'text-amber' : delta < -1 ? 'text-ok' : 'text-muted')}>{delta == null ? '' : signedH(delta)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
      {s.position && <div className="ml-8 mt-1 text-[12px] text-muted">Last GPS position {s.position.lat.toFixed(2)}, {s.position.lon.toFixed(2)} · {rel(s.position.at, now)}</div>}
    </div>
  );
}

function describe(e: KernelEvent): string {
  switch (e.type) {
    case 'SHIPMENT_CREATED':
      return `Shipment created with ${e.plan.legs.length} legs`;
    case 'MILESTONE':
      return `${e.classifier === 'EST' ? 'Estimate: ' : ''}${MILESTONE_LABEL[e.code]} · leg ${e.legSeq} · ${LOC[e.locationId]?.name ?? e.locationId} · ${abs(e.at)}${e.note ? ` — ${e.note}` : ''}`;
    case 'PLAYBOOK_STEP':
      return `Playbook step ${e.step + 1} ${e.done ? 'done' : 'unticked'}`;
    case 'CLIENT_NOTICE_APPROVED':
      return `Client ${e.kind === 'weekly' ? 'weekly summary' : 'delay notice'} approved: “${e.subject}”`;
    case 'CLIENT_NOTICE_SKIPPED':
      return `Client delay notice skipped${e.note ? `: ${e.note}` : ''}`;
    case 'DOC_ATTACHED':
      return `Document attached: ${e.doc.name}`;
    case 'DOC_MISMATCH_DECIDED':
      return `Document difference settled: ${e.field}, the ${e.right} is right`;
    case 'CHAIN_SEALED':
      return `History sealed: ${e.seal.count} events, chain head ${e.seal.head.slice(0, 12)}…`;
    case 'POD_UPLOADED':
      return 'Proof of delivery received';
    case 'POD_CAPTURED':
      if (e.stage === 'pickup') return `Pickup photo and signature from the driver, handed over by ${shownText(e.signedBy)} · leg ${e.legSeq}${e.milestone === 'queued' ? ' · pickup time waiting in the intake queue' : ''}`;
      return `Delivery photo and signature from the driver, signed by ${shownText(e.signedBy)} · leg ${e.legSeq}${e.milestone === 'queued' ? ' · delivery time waiting in the intake queue' : ''}`;
    case 'CONTAINER_RETURNED':
      return 'Empty container returned';
    case 'CONTAINER_RELEASED':
      return `Container released for collection${e.ref ? `, reference ${e.ref}` : ''} · leg ${e.legSeq}`;
    case 'EWAY_BILL_SET':
      return `E-way bill ${e.number} valid until ${abs(e.validUntil)} · leg ${e.legSeq} · seen in: ${e.basis}`;
    case 'SHIPMENT_REF_SET':
      return e.value.trim() ? `Reference ${e.key} set to ${e.value.trim()}` : `Reference ${e.key} removed`;
    case 'DISRUPTION':
      return `${e.note} (+${e.hours}h on leg ${e.legSeq})`;
    case 'EXC_ACK':
      return 'Exception acknowledged';
    case 'EXC_ASSIGN':
      return 'Exception assigned';
    case 'EXC_COMMENT':
      return `Comment: ${e.text}`;
    case 'AI_DRAFT':
      return `Escalation drafted with AI and approved: “${e.subject}”${e.gmailDraftId ? ' · saved to Gmail drafts' : ''}`;
    case 'EXC_RESOLVE':
      return `Exception resolved (${e.reason.toLowerCase().replace(/_/g, ' ')})`;
    default:
      return e.type.toLowerCase().replace(/_/g, ' ');
  }
}

function EventLog({ events }: { events: KernelEvent[] }) {
  const k = useKernel();
  const list = [...events].sort((a, b) => b.recordedAt - a.recordedAt);
  return (
    <ul className="px-4 py-2">
      {list.map((e) => (
        <li key={e.id} className="grid grid-cols-[108px_minmax(0,1fr)] gap-3 border-b border-line2 py-1.5 text-[12.5px]">
          <span className="tnum text-muted" title={`Occurred ${abs(e.occurredAt)} · recorded ${abs(e.recordedAt)}`}>
            {abs(e.recordedAt)}
          </span>
          <span>
            {describe(e)}
            <span className="ml-1.5 text-[11px] text-faint">
              {e.source} · {k.nameOf(e.actor)}
              {e.type === 'MILESTONE' && e.recordedAt - e.occurredAt > 30 * 60_000 ? ` · reported ${dur(e.recordedAt - e.occurredAt)} late` : ''}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function AddRef({ id }: { id: string }) {
  const k = useKernel();
  const draft = useDraft<{ key: string; value: string }>(k, { kind: 'shipment', id }, 'reference');
  const { key, value } = draft.value ?? { key: 'MBL', value: '' };
  const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
  return (
    <form
      className="mt-2 flex flex-wrap items-center gap-1.5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!value.trim()) return;
        await draft.save(() => k.setShipmentRef(id, key, value));
      }}
    >
      <select className={field} value={key} onChange={(e) => draft.set({ key: e.target.value, value })} aria-label="Reference type">
        {REF_NAMES.map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
      <input className={cx(field, 'mono w-44')} value={value} readOnly={draft.saving} onChange={(e) => draft.set({ key, value: e.target.value })} placeholder="Add or correct a reference" aria-label="Reference number" />
      <Btn kind="line" type="submit" disabled={!value.trim()}>
        Save
      </Btn>
    </form>
  );
}

function Inject({ s }: { s: ShipmentState }) {
  const k = useKernel();
  const leg = s.legs.find((l) => l.seq === s.currentLeg)!;
  const options: { kind: DisruptionKind; label: string; hours: number }[] =
    leg.mode === 'ocean'
      ? [
          { kind: 'PORT_CONGESTION', label: 'Port congestion +72h', hours: 72 },
          { kind: 'CUSTOMS_HOLD', label: 'Customs hold +60h', hours: 60 },
          { kind: 'WEATHER', label: 'Weather +36h', hours: 36 },
        ]
      : leg.mode === 'air'
        ? [
            { kind: 'MISSED_CONNECTION', label: 'Missed connection +24h', hours: 24 },
            { kind: 'CUSTOMS_HOLD', label: 'Customs hold +30h', hours: 30 },
          ]
        : leg.mode === 'road'
          ? [
              { kind: 'BREAKDOWN', label: 'Breakdown +12h', hours: 12 },
              { kind: 'WEATHER', label: 'Monsoon closure +20h', hours: 20 },
            ]
          : [{ kind: 'WEATHER', label: 'Dock backlog +24h', hours: 24 }];
  const [busy, setBusy] = useState(false);
  return (
    <section className="border-t border-line bg-bg px-4 py-3">
      <h3 className="text-[12.5px] font-semibold">Simulator: inject a disruption on leg {leg.seq}</h3>
      <p className="mb-2 mt-0.5 text-[12px] text-muted">Writes a disruption event. The carrier's revised estimate and the late milestones follow on the next simulator tick.</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <Btn
            key={o.kind + o.hours}
            kind="line"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await k.simInject(s.id, o.kind, o.hours);
              } finally {
                setBusy(false);
              }
            }}
          >
            {o.label}
          </Btn>
        ))}
      </div>
    </section>
  );
}
