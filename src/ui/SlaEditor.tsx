import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT_PROFILES, MODE_SLA, defaultModeSla, defaultProfile, type ClientProfile, type ModeThresholds } from '@/kernel/sla';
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
        {k.canWrite && (
          <Btn className="ml-auto" onClick={() => setEdit((v) => !v)}>
            {edit ? 'Done' : 'Edit thresholds'}
          </Btn>
        )}
      </div>
      <p className="mt-0.5 text-[12px] text-muted">Benchmarked defaults until your team changes them. A change applies to every open shipment and exception at once, and is recorded with who made it.</p>
      <table className="mt-2 w-full text-[12.5px]" aria-label="SLA thresholds by mode">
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
      <h2 className={cx(h2, 'mt-5')}>Exception clocks by client tier</h2>
      <table className="mt-2 w-full text-[12.5px]" aria-label="Exception clocks by client tier">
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
