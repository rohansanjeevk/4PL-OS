// Orders → One plan → "Why not?" (#1387): ask for a change to the plan and see what it costs, before keeping it. The solver
// plans again with the change as a rule (kernel/planwhy.ts), so every figure here is a difference between two plans. Costs are
// internal. Nothing is booked: a wish kept changes the plan, and its loads still wait for a person.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { getSample } from '@/kernel/ai';
import { readPlanQuestion } from '@/kernel/aitasks';
import { runTask } from '@/kernel/workers';
import { D } from '@/kernel/ids';
import { LOC, PARTY } from '@/kernel/ref';
import { siteDay } from '@/kernel/oneplan';
import { answerText, askJob, byText, dayText, inr, questionPrompt, readQuestion, readReply, ruleText, whyThis, wishText, type Answer, type Base, type Wish } from '@/kernel/planwhy';
import type { KeptWish, RuleOffer, StandingRule } from '@/kernel/planwhyevents';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { Btn, cx, Waiting } from './bits';
import { Def } from './Explore';

const field = 'h-7 min-w-0 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body';
type Ask = 'with' | 'without' | 'on' | 'join' | 'apart' | 'via' | 'avoid';
const ASKS: [Ask, string][] = [
  ['with', 'went with'],
  ['without', 'did not go with'],
  ['on', 'left on'],
  ['join', 'shared a load with'],
  ['apart', 'kept apart from'],
  ['via', 'went through'],
  ['avoid', 'kept clear of'],
];
const FIRST = { carrier: 'Another carrier', day: 'Another day', with: 'A load of its own', place: 'Another route' };

/** Ask in the background: the price, and where there is none, what clashes. */
async function answer(base: Base, w: Wish): Promise<Answer> {
  await new Promise((r) => setTimeout(r, 20)); // let the words show first
  const a = await runTask('planWish', askJob(base, w), {});
  return a.kind === 'impossible' ? { ...a, clash: (await runTask('planClash', askJob(base, w, true), {})) ?? undefined } : a;
}

function Result({ a, base, onUse, canKeep }: { a: Answer; base: Base; onUse?: (a: Answer, why: string) => void; canKeep: boolean }) {
  const [why, setWhy] = useState('');
  const d = a.diff;
  const parts = d ? ([['freight', d.freightInr], ['refusals', d.refusalInr], ['lateness', d.latenessInr], ['missed minimums', d.shortfallInr]] as [string, number][]).filter(([, v]) => Math.abs(v) >= 1) : [];
  return (
    <div className="mt-2 rounded-control border border-line bg-surface p-2.5" data-testid="plan-answer">
      <div className="text-small text-muted">
        {wishText(a.wish, base.book.orders)}
        {a.wish.kind === 'day' && ', by the clock where it leaves'}
        {d && <Def name={OTHER_DEFINITIONS.onePlanWish.name} text={OTHER_DEFINITIONS.onePlanWish.definition} />}
      </div>
      <p className={cx('font-semibold', a.kind === 'impossible' && 'text-red')}>{answerText(a, base.book.orders)}</p>
      {a.because?.map((x) => (
        <p key={x}>{x}</p>
      ))}
      {parts.length > 0 && <p className="tnum text-small text-muted">Expected cost: {parts.map(([n, v]) => `${n} ${inr(v)} ${v > 0 ? 'more' : 'less'}`).join(', ')}.</p>}
      {d && d.totalInr - d.leastInr > Math.max(500, 0.05 * Math.abs(d.totalInr)) && <p className="tnum text-small text-muted">The solver stopped in time, not at the best: a plan with this change can’t cost less than {inr(d.leastInr)} {d.leastInr < 0 ? 'less' : 'more'} than now.</p>}
      {(a.moved?.length ?? 0) > 1 && (
        <p className="tnum text-small text-muted">
          Arrivals that move: {a.moved!.slice(0, 6).map((m) => `${m.ref} ${byText(m.byH)}`).join(', ')}
          {a.moved!.length > 6 ? ` and ${a.moved!.length - 6} more` : ''}.
        </p>
      )}
      {a.clash && a.clash.length > 1 && (
        <ul className="mt-1 list-disc space-y-1 pl-4" data-testid="plan-clash">
          {a.clash.map((c) => (
            <li key={c.id}>
              {c.text} <span className="text-muted">{c.relax}</span>
            </li>
          ))}
        </ul>
      )}
      {a.clash?.length === 1 && <p className="text-muted">{a.clash[0].relax}</p>}
      {a.kind === 'priced' && onUse && (
        <form
          className="mt-2 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (why.trim()) onUse(a, why.trim());
          }}
        >
          <input aria-label="Why you want this" placeholder="Why? It is kept with your name" className={cx(field, 'flex-1')} value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} />
          <Btn kind="line" type="submit" disabled={!canKeep || !why.trim()}>
            Change the plan
          </Btn>
        </form>
      )}
    </div>
  );
}

