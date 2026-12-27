// Orders → One plan (#1386): loads, routes, carriers and dates for every open order chosen together, beside the plan
// made step by step. Reads kernel/oneplan.ts; the solver runs in a background worker. Nothing is written until a person
// approves a load: it becomes a load like any other, and the carriers the plan chose are asked. Sandbox only for now.
// Costs are internal.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC, PARTY } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { runTask, watchTask } from '@/kernel/workers';
import { changeJob, changesSince, heldOf, STAY_INR, type Moves } from '@/kernel/planchange';
import { SOLVER } from '@/kernel/optimise';
import { agreedKey, legOffers } from '@/kernel/agreed';
import { laneById } from '@/kernel/lanes';
import { fmtKg } from '@/kernel/carbon';
import { buildBook, figuresOf, HORIZON_D, PLAN_SECONDS, planInput, type Built, type NoRateOrders, type OnePlan, type PlanFigures, type PlanInput, type PlanLoad } from '@/kernel/oneplan';
import { wishesFor, type Answer, type Base } from '@/kernel/planwhy';
import { projectWishes } from '@/kernel/planwhyevents';
import { practiceBook, practiceLanes, practiceStores } from '@/kernel/oneplanpractice';
import { newBatchSeed } from '@/kernel/sim';
import { useTwinModel } from './twinModel';
import { PlanWhy, WishList } from './PlanWhy';
import { Btn, cx, Empty, Intro, PageHead, SectionHead, Waiting } from './bits';
import { Def } from './Explore';
import { useAgreed } from './useAgreed';
import { abs } from './format';

const H = 36e5;
const D = 864e5;
export const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pct1 = (v: number) => `${(Math.round(v * 1000) / 10).toFixed(1)}%`;
const name = (id: string) => PARTY[id]?.name ?? id;
const place = (id: string) => LOC[id]?.name ?? id;
const field = 'h-7 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body';

/** A plan and what it was worked out from, kept while the page is open so that another tab does not lose it. */
export interface Kept {
  input: PlanInput;
  built: Built;
  plan: OnePlan;
  at: number;
  /** loads approved from it, by the plan's load key */
  done: Map<string, string>;
  /** planned again around a change to the one before: what that moved */
  moves?: Moves;
}
type Approved = (key: string, loadId: string) => void;
let kept: { workspace: string; k: Kept } | null = null;
export const loadKey = (l: PlanLoad) => [...l.orderIds].sort().join(',');

