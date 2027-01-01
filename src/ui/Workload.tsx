import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { filterPeople, practiceName, SHIFT_LABEL, workload, type Med, type Spread, type WorkloadQueue } from '@/kernel/workload';
import { Btn, Stat, cx } from './bits';
import { Def } from './Explore';

const hours = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1)} d` : h >= 1 ? `${h.toFixed(h < 10 ? 1 : 0)} h` : `${Math.max(1, Math.round(h * 60))} min`);
const medText = (m: Med) => (m.median == null ? '–' : m.range ? `${hours(m.median)} (${hours(m.range[0])} to ${hours(m.range[1])})` : `${hours(m.median)}`);
const medSub = (m: Med) => (m.n ? `${m.n}${m.range ? '' : ', too few for a range'}` : 'none yet');
const num = (v: number) => (v >= 10 ? v.toFixed(0) : v.toFixed(1));
const spread = (s: Spread | null) => (s ? `${num(s.mean)} (${num(s.lo)} to ${num(s.hi)})` : '–');

/** Team workload (#132): for team leads only. Never shown to a client. */
export function TeamWorkload() {
  const k = useKernel();
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [queue, setQueue] = useState<WorkloadQueue>('all');
  const w = useMemo(() => workload({ exceptions: k.exceptions, ships: k.list, now: k.now, me: k.me, practice: k.canSimulate }), [k.exceptions, k.list, k.now, k.me, k.canSimulate]);
  const name = (id?: string) => practiceName(id) ?? k.nameOf(id);
  const dOpen = OTHER_DEFINITIONS.teamOpen,
    dResp = OTHER_DEFINITIONS.teamResponse,
    dStaff = OTHER_DEFINITIONS.teamStaffing,
    dMove = OTHER_DEFINITIONS.teamRebalance;

  if (!k.isAdmin)
    return (
      <div className="p-4 text-[13px] text-muted" data-testid="workload-locked">
        Team workload is for team leads only. Ask an admin if you need it.
      </div>
    );

  const now = w.shifts.find((s) => s.shift === w.shift)!;
  const pastClock = w.people.reduce((a, p) => a + p.pastClock, 0);
  const canAssign = k.can('EXC_ASSIGN');
  const assign = async (excId: string, shipmentId: string, to: string) => {
    setBusy(excId);
    try {
      await k.assign(excId, shipmentId, to);
      setDone((s) => new Set(s).add(excId));
    } finally {
      setBusy(null);
    }
  };
  const shown = filterPeople(w.people, queue);
  const groups: { label: string; people: typeof w.people }[] = [
    ...w.shifts.map((s) => ({ label: SHIFT_LABEL[s.shift], people: shown.filter((p) => p.shift === s.shift) })),
    { label: 'Shift not known yet', people: shown.filter((p) => p.shift === null) },
  ].filter((g) => g.people.length);

  return (
    <div data-testid="team-workload">
      {w.notes.length > 0 && (
        <div className="space-y-1 border-b border-line bg-amberbg px-5 py-2 text-small">
          {w.notes.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </div>
      )}
      <div className="stat-row border-b border-line bg-raise">
        <Stat label="Shift now" value={SHIFT_LABEL[w.shift].split(',')[0]} sub={`${now.people} ${now.people === 1 ? 'person' : 'people'} on it`} />
        <Stat label="Team queue" value={w.queue.length} sub="open with no owner" />
        <Stat label="Past the clock" value={pastClock} tone={pastClock ? 'red' : undefined} sub="owned, acknowledge or resolve" />
        <Stat label="Expected new this shift" value={spread(now.expected)} sub={w.basis === 'forecast' ? 'from the volume forecast, an estimate' : `from the last ${w.windowDays} days, an estimate`} />
      </div>

      <section className="border-b border-line bg-panel px-5 py-4">
        <h2 className="mb-2 flex items-center gap-1.5 text-section font-semibold">
          By shift <Def name={dStaff.name} text={dStaff.definition} />
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]" aria-label="Workload by shift">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 pr-4 font-medium">Shift</th>
                <th className="py-1 pr-4 text-right font-medium">People</th>
                <th className="py-1 pr-4 text-right font-medium">Open now</th>
                <th className="py-1 pr-4 text-right font-medium">Expected new a day</th>
                <th className="py-1 pr-4 text-right font-medium">People needed</th>
                <th className="py-1 pr-4 text-right font-medium">To acknowledge</th>
                <th className="py-1 text-right font-medium">To resolve</th>
              </tr>
            </thead>
            <tbody>
              {w.shifts.map((s) => {
                const short = s.people < s.needed.mean;
                return (
                  <tr key={s.shift} className={cx('border-t border-line', s.shift === w.shift && 'font-medium')}>
                    <td className="py-1.5 pr-4">{SHIFT_LABEL[s.shift]}</td>
                    <td className={cx('tnum py-1.5 pr-4 text-right', short && 'text-amber')}>{s.people}</td>
                    <td className="tnum py-1.5 pr-4 text-right">{s.open}</td>
                    <td className="tnum py-1.5 pr-4 text-right">{spread(s.expected)}</td>
                    <td className="tnum py-1.5 pr-4 text-right">{spread(s.needed)}</td>
                    <td className="tnum py-1.5 pr-4 text-right" title={medSub(s.ack)}>
                      {medText(s.ack)}
                    </td>
                    <td className="tnum py-1.5 text-right" title={medSub(s.resolve)}>
                      {medText(s.resolve)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-1.5 text-[12px] text-muted">
          Pace: {num(now.pace.perPerson)} resolved per person per shift, {now.pace.basis === 'measured' ? `the median of ${now.pace.n} shifts worked` : 'assumed'}. Times are medians with their 95% range, for exceptions that opened in the last {w.windowDays} days.
        </p>
      </section>

      <section className="border-b border-line bg-panel px-5 py-4">
        <h2 className="mb-2 flex items-center gap-1.5 text-section font-semibold">
          By person <Def name={dOpen.name} text={dOpen.definition} /> <Def name={dResp.name} text={dResp.definition} />
        </h2>
        <p className="mb-2 text-[12px] text-muted">Listed by shift and name, not ranked. For team leads; not shown to clients.</p>
        <div className="mb-2 flex flex-wrap items-center gap-1">
          {(
            [
              ['attention', 'Needs attention', 'Queue: people past the clock'],
              ['open', 'Has open work', 'Queue: people with open work'],
              ['clear', 'Clear', 'Queue: people with nothing open'],
              ['all', 'All people', 'Queue: every person'],
            ] as const
          ).map(([v, label, aria]) => (
            <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted">
            {shown.length} of {w.people.length} shown
          </span>
        </div>
        {shown.length === 0 && <p className="mb-2 text-[12.5px] text-muted">Nobody in this queue.</p>}
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]" aria-label="Workload by person">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 pr-4 font-medium">Person</th>
                <th className="py-1 pr-4 text-right font-medium">Open</th>
                <th className="py-1 pr-4 text-right font-medium">Past the clock</th>
                <th className="py-1 pr-4 text-right font-medium">Expected new a day</th>
                <th className="py-1 pr-4 text-right font-medium">To acknowledge</th>
                <th className="py-1 text-right font-medium">To resolve</th>
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.label}>
                <tr>
                  <td colSpan={6} className="pt-2 text-[11.5px] font-medium text-muted">
                    {g.label}
                  </td>
                </tr>
                {[...g.people]
                  .sort((a, b) => name(a.id).localeCompare(name(b.id)))
                  .map((p) => (
                    <tr key={p.id} className="border-t border-line">
                      <td className="py-1.5 pr-4">{name(p.id)}</td>
                      <td className="tnum py-1.5 pr-4 text-right">{p.open}</td>
                      <td className={cx('tnum py-1.5 pr-4 text-right', p.pastClock > 0 && 'text-red')}>{p.pastClock}</td>
                      <td className="tnum py-1.5 pr-4 text-right">{spread(p.incoming)}</td>
                      <td className="tnum py-1.5 pr-4 text-right" title={medSub(p.ack)}>
                        {medText(p.ack)}
                      </td>
                      <td className="tnum py-1.5 text-right" title={medSub(p.resolve)}>
                        {medText(p.resolve)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            ))}
          </table>
        </div>
      </section>

      <section className="bg-panel px-5 py-4" aria-label="Suggested rebalance">
        <h2 className="mb-2 flex items-center gap-1.5 text-section font-semibold">
          Suggested rebalance for the {SHIFT_LABEL[w.shift].split(',')[0].toLowerCase()} shift <Def name={dMove.name} text={dMove.definition} />
        </h2>
        {w.moves.length ? (
          <table className="w-full text-[12.5px]" data-testid="rebalance">
            <tbody>
              {w.moves.map((m) => (
                <tr key={m.excId} className="border-t border-line first:border-t-0">
                  <td className="py-1.5 pr-3">{m.title}</td>
                  <td className="py-1.5 pr-3 text-muted">
                    {m.from ? `${name(m.from)} to ${name(m.to)}` : `To ${name(m.to)}`} · {m.why}
                  </td>
                  <td className="py-1.5 text-right">
                    {done.has(m.excId) ? (
                      <span className="text-[12px] text-muted">Assigned</span>
                    ) : (
                      <Btn kind="line" disabled={!canAssign || busy === m.excId} onClick={() => assign(m.excId, m.shipmentId, m.to)} title={`Assign to ${name(m.to)}`}>
                        Assign
                      </Btn>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-[12.5px] text-muted">Nothing to move: the queue is empty and the load on this shift is even.</p>
        )}
        <p className="mt-2 text-[12px] text-muted">Nothing is assigned until you press Assign.</p>
      </section>
    </div>
  );
}
