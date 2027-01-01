import { useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useEvolution } from '@/kernel/evolutioncontext';
import type { Impact } from '@/kernel/evolution';
import type { ModuleState } from '@/kernel/evolve';
import { GROUP_MIN, MOVE_H, type Group } from '@/kernel/evoimpact';
import { laneById } from '@/kernel/lanes';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { Btn, cx } from './bits';
import { Def } from './Explore';
import { useUi } from './Shell';

const hrs = (h: number) => (Math.abs(h) >= 48 ? `${(h / 24).toFixed(1)} d` : `${h.toFixed(Math.abs(h) < 10 ? 1 : 0)} h`);
const late = (h: number) => (Math.abs(h) < 0.5 ? 'on plan' : h > 0 ? `${hrs(h)} late` : `${hrs(-h)} early`);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const groupName = (g: Group) => (g.by === 'lane' ? (laneById(g.key)?.label ?? g.key) : g.by === 'client tier' ? `${cap(g.key)} clients` : cap(g.key));
const VERDICT: Record<Group['verdict'], [string, string]> = { gains: ['Better', 'text-ok'], loses: ['Worse', 'text-red'], unclear: ['No clear change', 'text-muted'], few: ['Too few to say', 'text-muted'] };

/** What a proposed version would change, before a person approves it (#840). Reads and runs; writes nothing. */
export function EvoImpact({ m }: { m: ModuleState }) {
  const k = useKernel();
  const ev = useEvolution();
  const ui = useUi();
  const [r, setR] = useState<Impact | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const liveId = k.evo.active[m.kind]?.id;
  // a result is about one version against one live version on one set of test data
  useEffect(() => {
    setR(null);
    setErr(null);
    setAll(false);
  }, [m.id, liveId, ev.dataset]);
  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      setR(await ev.impact(m));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const open = (id: string) => {
    ui.go('shipments');
    ui.select(id);
  };
  const eta = m.kind === 'eta';
  const customs = m.kind === 'customs';
  const inHours = eta || customs;
  const def = OTHER_DEFINITIONS[customs ? 'evoGroupCustoms' : eta ? 'evoGroupArrival' : 'evoGroupWarning'];
  const groups = r?.groups ?? [];
  const losing = groups.filter((g) => g.verdict === 'loses');
  const shown = all ? groups : groups.filter((g) => g.verdict === 'loses' || g.verdict === 'gains' || g.by === 'mode');
  const hours = (v: number) => `${v.toFixed(1)} h`; // one unit down the table, so rows compare
  const fig = (v: number) => (inHours ? hours(v) : `${Math.round(v * 100)}%`);
  const gain = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${inHours ? hours(Math.abs(v)) : `${(Math.abs(v) * 100).toFixed(1)} pts`}`;
  const th = 'py-1.5 pr-3 text-right font-medium';
  const ref = (sid: string, label: string) => (
    <button className="text-left text-ai underline" onClick={() => open(sid)}>
      {label}
    </button>
  );
  const w = r?.warn;
  const e = r?.eta;
  return (
    <section className="rounded-[8px] border border-line" aria-label="What this version would change" data-testid="impact">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <h3 className="min-w-0 flex-1 text-[13px] font-semibold">What this version would change</h3>
        <Btn kind="line" disabled={busy} onClick={run}>
          {busy ? 'Working it out…' : r ? 'Work it out again' : 'Show what would change'}
        </Btn>
      </div>
      <div className="space-y-3 px-3 py-2.5 text-[13px]" aria-live="polite">
        {err && <div className="text-red">Could not work it out: {err}</div>}
        {!r && !err && <p className="text-[12px] text-muted">Runs this version beside the live one on {customs ? 'the held-out clearances, by group' : 'shipments in flight now, and on the held-out deliveries by group'}. Nothing is saved or shipped.</p>}

        {e && (
          <div>
            <p>
              {e.n === 0
                ? 'No shipments are in flight, so nothing would change today.'
                : e.moved.length === 0
                  ? `Of ${plural(e.n, 'shipment')} in flight, no arrival would move by ${MOVE_H} h or more.`
                  : `Of ${plural(e.n, 'shipment')} in flight, ${plural(e.moved.length, 'arrival')} would move by ${MOVE_H} h or more. ${e.turnLate} would turn late and ${e.turnOnTime} would turn on time.`}
              {e.n > 0 && k.workspace === 'sandbox' && <span className="text-muted"> Practice shipments.</span>}
            </p>
            {e.moved.length > 0 && (
              <div className="mt-1.5 overflow-x-auto">
                <table className="w-full text-[13px]" aria-label="Biggest moves">
                  <thead className="text-[12px] text-muted">
                    <tr>
                      <th className="py-1.5 pr-3 text-left font-medium">Biggest moves</th>
                      <th className={th}>Live version</th>
                      <th className={th}>This version</th>
                      <th className="py-1.5 text-left font-medium">Turns</th>
                    </tr>
                  </thead>
                  <tbody>
                    {e.moved.slice(0, 6).map((x) => (
                      <tr key={x.sid} className="border-t border-line2">
                        <td className="whitespace-nowrap py-1.5 pr-3">{ref(x.sid, x.ref)}</td>
                        <td className="tnum whitespace-nowrap py-1.5 pr-3 text-right">{late(x.nowH)}</td>
                        <td className="tnum whitespace-nowrap py-1.5 pr-3 text-right">{late(x.thenH)}</td>
                        <td className="whitespace-nowrap py-1.5">{x.crosses ? cap(x.crosses) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {w && (
          <div>
            <p>
              {w.n === 0 ? 'No shipments are in flight, so nothing would change today.' : `Of ${plural(w.n, 'shipment')} in flight, it would add ${plural(w.added.length, 'warning')}, drop ${w.dropped.length} and keep ${w.both}.`}
              {w.n > 0 && k.workspace === 'sandbox' && <span className="text-muted"> Practice shipments.</span>}
            </p>
            {(
              [
                ['Added', w.added],
                ['Dropped', w.dropped],
              ] as const
            ).map(([label, list]) =>
              list.length ? (
                <div key={label} className="mt-1.5">
                  <div className="text-[12px] text-muted">
                    {label}
                    {list.length > 5 ? `, first 5 of ${list.length}` : ''}
                  </div>
                  <ul>
                    {list.slice(0, 5).map((x) => (
                      <li key={x.sid} className="break-words">
                        {ref(x.sid, x.ref)} <span className="text-muted">{x.title}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null,
            )}
          </div>
        )}

        {r && !r.groups && <p className="text-[12px] text-muted">Build test data above to see which groups gain or lose.</p>}
        {r?.groups && r.bench && (
          <div>
            <p>
              <span className={cx(losing.length > 0 && 'text-red')}>{losing.length ? `Worse for ${losing.map(groupName).join(', ')}.` : 'No group is clearly worse off.'}</span>
              <Def name={def.name} text={def.definition} />
            </p>
            <div className="mt-1.5 overflow-x-auto">
              <table className="w-full text-[13px]" aria-label="Who gains and who loses">
                <thead className="text-[12px] text-muted">
                  <tr>
                    <th className="py-1.5 pr-3 text-left font-medium">
                      {inHours ? 'Mean error' : 'Judged right'}
                    </th>
                    <th className="py-1.5 pr-3 text-left font-medium">Result</th>
                    <th className={th}>Gain (99% range)</th>
                    <th className={th}>Live version</th>
                    <th className={th}>This version</th>
                    <th className="py-1.5 text-right font-medium">{customs ? 'Clearances' : 'Deliveries'}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((g) => (
                    <tr key={`${g.by}|${g.key}`} className="border-t border-line2">
                      <td className="min-w-[120px] py-1.5 pr-3">{groupName(g)}</td>
                      <td className={cx('whitespace-nowrap py-1.5 pr-3', VERDICT[g.verdict][1])}>{VERDICT[g.verdict][0]}</td>
                      <td className="tnum whitespace-nowrap py-1.5 pr-3 text-right">{g.lo == null ? '—' : `${gain(g.gain)} (${gain(g.lo)} to ${gain(g.hi!)})`}</td>
                      <td className="tnum whitespace-nowrap py-1.5 pr-3 text-right">{fig(g.live)}</td>
                      <td className="tnum whitespace-nowrap py-1.5 pr-3 text-right">{fig(g.cand)}</td>
                      <td className="tnum py-1.5 text-right">{g.n.toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
              {groups.length > shown.length || all ? (
                <button className="text-ai underline" onClick={() => setAll(!all)}>
                  {all ? 'Show fewer groups' : `Show all ${groups.length} groups`}
                </button>
              ) : null}
              <span>
                {customs ? plural(r.bench.n, 'held-out clearance') : plural(r.bench.n, 'held-out delivery', 'held-out deliveries')} from: {r.bench.label}
                {r.bench.simulated && !/simulated/i.test(r.bench.label) ? ' (practice data)' : ''}. A group needs {GROUP_MIN}.
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