/** The step-by-step figures and the one plan's, side by side. */
function Compare({ a, b, agreed }: { a: PlanFigures; b: PlanFigures; agreed: boolean }) {
  const rows: [string, (f: PlanFigures) => number, (v: number) => string, string?][] = [
    [agreed ? 'Freight' : 'Freight, at sample rates', (f) => f.freightInr, inr],
    ['If a carrier turns it down (expected)', (f) => f.refusalInr, inr],
    ['Arriving late (expected)', (f) => f.latenessInr, inr],
    ['Minimum commitments missed', (f) => f.shortfallInr, inr],
    ['Total', (f) => f.totalInr, inr, 'font-semibold'],
    ['Late orders (expected)', (f) => f.lateOrders, (v) => v.toFixed(1)],
    ['CO2e (estimate)', (f) => f.co2Kg, fmtKg],
    ['Loads', (f) => f.loads, String],
  ];
  return (
    <div className="scroll-x">
      <table className="tnum w-full min-w-[460px] max-w-[760px] text-body" aria-label="One plan against step by step">
        <thead>
          <tr className="text-left text-small text-muted">
            <th className="py-1 font-medium" />
            <th className="px-2 text-right font-medium">Step by step</th>
            <th className="px-2 text-right font-medium">One plan</th>
            <th className="pl-2 text-right font-medium">Difference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, f, show, cls]) => {
            const d = f(b) - f(a);
            const s = show(Math.abs(d));
            return (
              <tr key={label} className={cx('border-t border-line2', cls)}>
                <td className="py-1 pr-2">{label}</td>
                <td className="px-2 text-right">{show(f(a))}</td>
                <td className="px-2 text-right">{show(f(b))}</td>
                <td className="pl-2 text-right">{s === show(0) ? 'same' : `${s} ${d > 0 ? 'more' : label.startsWith('L') ? 'fewer' : 'less'}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function OnePlanView({ onOpenLoad }: { onOpenLoad: (id: string) => void }) {
  const k = useKernel();
  const model = useTwinModel();
  const agreed = useAgreed();
  const [ready, setState] = useState<Kept | null>(kept?.workspace === k.workspace ? kept.k : null);
  // the best plan so far while the solver is still looking for a better one
  const [live, setLive] = useState<Kept | null>(null);
  const state = live ?? ready;
  const stop = useRef<(() => void) | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [later, setLater] = useState(false);
  const [carbon, setCarbon] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const keep = (x: Kept) => {
    kept = { workspace: k.workspace, k: x };
    if (alive.current) setState(x);
  };
  // two loads can be approved at once, so each is added to what is kept by then
  const approved = (key: string, id: string) => kept && keep({ ...kept.k, done: new Map([...kept.k.done, [key, id]]) });
  const open = useMemo(() => [...k.orders.values()].filter((o) => o.status === 'Open' && o.readyAt <= Date.now() + HORIZON_D * D), [k.orders]);
  /** approved loads that were cancelled since, a carrier's no say: their orders are to plan again */
  const back = useMemo(() => new Set([...(state?.done ?? [])].filter(([, id]) => k.loads.get(id)?.status === 'Cancelled').flatMap(([x]) => x.split(','))), [state, k.loads]);
  const since = useMemo(() => {
    if (!state) return null;
    const left = new Set(state.built.book.noRate?.flatMap((g) => g.orderIds) ?? []); // no agreed rate: named on their own
    const c = changesSince(state.built.book.orders.flatMap((o) => state.input.orders.find((q) => q.id === o.id) ?? []), open.filter((o) => !left.has(o.id)), new Set([...state.done.keys()].flatMap((x) => x.split(',')).filter((id) => !back.has(id))), back);
    return c.fresh.length + c.moved.length + c.gone.length ? c : null;
  }, [state, open, back]);
  const changed = !!since;
  /** a rate agreed, changed or withdrawn since the plan was worked out */
  const repriced = useMemo(() => !!state && agreedKey(state.input.agreed) !== agreedKey(agreed), [state, agreed]);

  const asked = useMemo(() => projectWishes(k.events), [k.events]);
  // a wish taken back, or a standing rule changed, since the plan was worked out
  const ruled = useMemo(() => {
    const now = new Set([...asked.wishes, ...asked.rules].map((w) => w.id));
    const was = state?.input.wishes ?? [];
    return !!state && (was.some((w) => !now.has(w.id)) || asked.rules.some((r) => !was.some((w) => w.id === r.id) && state.built.book.orders.some((o) => o.clientId === r.clientId) && !state.built.book.notes.some((n) => n.includes('standing rule'))));
  }, [asked, state]);

  const run = async () => {
    setErr('');
    setBusy('Reading the orders and trying each carrier and day in the twin…');
    await new Promise((r) => setTimeout(r, 30)); // let the words show before the reading starts
    try {
      const now = Date.now();
      const facts = planInput({ events: k.events, orders: k.orders, shipments: k.shipments, cards: k.cards, lateness: k.lateness, blocked: k.blockedCarriers, contracts: k.clientContracts, loads: k.loads }, now, model, { noLater: !later, agreed });
      const kept = wishesFor(facts, asked.wishes, asked.rules);
      let x: PlanInput = { ...facts, wishes: kept.wishes };
      let built = buildBook(x);
      if (carbon) built = buildBook((x = { ...x, co2CapKg: figuresOf(built.book, built.today).co2Kg * (1 - Number(carbon) / 100) }));
      if (alive.current) setBusy(`Planning ${built.book.orders.length} orders together…`);
      const look = async (): Promise<OnePlan> => {
        let best: OnePlan | null = null;
        const w = watchTask('onePlan', [built, {}], (p) => {
          best = p as OnePlan;
          if (!alive.current) return;
          setBusy('');
          setLive({ input: x, built, plan: best, at: now, done: new Map() });
        });
        stop.current = w.stop;
        // stopped: the best plan so far is the plan
        return w.done.catch((e) => {
          if (best) return best;
          throw e;
        });
      };
      let plan = await look();
      if (plan.none && x.wishes?.length) {
        // better a plan without the wishes than none: they can be asked again one at a time
        kept.notes.push('No plan keeps every wish and rule together now, so this one is worked out without them. Ask for them again one at a time to see what clashes.');
        built = buildBook((x = { ...x, wishes: [] }));
        plan = await look();
      }
      built.book.notes.push(...kept.notes);
      keep({ input: x, built, plan, at: now, done: new Map() });
    } catch (e) {
      if (alive.current) setErr(String((e as Error)?.message ?? e));
    } finally {
      stop.current = null;
      if (alive.current) {
        setBusy('');
        setLive(null);
      }
    }
  };
  /** plan again only what the change touches; every other load stays as it is */
  const around = async () => {
    if (!ready) return;
    setErr('');
    setBusy('Planning around what changed…');
    await new Promise((r) => setTimeout(r, 30));
    try {
      const now = Date.now();
      const facts = planInput({ events: k.events, orders: k.orders, shipments: k.shipments, cards: k.cards, lateness: k.lateness, blocked: k.blockedCarriers, contracts: k.clientContracts, loads: k.loads }, now, model, { noLater: !later, agreed });
      const rules = wishesFor(facts, asked.wishes, asked.rules);
      let x: PlanInput = { ...facts, wishes: rules.wishes };
      if (carbon) {
        const all = buildBook(x);
        x = { ...x, co2CapKg: figuresOf(all.book, all.today).co2Kg * (1 - Number(carbon) / 100) };
      }
      const job = changeJob({ book: ready.built.book, loads: ready.plan.loads.filter((l) => !ready.done.has(loadKey(l))) }, x);
      const c = await runTask('planChange', job, {});
      job.built.book.notes.push(...rules.notes);
      // the loads stay on offer in any book built from these facts, for a question about the plan say
      keep({ input: { ...x, held: heldOf(job.built.book, c.plan.loads) }, built: job.built, plan: c.plan, at: now, done: new Map(), moves: c.moves });
    } catch (e) {
      if (alive.current) setErr(String((e as Error)?.message ?? e));
    } finally {
      if (alive.current) setBusy('');
    }
  };
  const addPractice = async () => {
    setErr('');
    setBusy('Adding practice orders…');
    try {
      const now = Date.now();
      const stores = practiceStores(now);
      const locations = stores.locations.filter((l) => !LOC[l.id]);
      const lanes = [...practiceLanes(), ...stores.lanes].filter((l) => !laneById(l.id));
      if (locations.length || lanes.length) await k.importReference({ locations, lanes }, 'Practice routes for the one plan (made up)');
      const b = practiceBook(30, now, newBatchSeed(k.orders.size, 30, 0) % 100_000);
      await k.createOrders(b.orders.map(({ createdAt: _a, createdBy: _b, source: _c, status: _d, ...o }) => o), 'sim');
    } catch (e) {
      setErr(String((e as Error)?.message ?? e));
    } finally {
      setBusy('');
    }
  };
  /** take an answer as the plan: the wish is kept with who asked and why, and its loads still wait for a person */
  const change = async (a: Answer, why: string) => {
    if (!state || !a.built || !a.plan) return;
    const id = `W${Date.now().toString(36).toUpperCase()}`;
    const { kind, orderIds, value, others, want } = a.wish;
    try {
      await k.record({ type: 'PLAN_WISH_KEPT', wishId: id, clientId: state.built.book.orders.find((o) => o.id === orderIds[0])?.clientId ?? '', wish: { kind, orderIds, value, ...(others ? { others } : {}), want }, why, priceInr: Math.round(a.diff?.totalInr ?? 0) }, 'planwhy', id);
      const input = { ...state.input, wishes: [...(state.input.wishes ?? []), { ...a.wish, id }] };
      const built = buildBook({ ...input, keep: a.plan.loads.map((l) => a.built!.book.choices[l.choice].id) });
      const at = new Map(built.book.choices.map((c, i) => [c.id, i]));
      const loads = a.plan.loads.map((l) => ({ ...l, choice: at.get(a.built!.book.choices[l.choice].id)! }));
      keep({ ...state, moves: undefined, input, built, plan: { ...a.plan, loads, today: { ...a.plan.today, loads: built.today } } });
    } catch (e) {
      setErr(String((e as Error)?.message ?? e));
    }
  };
  const canPractise = k.canSimulate && k.canWrite && k.can('REF_LOCATION_SET') && k.can('REF_LANE_SET');
  if (!k.canSimulate)
    return (
      <Empty title="One plan works in the sandbox only for now">
        <p>It prices loads at sample rates, so it plans practice orders. Switch to the sandbox to try it.</p>
      </Empty>
    );
  const p = state?.plan;
  const saves = p ? p.today.figures.totalInr - p.figures.totalInr : 0;
  const practice = (
    <Btn kind="line" disabled={!canPractise || !!busy || !!live} onClick={() => void addPractice()}>
      Add 30 practice orders
    </Btn>
  );
  return (
    <div data-testid="one-plan">
      <PageHead
        title={p ? (!state.built.book.orders.length && state.built.book.noRate ? 'No order can be planned: nobody has agreed a rate' : p.method === 'step by step' ? 'Step-by-step plan: the solver did not run' : saves > 1 ? `One plan is ${inr(saves)} cheaper (${pct1(saves / p.today.figures.totalInr)})` : 'One plan finds nothing better than step by step') : open.length ? `${open.length} open orders to plan together` : 'No open orders to plan'}
        sub={
          <>
            <Intro
              more={
                <>
                  Today a load is made in steps: group the orders, choose a route and a container, rank the carriers. Here a solver chooses all of it at once, for every open order ready in the next {HORIZON_D} days. It weighs freight, the cost of arriving late, space held and minimums promised to carriers, and free dock slots. Blocked carriers, goods that may not travel together and one client a load are rules it can’t break. Clients that may share a load are on Shared loads. How late each choice may be comes from {p?.futures ?? 60} futures drawn from the network twin.
                </>
              }
            >
              Loads, routes, carriers and dates chosen together. Nothing is booked until you approve a load.
            </Intro>
            <div className="text-small text-amber">Sandbox: simulated orders and carriers. Sample rates, except where your team has agreed one with a carrier.</div>
          </>
        }
      >
        {open.length > 0 && practice}
        <Btn kind="solid" disabled={!open.length || !!busy || !!live} onClick={() => void run()}>
          {p ? 'Plan again' : 'Work out one plan'}
        </Btn>
      </PageHead>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-5 py-2 text-body">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} />
          Allow more late orders than step by step, where that is cheaper
        </label>
        <label className="flex items-center gap-1.5">
          CO2e
          <select aria-label="Carbon limit" className={field} value={carbon} onChange={(e) => setCarbon(e.target.value)}>
            <option value="">no limit</option>
            <option value="5">at least 5% less than step by step</option>
            <option value="10">at least 10% less than step by step</option>
          </select>
        </label>
      </div>
      {busy && (
        <div className="px-5 py-3">
          <Waiting>{busy}</Waiting>
        </div>
      )}
      {live && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3" data-testid="plan-live">
          <Waiting>This is the best plan so far. Still looking for a better one, for up to {PLAN_SECONDS} seconds…</Waiting>
          <Btn kind="line" onClick={() => stop.current?.()}>
            Use this plan
          </Btn>
        </div>
      )}
      {err && (
        <p role="alert" className="mx-5 mt-3 rounded-control border border-red/40 px-2.5 py-1.5 text-body text-red">
          {err}
        </p>
      )}
      {!open.length && !p && !busy && (
        <Empty title="No open orders">
          <p className="mb-3">Add practice orders to try it: 30 made-up orders, with a second route on some lanes and a few stores one truck can serve.</p>
          {practice}
        </Empty>
      )}
      <WishList {...asked} />
      {ruled && <p className="mx-5 mt-2 text-body text-amber">Wishes or rules have changed since this was worked out. Plan again to use them.</p>}
      {repriced && <p className="mx-5 mt-2 text-body text-amber">Agreed rates have changed since this was worked out. Plan again to use them.</p>}
      {state && p && <Result change={change} state={state} since={live ? null : since} around={busy ? undefined : around} hold={live ? 'Still looking for a better plan: use this one to approve its loads' : changed ? 'Orders have changed: plan the change first' : ''} approved={approved} onOpenLoad={onOpenLoad} />}
    </div>
  );
}

type Change = (a: Answer, why: string) => Promise<void>;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** What planning around a change moved, in words. */
function movedText(m: Moves, refs: Map<string, string>): string {
  const names = m.moved.slice(0, 3).map((id) => refs.get(id) ?? id).join(', ');
  return `Planned around the change${m.added.length ? `, with ${count(m.added.length, 'order')} added` : ''}. ${m.moved.length ? `${m.loads} of ${count(m.of, 'load')} changed (${names}${m.moved.length > 3 ? ` and ${m.moved.length - 3} more` : ''}); the rest are as they were.` : 'No order already in the plan moved.'} An order is moved only where that saves at least ${inr(STAY_INR)}, an assumption.`;
}
type Since = ReturnType<typeof changesSince>;
/** `hold`: why no load can be approved now; empty when it can. */
function Result({ change, state, since, around, hold, approved, onOpenLoad }: { change: Change; state: Kept; since: Since | null; around?: () => Promise<void>; hold: string; approved: Approved; onOpenLoad: (id: string) => void }) {
  const changed = !!since;
  const looking = !changed && !!hold;
  const { built, plan: p } = state;
  const b = built.book;
  const def = OTHER_DEFINITIONS.onePlanSaving;
  const gapDef = OTHER_DEFINITIONS.onePlanGap;
  const loads = useMemo(() => [...p.loads].sort((x, y) => b.choices[x.choice].start - b.choices[y.choice].start || (loadKey(x) < loadKey(y) ? -1 : 1)), [p, b]);
  const ref = new Map(b.orders.map((o) => [o.id, o.ref]));
  const base = useMemo((): Base => ({ book: b, loads: p.loads, input: state.input, approved: [...state.done.keys()].flatMap((x) => x.split(',')) }), [b, p, state]);
  const [about, setAbout] = useState<string | null>(null);
  const use: Change = async (a, why) => {
    await change(a, why);
    setAbout(null);
  };
  return (
    <div className="pb-6">
      <SectionHead
        title={
          <>
            Against planning step by step
            <Def name={def.name} text={def.definition} />
          </>
        }
        note={`${b.orders.length} orders, worked out ${abs(state.at)}`}
      />
      <div className="px-5">
        <Compare a={p.today.figures} b={p.figures} agreed={b.choices.some((c) => c.tariff)} />
        <p className="mt-2 text-small text-muted" data-testid="plan-gap">
          {p.method === 'step by step' ? (
            p.note
          ) : (
            <>
              {p.gap == null ? (
                p.note ?? (state.moves ? `Worked out in ${p.seconds.toFixed(1)} s with ${SOLVER.name}. Plan everything again to see how far it is from the best there could be.` : 'Changed as asked. Plan again to see how far it is from the best there could be.')
              ) : (
                <>
                  {p.proven ? 'Proven the best plan there is under these rules and prices' : `At most ${pct1(p.gap)} above the best plan there could be`}
                  <Def name={gapDef.name} text={gapDef.definition} />, in {Math.round(p.seconds)} s with {SOLVER.name}.
                </>
              )} {' '}
              Lateness is the average over {p.futures} simulated futures.
            </>
          )}
        </p>
        {b.notes.map((n) => (
          <p key={n} className="mt-1 text-small text-muted">
            {n}
          </p>
        ))}
        {state.moves && <p className="mt-2 text-body" data-testid="plan-moves">{movedText(state.moves, ref)}<Def name={OTHER_DEFINITIONS.onePlanMoves.name} text={OTHER_DEFINITIONS.onePlanMoves.definition} /></p>}
        {since && (
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="plan-changed">
            <p className="text-body text-amber">Orders have changed since this was worked out: {[since.fresh.length && `${since.fresh.length} to add`, since.moved.length && `${since.moved.length} with a new date, size or place`, since.gone.length && `${since.gone.length} gone`].filter(Boolean).join(', ')}.</p>
            <Btn kind="line" disabled={!around} onClick={() => void around?.()}>
              Plan the change
            </Btn>
            <span className="text-small text-muted">Only the loads it touches are planned again.</span>
          </div>
        )}
        {b.noRate && <NoRate groups={b.noRate} />}
        {p.figures.unplaced.length > 0 && <p className="mt-2 text-body text-red">No load found for {p.figures.unplaced.map((id) => ref.get(id)).join(', ')}: no route, carrier, space or dock slot fits. Plan these by hand.</p>}
      </div>
      <SectionHead title={`${loads.length} loads to approve, soonest first`} note="Approving makes the load and asks the carriers named. Nothing else is booked." />
      {p.method === 'solver' && !looking && (
        <div className="px-5 pb-3">
          <PlanWhy key={state.at} base={base} onUse={use} stale={changed} />
        </div>
      )}
      <div className="space-y-2 px-5">
        {loads.map((l) => (
          <LoadCard
            why={(id) => about === id && <PlanWhy base={base} about={id} onUse={use} stale={changed} />}
            onAsk={p.method === 'solver' && !looking ? (id) => setAbout(about === id ? null : id) : undefined}
            about={about}
            key={loadKey(l)} l={l} state={state} hold={hold} approved={approved} onOpenLoad={onOpenLoad} />
        ))}
      </div>
    </div>
  );
}

/** Orders with no price: named by client and lane, never planned at a made-up one (#1514). */
function NoRate({ groups }: { groups: NoRateOrders[] }) {
  const n = groups.reduce((a, g) => a + g.orderIds.length, 0);
  return (
    <div className="mt-2 text-body" data-testid="plan-no-rate">
      <p className="text-amber">
        {count(n, 'order')} {n === 1 ? 'is' : 'are'} not in the plan, because no carrier has an agreed rate for {n === 1 ? 'it' : 'them'}:
      </p>
      <ul className="mt-0.5">
        {groups.map((g) => (
          <li key={`${g.clientId}|${g.origin}|${g.destination}`}>
            <span className="font-medium">{CLIENT[g.clientId]?.short ?? g.clientId}</span>, {place(g.origin)} → {place(g.destination)}: <span className="mono">{g.refs.slice(0, 4).join(', ')}</span>
            {g.refs.length > 4 && ` and ${g.refs.length - 4} more`}
          </li>
        ))}
      </ul>
      <p className="mt-0.5 text-small text-muted">Add the carrier’s rate card under Freight audit and plan again, or plan the load under Orders and type the rate the carrier gives you.</p>
    </div>
  );
}

function LoadCard({ why, onAsk, about, l, state, hold, approved, onOpenLoad }: { why: (orderId: string) => ReactNode; onAsk?: (orderId: string) => void; about: string | null; l: PlanLoad; state: Kept; hold: string; approved: Approved; onOpenLoad: (id: string) => void }) {
  const k = useKernel();
  const agreed = useAgreed();
  const b = state.built.book;
  const c = b.choices[l.choice];
  const r = b.routes[c.route];
  const os = l.orderIds.map((id) => b.orders.find((o) => o.id === id)!);
  const f = useMemo(() => figuresOf({ ...b, orders: b.orders.filter((o) => l.orderIds.includes(o.id)), commitments: [] }, [l]), [b, l]);
  const [step, setStep] = useState('');
  const [err, setErr] = useState('');
  const madeId = state.done.get(loadKey(l));
  // the load appears a moment after it is written; its carriers are asked then, through the same check as any tender
  const [ask, setAsk] = useState<string | null>(null);
  const asked = useRef(false);
  const load = madeId ? k.loads.get(madeId) : undefined;
  const made = ask ? k.loads.get(ask) : undefined;
  // left the screen before the carriers were asked, or one could not be: offered again
  const unasked = !ask && !step && load?.status === 'Planning' && load.legs.some((g) => !g.tenders.length);
  useEffect(() => {
    // a trip is asked at its own km, so not before the load knows it is one
    if (!made || asked.current || (r.trip && !made.trip)) return;
    asked.current = true;
    void (async () => {
      try {
        for (const g of made.legs) {
          // the price is the one the load is offered at everywhere: agreed where there is a rate, else a practice price (#1499)
          const q = legOffers(made, g.seq, k.cards, agreed).ranked.find((x) => x.partyId === c.parties[g.seq - 1]);
          if (!q) throw new Error(`${name(c.parties[g.seq - 1])} has no agreed rate for leg ${g.seq} any more. Open the load to ask somebody else.`);
          if (!g.tenders.length) await k.sendTender(made, g.seq, q);
        }
      } catch (e) {
        setErr(`The load is made, but not every carrier was asked: ${String((e as Error)?.message ?? e)}`);
      }
      setStep('');
      setAsk(null);
    })();
  }, [made, c, k, r.trip, agreed]);
  const approve = async () => {
    setErr('');
    setStep('Approving…');
    try {
      const id = await k.planLoad(l.orderIds, r.laneId, { simulated: true, autopilot: false, startAt: c.start });
      const u = c.units.find((x) => x.type === l.unit)!;
      if (r.mode !== 'air') {
        const kg = os.reduce((a, o) => a + o.kg, 0),
          cbm = os.reduce((a, o) => a + o.cbm, 0);
        const equipment = { mode: r.mode, type: l.unit, count: l.count, utilVol: cbm / (u.cbm * l.count), utilWt: kg / (u.kg * l.count), label: `${l.count} × ${l.unit}` };
        await k.record({ type: 'LOAD_EQUIPMENT_SET', loadId: id, equipment, was: 'one plan' }, 'orders', `${id}:plan-eq`);
      }
      if (r.trip) await k.record({ type: 'TRIP_APPROVED', loadId: id, origin: r.legs[0].from, stops: r.stops.map((s) => ({ destination: s.site, orderIds: os.filter((o) => o.destination === s.site).map((o) => o.id) })), truck: l.unit, km: Math.round(r.km), departAt: c.start, serviceMin: 45 }, 'orders', `${id}:trip`);
      approved(loadKey(l), id);
      setAsk(id);
    } catch (e) {
      setErr(String((e as Error)?.message ?? e));
      setStep('');
    }
  };
  const past = c.start < Date.now();
  const rates = c.units.find((x) => x.type === l.unit)?.agreedLegs ?? 0;
  return (
    <div className="rounded-card border border-line bg-raise p-3" data-testid="plan-load">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-semibold">{CLIENT[os[0].clientId]?.short ?? os[0].clientId}</span>
        <span>{r.trip ? `${place(r.legs[0].from)} → ${r.stops.map((s) => place(s.site)).join(' → ')}` : `${place(os[0].origin)} → ${place(os[0].destination)}`}</span>
        <span className="text-muted">{r.trip ? `one truck, ${r.stops.length} stops, ${Math.round(r.km).toLocaleString('en-IN')} km` : r.label}</span>
        <span className="ml-auto flex items-center gap-2">
          <span className="tnum font-semibold">{inr(f.freightInr)}</span>
          {madeId ? (
            <>
              {unasked && (
                <Btn
                  kind="line"
                  onClick={() => {
                    asked.current = false;
                    setErr('');
                    setStep('Asking…');
                    setAsk(madeId);
                  }}
                >
                  Ask the carriers
                </Btn>
              )}
              <Btn kind="ghost" onClick={() => onOpenLoad(madeId)}>
                {step || `Approved as ${load?.ref ?? 'a load'}`}
              </Btn>
            </>
          ) : (
            <Btn kind="line" disabled={!k.canWrite || !!step || !!hold || past} title={past ? 'Its start has passed: plan again' : hold || undefined} onClick={() => void approve()}>
              {step || 'Approve and ask carriers'}
            </Btn>
          )}
        </span>
      </div>
      <div className="tnum mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-small text-muted">
        <span>Leaves {abs(c.start)}</span>
        <span>{r.mode === 'air' ? 'Loose cargo by air' : `${l.count} × ${l.unit}`}</span>
        <span>{c.parties.map(name).join(', then ')}</span>
        {c.tariff && <span>{rates === c.parties.length ? 'at agreed rates' : `${rates} of ${c.parties.length} legs at agreed rates, the rest at practice prices`}</span>}
      </div>
      <ul className="tnum mt-1.5 space-y-0.5 text-body">
        {os.map((o) => {
          const at = c.start + r.stops.find((s) => s.site === o.destination)!.offH * H;
          const x = b.late[`${o.id}|${c.id}`];
          return (
            <li key={o.id}>
              <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="mono">{o.ref}</span>
              <span className="text-muted">
                {Math.round(o.kg).toLocaleString('en-IN')} kg, planned for {abs(at)}, needed by {abs(o.requiredAt)}
              </span>
              {x.p > 0.005 && <span className={x.p >= 0.2 ? 'text-amber' : 'text-muted'}>late in {Math.round(x.p * 100)}% of futures</span>}
                {onAsk && !madeId && (
                  <button type="button" className="font-medium text-ai hover:underline" aria-expanded={about === o.id} aria-label={`Why, or what if, for ${o.ref}`} onClick={() => onAsk(o.id)}>
                    Why, or what if?
                  </button>
                )}
              </div>
              {about === o.id && <div className="my-1.5">{why(o.id)}</div>}
            </li>
          );
        })}
      </ul>
      {err && <p className="mt-1 text-body text-red">{err}</p>}
    </div>
  );
}
