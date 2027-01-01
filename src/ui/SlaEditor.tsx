import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT_PROFILES, LANE_SLA, MODE_SLA, defaultModeSla, defaultProfile, filterLaneOverrides, laneSlaKey, type ClientProfile, type LaneOverrideQueue, type ModeThresholds } from '@/kernel/sla';
import { laneVolumes } from '@/kernel/rfq';
import { LOC } from '@/kernel/ref';
import { useMemo } from 'react';
import { CLIENTS } from '@/kernel/ref';
import type { Mode, Severity } from '@/kernel/types';
import { Btn, cx } from './bits';
import { day } from './format';

const SEV: Severity[] = ['critical', 'high', 'medium', 'low'];
const num = 'h-6 w-14 rounded-[4px] border border-line bg-raise px-1 text-right text-[16px] tnum sm:text-[12px]';
const hours = (v?: number) => (v == null ? '—' : `${v}h`);

/** SLA thresholds by mode and exception clocks by client tier, editable by the team. Every change is an event. */
export function SlaEditor() {
  const k = useKernel();
  const [edit, setEdit] = useState(false);
  const last = (scope: string, key: string) => [...k.slaLog].reverse().find((c) => c.scope === scope && c.key === key);
  const h2 = 'text-[13px] font-semibold';
  return (
    <div>
      <div className="mt-5 flex items-center gap-2">
        <h2 className={h2}>SLA thresholds by mode</h2>
        {k.can('SLA_SET') && (
          <Btn className="ml-auto" onClick={() => setEdit((v) => !v)}>
            {edit ? 'Done' : 'Edit thresholds'}
          </Btn>
        )}
      </div>
      <p className="mt-0.5 text-[12px] text-muted">Benchmarked defaults until your team changes them. A change applies to every open shipment and exception at once, and is recorded with who made it.</p>
      <div className="scroll-x mt-2">
        <table className="w-full text-[12.5px]" aria-label="SLA thresholds by mode">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 font-medium">Mode</th>
              <th className="py-1 font-medium">ETA drift</th>
              <th className="py-1 font-medium">Milestone grace</th>
              <th className="py-1 font-medium">Customs</th>
              <th className="py-1 font-medium">Silence</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(Object.keys(MODE_SLA) as Mode[]).map((m) =>
              edit ? (
                <ModeRow key={m} m={m} />
              ) : (
                <tr key={m} className="tnum border-t border-line2">
                  <td className="py-1 capitalize">{m}</td>
                  <td className="py-1">{hours(MODE_SLA[m].etaDriftH)}</td>
                  <td className="py-1">{hours(MODE_SLA[m].milestoneGraceH)}</td>
                  <td className="py-1">{hours(MODE_SLA[m].customsH)}</td>
                  <td className="py-1">{hours(MODE_SLA[m].silenceH)}</td>
                  <td className="py-1 text-[11.5px] text-muted">{changed(last('mode', m), k.nameOf)}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      <LaneSla edit={edit} />
      <h2 className={cx(h2, 'mt-5')}>Exception clocks by client tier</h2>
      <div className="scroll-x mt-2">
        <table className="w-full text-[12.5px]" aria-label="Exception clocks by client tier">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 font-medium">Tier</th>
              <th className="py-1 font-medium">Ack (crit / high / med / low)</th>
              <th className="py-1 font-medium">Resolve</th>
              <th className="py-1 font-medium">POD</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {Object.entries(CLIENT_PROFILES).map(([n, p]) =>
              edit ? (
                <TierRow key={n} tier={n} />
              ) : (
                <tr key={n} className="tnum border-t border-line2">
                  <td className="py-1 capitalize">
                    {n}{' '}
                    <span className="text-faint">
                      (
                      {CLIENTS.filter((c) => c.sla === n)
                        .map((c) => c.short)
                        .join(', ')}
                      )
                    </span>
                  </td>
                  <td className="py-1">{SEV.map((s) => p.ackH[s]).join(' / ')}h</td>
                  <td className="py-1">{SEV.map((s) => p.resolveH[s]).join(' / ')}h</td>
                  <td className="py-1">{p.podH}h</td>
                  <td className="py-1 text-[11.5px] text-muted">{changed(last('tier', n), k.nameOf)}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
const changed = (c: { at: number; actor: string; reset: boolean } | undefined, nameOf: (id: string) => string) => (c ? `${c.reset ? 'reset' : 'changed'} ${day(c.at)} by ${nameOf(c.actor)}` : 'default');

function ModeRow({ m }: { m: Mode }) {
  const k = useKernel();
  const cur = MODE_SLA[m];
  const [v, setV] = useState<Record<keyof ModeThresholds, string>>({
    etaDriftH: String(cur.etaDriftH),
    milestoneGraceH: String(cur.milestoneGraceH),
    customsH: cur.customsH != null ? String(cur.customsH) : '',
    silenceH: cur.silenceH != null ? String(cur.silenceH) : '',
  });
  const keys: (keyof ModeThresholds)[] = ['etaDriftH', 'milestoneGraceH', 'customsH', 'silenceH'];
  const parsed = Object.fromEntries(keys.filter((x) => v[x] !== '').map((x) => [x, Number(v[x])]));
  const valid = Object.values(parsed).every((x) => Number.isFinite(x) && x > 0 && x <= 2160);
  const dirty = keys.some((x) => (v[x] === '' ? undefined : Number(v[x])) !== cur[x]);
  const isDefault = JSON.stringify(cur) === JSON.stringify(defaultModeSla(m));
  return (
    <tr className="border-t border-line2">
      <td className="py-1 capitalize">{m}</td>
      {keys.map((x) => (
        <td key={x} className="py-1">
          <input
            className={num}
            inputMode="decimal"
            value={v[x]}
            placeholder="—"
            onChange={(e) => setV({ ...v, [x]: e.target.value })}
            aria-label={`${m} ${x}`}
            disabled={(x === 'customsH' || x === 'silenceH') && cur[x] == null && defaultModeSla(m)[x] == null}
          />
        </td>
      ))}
      <td className="space-x-1 py-1 text-right">
        <Btn kind="line" disabled={!dirty || !valid} onClick={() => k.setSla('mode', m, parsed)}>
          Save
        </Btn>
        {!isDefault && <Btn onClick={() => k.setSla('mode', m, null)}>Reset</Btn>}
      </td>
    </tr>
  );
}

function TierRow({ tier }: { tier: string }) {
  const k = useKernel();
  const cur = CLIENT_PROFILES[tier];
  const [ack, setAck] = useState(SEV.map((s) => String(cur.ackH[s])));
  const [res, setRes] = useState(SEV.map((s) => String(cur.resolveH[s])));
  const [pod, setPod] = useState(String(cur.podH));
  const all = [...ack, ...res, pod].map(Number);
  const valid = all.every((x) => Number.isFinite(x) && x > 0 && x <= 2160);
  const next: ClientProfile = {
    ackH: Object.fromEntries(SEV.map((s, i) => [s, Number(ack[i])])) as ClientProfile['ackH'],
    resolveH: Object.fromEntries(SEV.map((s, i) => [s, Number(res[i])])) as ClientProfile['resolveH'],
    podH: Number(pod),
  };
  const dirty = JSON.stringify(next) !== JSON.stringify(cur);
  const isDefault = JSON.stringify(cur) === JSON.stringify(defaultProfile(tier));
  const four = (vals: string[], set: (x: string[]) => void, what: string) => (
    <span className="flex gap-0.5">
      {vals.map((x, i) => (
        <input key={i} className={cx(num, 'w-11')} inputMode="decimal" value={x} onChange={(e) => set(vals.map((y, j) => (j === i ? e.target.value : y)))} aria-label={`${tier} ${what} ${SEV[i]}`} />
      ))}
    </span>
  );
  return (
    <tr className="border-t border-line2">
      <td className="py-1 capitalize">{tier}</td>
      <td className="py-1">{four(ack, setAck, 'acknowledge')}</td>
      <td className="py-1">{four(res, setRes, 'resolve')}</td>
      <td className="py-1">
        <input className={num} inputMode="decimal" value={pod} onChange={(e) => setPod(e.target.value)} aria-label={`${tier} POD`} />
      </td>
      <td className="space-x-1 py-1 text-right">
        <Btn kind="line" disabled={!dirty || !valid} onClick={() => k.setSla('tier', tier, next as unknown as Record<string, unknown>)}>
          Save
        </Btn>
        {!isDefault && <Btn onClick={() => k.setSla('tier', tier, null)}>Reset</Btn>}
      </td>
    </tr>
  );
}

const place = (id: string) => LOC[id]?.name ?? id;
/** Lane overrides (#99): a lane can have its own ETA drift, milestone grace and customs time; every other lane uses its mode's. */
function LaneSla({ edit }: { edit: boolean }) {
  const k = useKernel();
  const lanes = useMemo(() => {
    const now = Date.now();
    return laneVolumes(k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : k.shipments.values(), now - 120 * 864e5, now + 60 * 864e5).slice(0, 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.archived, k.shipments]);
  const [lk, setLk] = useState('');
  const [v, setV] = useState({ etaDriftH: '', milestoneGraceH: '', customsH: '' });
  const rows = Object.entries(LANE_SLA);
  const [queue, setQueue] = useState<LaneOverrideQueue>('all');
  const shown = filterLaneOverrides(rows, queue);
  const key = lk || lanes[0]?.key || '';
  const [mode, from, to] = key.split('|') as [Mode, string, string];
  const parsed = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '').map(([a, x]) => [a, Number(x)]));
  const valid = Object.keys(parsed).length > 0 && Object.values(parsed).every((x) => Number.isFinite(x) && x > 0 && x <= 2160);
  const last = (key: string) => [...k.slaLog].reverse().find((c) => c.scope === 'lane' && c.key === key);
  return (
    <section aria-label="Lane SLA overrides">
      <h2 className="mt-5 text-[13px] font-semibold">Lane overrides</h2>
      <p className="mt-0.5 text-[12px] text-muted">A lane with its own values uses them for delays, overdue milestones and customs time; every other lane uses its mode’s values above.</p>
      {rows.length ? (
        <>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(
            [
              ['customs', 'Sets customs', 'Queue: lane overrides setting customs time'],
              ['drift', 'Sets ETA drift', 'Queue: lane overrides setting ETA drift'],
              ['grace', 'Sets grace', 'Queue: lane overrides setting milestone grace'],
              ['every', 'Sets every value', 'Queue: lane overrides setting every value'],
              ['all', 'All overrides', 'Queue: every lane override'],
            ] as const
          ).map(([v, label, aria]) => (
            <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted">
            {shown.length} of {rows.length} shown
          </span>
        </div>
        {shown.length === 0 && <p className="mt-1 text-[12px] text-muted">No lane override in this queue.</p>}
        <div className="scroll-x mt-2">
          <table className="w-full text-[12.5px]" aria-label="Lane SLA overrides table">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 font-medium">Lane</th>
                <th className="py-1 font-medium">ETA drift</th>
                <th className="py-1 font-medium">Milestone grace</th>
                <th className="py-1 font-medium">Customs</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map(([key, o]) => {
                const [m, f, t] = key.split('|');
                return (
                  <tr key={key} className="tnum border-t border-line2">
                    <td className="py-1">
                      <span className="capitalize">{m}</span> {place(f)} → {place(t)}
                    </td>
                    <td className="py-1">{hours(o.etaDriftH)}</td>
                    <td className="py-1">{hours(o.milestoneGraceH)}</td>
                    <td className="py-1">{hours(o.customsH)}</td>
                    <td className="py-1 text-[11.5px] text-muted">
                      {changed(last(key), k.nameOf)}
                      {edit && (
                        <button className="ml-2 hover:text-ink" onClick={() => k.setSla('lane', key, null)}>
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      ) : (
        <p className="mt-1 text-[12px] text-muted">No lane has its own values yet.</p>
      )}
      {edit && lanes.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
          <select className="h-7 rounded-[4px] border border-line bg-raise px-2" aria-label="Lane for an override" value={key} onChange={(e) => setLk(e.target.value)}>
            {lanes.map((l) => (
              <option key={l.key} value={l.key}>
                {l.mode} {place(l.from)} → {place(l.to)}
              </option>
            ))}
          </select>
          {(['etaDriftH', 'milestoneGraceH', 'customsH'] as const).map((x) => (
            <label key={x} className="flex items-center gap-1 text-muted">
              {x === 'etaDriftH' ? 'ETA drift' : x === 'milestoneGraceH' ? 'Milestone grace' : 'Customs'}
              <input className={num} inputMode="decimal" aria-label={`Lane ${x}`} placeholder={String(MODE_SLA[mode]?.[x] ?? '')} value={v[x]} onChange={(e) => setV({ ...v, [x]: e.target.value })} />h
            </label>
          ))}
          <Btn kind="line" disabled={!valid || !key} onClick={async () => { await k.setSla('lane', laneSlaKey(mode, from, to), parsed); setV({ etaDriftH: '', milestoneGraceH: '', customsH: '' }); }}>
            Save lane values
          </Btn>
        </div>
      )}
    </section>
  );
}
