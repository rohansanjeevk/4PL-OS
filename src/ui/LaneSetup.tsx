// Master data → Lanes (#370): the routes this workspace plans orders, prices quotes and takes portal requests on.
// An admin defines a lane as legs (mode, from, to, planned transit hours); each write is a REF_LANE_SET event, checked
// by `laneErrors` first. The sandbox also lists the simulator's sample lanes; the live workspace starts with none.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOC, LOCATIONS, MODE_LABEL } from '@/kernel/ref';
import { allLanes, filterLanes, isSampleLane, laneById, laneDuration, laneErrors, LANE_MODES, MAX_LEGS, type Lane, type LaneLeg, type LaneQueue } from '@/kernel/lanes';
import type { Mode } from '@/kernel/types';
import { refId } from '@/kernel/work';
import { useUi } from './Shell';
import { Btn, cx, ModeIcon } from './bits';
import { dur } from './format';
import { laneWarnings, windowText, WEATHER_KIND_LABEL } from '@/kernel/weather';
import { fromFeed } from '@/kernel/openmeteo';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { WeatherCredit } from './WeatherFeed';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';

/** Said by any screen that needs lanes when the workspace has none yet. */
export function NoLanesNote({ className }: { className?: string }) {
  const k = useKernel();
  const ui = useUi();
  return (
    <div className={cx('text-[12.5px] text-amber', className)} role="note">
      No lanes are set up in this workspace yet{k.workspace === 'live' ? ': the live workspace starts with none' : ''}. An admin adds them in Network → Master data → Lanes.{' '}
      <button type="button" className="underline" onClick={() => ui.go('network')}>
        Open Network
      </button>
    </div>
  );
}

type LegDraft = { mode: Mode; from: string; to: string; hours: string; customs: boolean };
const blankLeg = (from = ''): LegDraft => ({ mode: 'road', from, to: '', hours: '', customs: false });
const toLeg = (d: LegDraft): LaneLeg => {
  const h = d.hours.trim() === '' ? NaN : Number(d.hours);
  if (d.mode === 'warehouse') return { mode: 'warehouse', from: d.from, to: d.from, transitH: 0, dwellH: h };
  return { mode: d.mode, from: d.from, to: d.to, transitH: h, ...(d.customs ? { customs: true } : {}) };
};