/** Ask about the plan: about one order, or in words about any. */
export function PlanWhy({ base, about, onUse, stale }: { base: Base; about?: string; onUse: (a: Answer, why: string) => void; stale: boolean }) {
  const k = useKernel();
  const b = base.book;
  const o = b.orders.find((x) => x.id === about);
  const [ask, setAsk] = useState<Ask>('with');
  const [value, setValue] = useState('');
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [out, setOut] = useState<Answer[]>([]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const options = useMemo((): [string, string][] => {
    if (!o) return [];
    const mine = b.routes.filter((r) => r.legs[0].from === o.origin && r.stops.some((s) => s.site === o.destination));
    if (ask === 'with' || ask === 'without') {
      const on = new Set(b.choices.filter((c) => mine.includes(b.routes[c.route])).flatMap((c) => c.parties));
      return [...on].map((p): [string, string] => [p, PARTY[p]?.name ?? p]).sort((x, y) => (x[1] < y[1] ? -1 : 1));
    }
    if (ask === 'on') return Array.from({ length: 16 }, (_, i) => siteDay(o.origin, b.now + i * D)).map((d) => [d, dayText(d)]);
    if (ask === 'join' || ask === 'apart') return b.orders.filter((x) => x.id !== o.id && x.origin === o.origin).map((x) => [x.id, `${x.ref}, to ${LOC[x.destination]?.name ?? x.destination}`]);
    return [...new Set(mine.flatMap((r) => [...r.legs.map((l) => l.to), ...r.stops.map((s) => s.site)]))].filter((p) => p !== o.destination && p !== o.origin).map((p) => [p, LOC[p]?.name ?? p]);
  }, [o, b, ask]);
  const picked = options.some(([v]) => v === value) ? value : options[0]?.[0] ?? '';

  const go = async (wishes: Omit<Wish, 'id'>[]) => {
    setNote('');
    setOut([]);
    const got: Answer[] = [];
    try {
      for (const [i, w] of wishes.entries()) {
        if (alive.current) setBusy(wishes.length > 1 ? `Pricing ${i + 1} of ${wishes.length} other ways…` : 'Planning again with this change…');
        got.push(await answer(base, { ...w, id: `ask${i}` }));
        if (!alive.current) return;
        setOut([...got]);
      }
    } catch (e) {
      if (alive.current) setNote(String((e as Error)?.message ?? e));
    } finally {
      if (alive.current) setBusy('');
    }
  };
  const typed = async () => {
    setNote('');
    setOut([]);
    let r = readQuestion(words, b, about);
    // Claude helps only to read words the rules could not; the figures come from the solver either way
    if ('none' in r && words.trim()) {
      setBusy('Reading the question…');
      try {
        if (await getSample()) {
          const c = readReply(await readPlanQuestion(questionPrompt(words, b, about)), b);
          if ('wish' in c) r = c;
        }
      } catch {
        // the rules' own answer stands
      }
      if (!alive.current) return;
      setBusy('');
    }
    if ('none' in r) setNote(r.none);
    else await go([r.wish]);
  };
  const off = !!busy || stale;
  const wish = (): Omit<Wish, 'id'> => {
    const w = { orderIds: [o!.id], value: picked, want: ask === 'with' || ask === 'on' || ask === 'join' || ask === 'via' };
    if (ask === 'join' || ask === 'apart') return { ...w, kind: 'with', value: '', others: [picked] };
    return { ...w, kind: ask === 'on' ? 'day' : ask === 'via' || ask === 'avoid' ? 'place' : 'carrier' };
  };
  return (
    <div className="text-body" data-testid="plan-why">
      {o && (
        <div className="flex flex-wrap items-center gap-2">
          <Btn kind="line" disabled={off} onClick={() => void go(whyThis(b, base.loads, o.id))}>
            Why this?
          </Btn>
          <span className="text-muted">What if it</span>
          <select aria-label="Kind of change" className={field} value={ask} onChange={(e) => setAsk(e.target.value as Ask)}>
            {ASKS.map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
          {options.length ? (
            <select aria-label="Changed to" className={cx(field, 'max-w-[260px]')} value={picked} onChange={(e) => setValue(e.target.value)}>
              {options.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-muted">nothing to pick for this order</span>
          )}
          <Btn kind="line" disabled={off || !picked} onClick={() => void go([wish()])}>
            Price it
          </Btn>
        </div>
      )}
      <form
        className={cx('flex flex-wrap items-center gap-2', o && 'mt-2')}
        onSubmit={(e) => {
          e.preventDefault();
          void typed();
        }}
      >
        <input aria-label={o ? `Ask about ${o.ref}` : 'Ask about the plan'} className={cx(field, 'max-w-[560px] flex-1')} maxLength={300} placeholder={o ? 'Or ask: why isn’t it on Thursday’s truck?' : `Ask why not: why isn’t ${b.orders[0]?.ref ?? 'an order'} on Thursday’s truck?`} value={words} onChange={(e) => setWords(e.target.value)} />
        <Btn kind="line" type="submit" disabled={off || !words.trim()}>
          Ask
        </Btn>
      </form>
      {busy && (
        <div className="mt-2">
          <Waiting>{busy}</Waiting>
        </div>
      )}
      {note && (
        <p role="status" className="mt-2 text-muted">
          {note}
        </p>
      )}
      {out.map((a) => (
        <div key={a.wish.id}>
          {out.length > 1 && <div className="mt-2 font-medium">{FIRST[a.wish.kind]}</div>}
          <Result a={a} base={base} onUse={onUse} canKeep={k.canWrite && !stale} />
        </div>
      ))}
    </div>
  );
}

/** Wishes in force, standing rules, and what an admin could make one. */
export function WishList({ wishes, rules, offers }: { wishes: KeptWish[]; rules: (StandingRule & { by: string })[]; offers: RuleOffer[] }) {
  const k = useKernel();
  const [err, setErr] = useState('');
  const refs = useMemo(() => [...k.orders.values()].map((o) => ({ id: o.id, ref: o.ref })), [k.orders]);
  const live = wishes.filter((w) => w.orderIds.every((id) => k.orders.get(id)?.status === 'Open'));
  const admin = k.can('PLAN_RULE_SET');
  const set = (rule: StandingRule, on: boolean, note: string) => k.record({ type: 'PLAN_RULE_SET', rule: { id: rule.id, clientId: rule.clientId, kind: rule.kind, value: rule.value, want: rule.want }, on, note }, 'planwhy', `${rule.id}:${Date.now()}`).catch((e) => setErr(String((e as Error)?.message ?? e)));
  if (!live.length && !rules.length && !offers.length) return null;
  const row = 'flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line2 py-1.5 first:border-t-0';
  return (
    <div className="mx-5 mt-3 rounded-card border border-line bg-raise px-3 py-1.5 text-body" data-testid="plan-wishes">
      {rules.map((r) => (
        <div key={r.id} className={row}>
          <span>
            Standing rule: {ruleText(r)} <span className="text-muted">set by {r.by}</span>
          </span>
          {admin && (
            <Btn kind="ghost" className="ml-auto" disabled={!k.canWrite} onClick={() => void set(r, false, '')}>
              Switch off
            </Btn>
          )}
        </div>
      ))}
      {offers.map((o) => (
        <div key={o.rule.id} className={row}>
          <span>
            Asked for on {o.orders} orders by {o.by.join(', ')}: {ruleText(o.rule)}
          </span>
          {admin ? (
            <Btn kind="line" className="ml-auto" disabled={!k.canWrite} onClick={() => void set(o.rule, true, `Asked for on ${o.orders} orders`)}>
              Make it a standing rule
            </Btn>
          ) : (
            <span className="ml-auto text-muted">An admin can make it a standing rule</span>
          )}
        </div>
      ))}
      {live.map((w) => (
        <div key={w.id} className={row}>
          <span>
            {wishText(w, refs)}{' '}
            <span className="text-muted">
              asked by {w.by}: {w.why}. {Math.abs(w.priceInr) < 1 ? 'No extra cost' : `${inr(w.priceInr)} ${w.priceInr > 0 ? 'more' : 'less'}`} when asked
            </span>
          </span>
          <Btn kind="ghost" className="ml-auto" disabled={!k.canWrite} onClick={() => void k.record({ type: 'PLAN_WISH_DROPPED', wishId: w.id }, 'planwhy', `${w.id}:${Date.now()}`).catch((e) => setErr(String((e as Error)?.message ?? e)))}>
            Take back
          </Btn>
        </div>
      ))}
      {err && <p className="py-1 text-red">{err}</p>}
    </div>
  );
}
