// My work → How you decide (#1413): every pattern read from this person's own decisions, with its cases, how it turned out
// and a switch. A lead also sees what the team as a whole does, never who. Loads when it is opened.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { changesOrder, decisionCases, didText, habitsOf, kindText, movesUp, outcomeOf, outcomeText, paidOver, paysOver, teamPatterns, TEAM_MIN, type Habits, type Pattern } from '@/kernel/habits';
import { money } from '@/kernel/audit';
import { planHistory } from '@/kernel/habitpractice';
import { HABIT_DEFINITION } from '@/kernel/metrics';
import { Btn, cx, Empty, Intro, SectionHead } from './bits';
import { Def } from './Explore';
import { day } from './format';
import { useHabits } from './useHabits';

const pct = (v: number) => Math.round(v * 100);
const LINK = 'text-small font-medium text-ai hover:underline';

export function HowIDecide() {
  const k = useKernel();
  const mine = useHabits();
  const [example, setExample] = useState(false);
  const [err, setErr] = useState('');
  const ex = useMemo(() => {
    if (!example) return null;
    const now = Date.now();
    const p = [
      { kind: 'EXPRESS_ROAD' as const, clientId: 'AUR', n: 16, take: 0.05, put: 1 },
      { kind: 'EXPRESS_ROAD' as const, clientId: 'KES', n: 16, take: 0.6, put: 1 },
      { kind: 'PRIORITY_CUSTOMS' as const, clientId: 'KES', n: 20, take: 0.15, put: 1, goodTake: 0.95, goodLeave: 0.25 },
      { kind: 'PRIORITY_CUSTOMS' as const, clientId: 'AUR', n: 16, take: 0.7, put: 1, goodTake: 0.9 },
    ];
    const h = planHistory('example', p, now, 12);
    const o = planHistory('colleague', [{ ...p[2], n: 20, take: 0.7 }], now, 13);
    const cases = decisionCases({ events: [...h.events, ...o.events], invoices: [], ships: new Map([...h.ships, ...o.ships]) });
    return { cases, habits: habitsOf('example', cases, [], now) };
  }, [example]);
  const { habits, cases } = ex ?? mine;
  const asked = [...habits.settings].filter(([, s]) => s.first);
  const team = useMemo(() => (k.isAdmin && !example ? teamPatterns(mine.cases, k.events, Date.now()) : []), [k.isAdmin, example, mine.cases, k.events]);
  const set: typeof mine.set = async (...a) => {
    setErr('');
    try {
      await mine.set(...a);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'That did not work.');
    }
  };
  const nothing = !habits.patterns.length && !asked.length;
  return (
    <div className="pb-8 text-body" data-testid="how-i-decide">
      <div className="px-5 pt-3">
        <Intro more={<p>It reads recovery moves, carrier charges above the contract, carriers’ bids above the agreed rate, and your answers to agents’ proposals: what you chose, never how fast or how well you work. A pattern moves a choice up or down the list and says why. It never decides, ticks or hides anything, and a pattern that turned out worse is not offered first. What agents did alone is left out, and what an agent has earned never depends on this page.</p>}>
          The choices you nearly always make, from decisions already on record.
        </Intro>
        <p className="mt-1 text-muted" data-testid="habit-read">
          {habits.read ? `${habits.looked} kind${habits.looked === 1 ? '' : 's'} of decision ${habits.looked === 1 ? 'has' : 'have'} enough cases to look at. ` : ''}Only you see this page. Anyone who can read the log can still see each decision.
        </p>
        {example && <p className="mt-1 font-medium text-amber">A made-up example. None of this is yours, and nothing here is saved.</p>}
        {k.canSimulate && (
          <Btn className="mt-2" kind="line" onClick={() => setExample(!example)}>
            {example ? 'Back to yours' : 'See an example'}
          </Btn>
        )}
        {err && <p role="alert" className="mt-1 text-red">{err}</p>}
      </div>
      {nothing && !team.length ? (
        <Empty title="No pattern yet">
          <p>One shows after at least 8 decisions of a kind on 3 different days, nearly all the same way. It is slow on purpose, so that it does not see habits that are not there.</p>
        </Empty>
      ) : (
        <>
          {asked.length > 0 && (
            <section data-testid="habit-asked">
              <SectionHead title="You asked for this" />
              <ul className="border-t border-line">
                {asked.map(([key, s]) => {
                  const o = outcomeOf(key, s.first!, cases);
                  return (
                    <li key={key} className="flex flex-wrap items-start gap-x-4 gap-y-1 border-b border-line2 px-5 py-3">
                      <div className="min-w-0 flex-1 basis-72">
                        <p className="font-medium">{kindText(key)}</p>
                        <p className="text-muted">Your own setting, as when you {didText(s.first!)}. Not something the app learned.</p>
                        {o && <p className={cx('mt-0.5', o.verdict === 'worse' ? 'text-amber' : 'text-muted')}>{outcomeText(key, s.first!, o)}</p>}
                      </div>
                      <Btn kind="line" disabled={!k.canWrite} onClick={() => void set(key, 'off')}>Stop</Btn>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {habits.patterns.length > 0 && (
            <section>
              <SectionHead title={<>What your decisions show <Def name={HABIT_DEFINITION.name} text={HABIT_DEFINITION.definition} /></>} note={`${habits.patterns.length} pattern${habits.patterns.length === 1 ? '' : 's'}`} />
              <ul className="border-t border-line">
                {habits.patterns.map((p) => (
                  <Row key={p.key} p={p} h={habits} canSet={!example && k.canWrite} set={set} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {k.isAdmin && !example && (
        <section data-testid="habit-team">
          <SectionHead title="The team as a whole" />
          <p className="px-5 text-muted">Shown only with at least {TEAM_MIN} people behind it, and never who. This limits the page, not who can read the log.</p>
          {team.length ? (
            <ul className="mt-2 border-t border-line">
              {team.map((t) => (
                <li key={t.key} className="border-b border-line2 px-5 py-2.5">
                  <span className="font-medium">{kindText(t.key)}</span>
                  <span className="block text-muted">The team {didText(t.choice)} {t.k} of {t.n} times (likely range {pct(t.lo)} to {pct(t.hi)}%), {t.people} people.</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 px-5 text-muted">No team pattern yet.</p>
          )}
        </section>
      )}
    </div>
  );
}

function Row({ p, h, canSet, set }: { p: Pattern; h: Habits; canSet: boolean; set: ReturnType<typeof useHabits>['set'] }) {
  const [open, setOpen] = useState(false);
  const worse = p.outcome?.verdict === 'worse';
  const mine = !!h.settings.get(p.key)?.first;
  const state = p.off ? 'Switched off by you.' : mine ? 'Your own setting above decides the order.' : worse ? 'Not offered first, because it turned out worse.' : !movesUp(p.choice) && !paysOver(p.choice) ? 'Shown here only. It changes no order.' : !changesOrder(p) && !paysOver(p.choice) ? 'Shown here only. It takes more decisions like these before such proposals are listed last.' : p.key.startsWith('agent') ? 'Such proposals are listed last, among those that can wait. One that is urgent keeps its place.' : movesUp(p.choice) ? 'Used for the order of the choices.' : `Said beside the decision, never put first. It has cost ${money(Math.round(paidOver(p)), 'INR')} above the ${p.choice === 'award' ? 'agreed rate' : 'contract'}.`;
  return (
    <li className="border-b border-line2 px-5 py-3" data-testid="habit-pattern">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1 basis-72">
          <p className="font-medium">{kindText(p.key)}</p>
          <p>
            You {didText(p.choice)} <b className="tnum font-semibold">{p.k} of {p.n} times</b> <span className="text-muted">(likely range {pct(p.lo)} to {pct(p.hi)}%, on {p.days} days)</span>
          </p>
          {p.outcome && <p className={cx('mt-0.5', worse ? 'text-amber' : 'text-muted')}>{outcomeText(p.key, p.choice, p.outcome)}</p>}
          <p className="mt-0.5 text-small text-muted">
            {state}{' '}
            <button className={LINK} aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? 'Hide the cases' : `See the ${p.n} cases`}
            </button>
          </p>
        </div>
        <Btn kind="line" disabled={!canSet} onClick={() => void set(p.key, p.off ? 'on' : 'off')}>
          {p.off ? 'Switch on' : 'Switch off'}
        </Btn>
      </div>
      {open && (
        <ul className="mt-2 max-w-[80ch] border-l-2 border-line pl-3 text-small text-muted">
          {[...p.cases].reverse().map((c) => (
            <li key={c.id} className="flex flex-wrap gap-x-3">
              <span className="tnum w-14">{day(c.at)}</span>
              <span className="mono min-w-0 flex-1 break-words">{c.ref}</span>
              <span className={cx(c.choice !== p.choice && 'text-ink')}>{didText(c.choice)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