/** The lane form and the list of lanes in this workspace. */
export function LaneBook() {
  const k = useKernel();
  const live = k.workspace === 'live';
  const [label, setLabel] = useState('');
  const [client, setClient] = useState('');
  const [legs, setLegs] = useState<LegDraft[]>([blankLeg()]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const [queue, setQueue] = useState<LaneQueue>('all');
  const lanes = allLanes();
  const queueOptions: readonly QueueOption<LaneQueue>[] = [
    ['team', 'Added by the team', 'Queue: lanes added by the team', filterLanes(lanes, 'team').length],
    ['sample', 'Sample', 'Queue: sample lanes', filterLanes(lanes, 'sample').length],
    ['client', 'For a client', 'Queue: lanes for a client', filterLanes(lanes, 'client').length],
    ['any', 'Any client', 'Queue: lanes for any client', filterLanes(lanes, 'any').length],
    ['all', 'All lanes', 'Queue: every lane', filterLanes(lanes, 'all').length],
  ];
  const shown = queueShown(lanes, filterLanes(lanes, queue), queueOptions.map(([, , , count]) => count));
  // weather warned ahead on each lane (#418), from the warnings on the radar screen
  const wx = useMemo(() => laneWarnings(k.weatherWarnings, lanes, Date.now()), [k.weatherWarnings, lanes]);
  const draft: Lane = {
    id: refId(label.trim() || 'LANE', (id) => !!laneById(id)),
    label: label.trim(),
    legs: legs.map(toLeg),
    ...(client ? { clients: [client] } : {}),
  };
  const errors = laneErrors(draft);
  const allowed = k.canWrite && k.can('REF_LANE_SET');
  const setLeg = (i: number, p: Partial<LegDraft>) => setLegs(legs.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const places = [...LOCATIONS].sort((a, b) => a.name.localeCompare(b.name));
  const head = 'border-b border-line px-3 py-1.5 text-left text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line px-3 py-1.5 align-top';
  return (
    <div>
      <form
        aria-label="New lane"
        className="space-y-2 border-b border-line px-4 py-3 text-[12px]"
        onSubmit={async (e) => {
          e.preventDefault();
          setTried(true);
          setFail(null);
          if (errors.length || busy) return;
          setBusy(true);
          try {
            await k.saveLane(draft);
            setLabel('');
            setClient('');
            setLegs([blankLeg()]);
            setTried(false);
          } catch (err) {
            setFail((err as Error)?.message ?? String(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="max-w-[95ch] text-muted">
          A lane is a fixed route: its legs, how each moves and the planned hours in transit. Orders are planned on lanes, quotes are priced on them and clients ask for quotes on them. {live ? 'The live workspace starts with no lanes.' : 'The sample lanes stay available in the sandbox.'}
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-muted">
            Lane name
            <input className={cx(field, 'mt-0.5 block w-60')} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Import ocean Shanghai to Bhiwandi" />
          </label>
          <label className="text-muted">
            For
            <select className={cx(field, 'mt-0.5 block')} value={client} onChange={(e) => setClient(e.target.value)}>
              <option value="">Any client</option>
              {CLIENTS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ol className="space-y-1.5">
          {legs.map((l, i) => (
            <li key={i} aria-label={`Lane leg ${i + 1}`} className="flex flex-wrap items-end gap-2">
              <span className="tnum w-12 pb-1.5 text-muted">Leg {i + 1}</span>
              <label className="text-muted">
                Mode
                <select aria-label="Mode" className={cx(field, 'mt-0.5 block')} value={l.mode} onChange={(e) => setLeg(i, { mode: e.target.value as Mode, customs: false })}>
                  {LANE_MODES.map((m) => (
                    <option key={m} value={m}>
                      {MODE_LABEL[m]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-muted">
                {l.mode === 'warehouse' ? 'Site' : 'From'}
                <select aria-label={l.mode === 'warehouse' ? 'Site' : 'From'} className={cx(field, 'mt-0.5 block w-48')} value={l.from} onChange={(e) => setLeg(i, { from: e.target.value })}>
                  <option value="">Choose a place</option>
                  {places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {l.mode !== 'warehouse' && (
                <label className="text-muted">
                  To
                  <select aria-label="To" className={cx(field, 'mt-0.5 block w-48')} value={l.to} onChange={(e) => setLeg(i, { to: e.target.value })}>
                    <option value="">Choose a place</option>
                    {places.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="text-muted">
                {l.mode === 'warehouse' ? 'Hours in store' : 'Transit hours'}
                <input aria-label={l.mode === 'warehouse' ? 'Hours in store' : 'Transit hours'} className={cx(field, 'tnum mt-0.5 block w-24')} inputMode="decimal" value={l.hours} onChange={(e) => setLeg(i, { hours: e.target.value })} placeholder="e.g. 360" />
              </label>
              {(l.mode === 'ocean' || l.mode === 'air') && (
                <label className="flex items-center gap-1 pb-1.5 text-muted">
                  <input type="checkbox" checked={l.customs} onChange={(e) => setLeg(i, { customs: e.target.checked })} />
                  Customs clearance on arrival
                </label>
              )}
              {legs.length > 1 && (
                <Btn type="button" onClick={() => setLegs(legs.filter((_, j) => j !== i))}>
                  Remove leg
                </Btn>
              )}
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <Btn type="button" disabled={legs.length >= MAX_LEGS} onClick={() => setLegs([...legs, blankLeg(legs[legs.length - 1].mode === 'warehouse' ? legs[legs.length - 1].from : legs[legs.length - 1].to)])}>
            Add a leg
          </Btn>
          <Btn busy={!!busy} kind="solid" type="submit" disabled={busy || !allowed} title={allowed ? undefined : 'Only an admin can change lanes.'}>
            {busy ? 'Saving…' : 'Save lane'}
          </Btn>
          {!allowed && <span className="text-muted">Only an admin can change lanes.</span>}
        </div>
        {tried && errors.length > 0 && (
          <ul className="list-disc rounded-[4px] bg-amberbg py-1.5 pl-6 pr-3 text-amber" aria-label="What to fix">
            {errors.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
        {fail && <p className="text-red">{fail}</p>}
      </form>
      {lanes.length === 0 ? (
        <p className="px-4 py-4 text-[12.5px] text-muted">No lanes yet. Add the first one above; orders, quotes and the client portal use them.</p>
      ) : (
        <>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={lanes.length} shown={shown.length} groupLabel="Lanes queue" countTestId="lanes-queue-count" className="px-4 pt-2" />
          {shown.length === 0 && <p className="px-4 py-3 text-[12.5px] text-muted">No lanes in this queue.</p>}
          {shown.length > 0 && (
            <div className="scroll-x">
              <table className="w-full text-[13px]" aria-label="Lanes">
          <thead>
            <tr>
              <th className={head}>Lane</th>
              <th className={head}>Route</th>
              <th className={head}>Planned door to door</th>
              <th className={head}>For</th>
              <th className={head}>Source</th>
              <th className={head} />
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => {
              const sample = isSampleLane(l.id);
              return (
                <tr key={l.id}>
                  <td className={cell}>
                    {l.label} <span className="mono text-[11.5px] text-faint">{l.id}</span>
                    {wx.get(l.id)?.map((w) => (
                      <div key={w.id} className="text-[11.5px] text-amber">
                        Weather warned: {WEATHER_KIND_LABEL[w.kind].toLowerCase()} ({w.level}) on {w.region}, {windowText(w.from, w.to)}
                        {fromFeed(w as { via?: string }) && (
                          <>
                            {' '}
                            (a forecast, <WeatherCredit />)
                          </>
                        )}
                      </div>
                    ))}
                  </td>
                  <td className={cell}>
                    <span className="inline-flex flex-wrap items-center gap-1">
                      {LOC[l.legs[0].from]?.name ?? l.legs[0].from}
                      {l.legs.map((x, i) => (
                        <span key={i} className="inline-flex items-center gap-1">
                          <ModeIcon m={x.mode} className="text-faint" />
                          {x.mode !== 'warehouse' && (LOC[x.to]?.name ?? x.to)}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className={cx(cell, 'tnum')}>{dur(laneDuration(l.id))}</td>
                  <td className={cell}>{l.clients?.length ? l.clients.map((c) => CLIENT[c]?.short ?? c).join(', ') : 'Any client'}</td>
                  <td className={cell}>
                    <span className={cx('rounded-[3px] px-1.5 py-0.5 text-[11px]', sample ? 'bg-hover text-muted' : 'bg-okbg text-ok')}>{sample ? 'Sample' : 'Added by the team'}</span>
                  </td>
                  <td className={cx(cell, 'text-right')}>
                    {!sample && (
                      <Btn disabled={!allowed} onClick={() => k.saveLane(l, true)} title="Takes it out of lists. Orders and loads already planned keep it.">
                        Remove
                      </Btn>
                    )}
                  </td>
                </tr>
              );
            })}
              </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
