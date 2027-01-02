// Cargo sensor screens (#197): the readings on a shipment with the limits they are judged against, the limits a
// person sets for a shipment or a client, and the readings beside a claim. The judging is in kernel/sensors.ts.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { sensorSummary } from '@/kernel/metrics';
import { CLIENT_SENSOR_LIMITS, SAMPLE_LIMITS, describe, excursions, filterClientLimits, legAt, limitsOf, readingsOf, type ClientLimitsQueue } from '@/kernel/sensors';
import { EMPTY_FORM, formOf, limitsFromForm, limitsText, sensorView, thin, type LimitsForm, type MeasureSeries, type SensorView } from '@/kernel/sensorview';
import { allowsEvent } from '@/kernel/roles';
import { practiceSensorLastReadings } from '@/kernel/sensorpractice';
import { deviceErrors, linkWords, type LinkedDevice } from '@/kernel/sensorlinks';
import { CLIENT, CLIENTS } from '@/kernel/ref';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { abs } from './format';
import { practiceUploadTime } from './practiceSensorTime';
import { PracticeSensorArrival } from './PracticeSensorArrival';

const LINE = '#257de0';
const W = 560,
  Hh = 120,
  L = 44,
  R = 10,
  T = 8,
  B = 20;

const tick = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtV = (v: number, unit: string) => `${Math.round(v * 10) / 10} ${unit}`;

function MeasureChart({ m, from, to }: { m: MeasureSeries; from: number; to: number }) {
  const span = Math.max(1, to - from);
  const pad = (m.max - m.min) * 0.1 || 1;
  const lo = m.min - pad,
    hi = m.max + pad;
  const x = (t: number) => L + ((t - from) / span) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (Hh - T - B);
  const pts = thin(m.points);
  // one line per device: a second logger must not be joined to the first
  const byDev = new Map<string, typeof pts>();
  for (const p of pts) byDev.set(p.deviceId, [...(byDev.get(p.deviceId) ?? []), p]);
  const bandTop = m.hi != null ? y(m.hi) : T;
  const bandBottom = m.lo != null ? y(m.lo) : Hh - B;
  const hasBand = m.lo != null || m.hi != null;
  const markers = thin(m.points, 80);
  return (
    <figure className="mt-2" data-testid="sensor-chart" data-measure={m.spec.key}>
      <figcaption className="text-[12px] font-medium">
        {m.spec.label}
        <span className="font-normal text-muted">
          {' '}
          · {m.points.length} readings, {fmtV(Math.min(...m.points.map((p) => p.v)), m.spec.unit)} to {fmtV(Math.max(...m.points.map((p) => p.v)), m.spec.unit)}
          {hasBand ? ` · allowed ${m.lo != null && m.hi != null ? `${m.lo} to ${m.hi}` : m.hi != null ? `up to ${m.hi}` : `from ${m.lo}`} ${m.spec.unit}` : ' · no limit set'}
        </span>
      </figcaption>
      <svg width="100%" viewBox={`0 0 ${W} ${Hh}`} role="img" aria-label={`${m.spec.label} readings over time${hasBand ? ' with the allowed band' : ''}`}>
        {hasBand && (
          <rect x={L} width={W - L - R} y={bandTop} height={Math.max(0, bandBottom - bandTop)} fill="currentColor" fillOpacity={0.06}>
            <title>Allowed band</title>
          </rect>
        )}
        {[m.lo, m.hi].map((v, i) => (v == null ? null : <line key={i} x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="4 3" />))}
        {[lo + pad, hi - pad].map((v, i) => (
          <text key={i} x={L - 6} y={y(v) + 4} textAnchor="end" fontSize={10.5} fill="currentColor" fillOpacity={0.55}>
            {Math.round(v * 10) / 10}
          </text>
        ))}
        {[from, to].map((t, i) => (
          <text key={i} x={x(t)} y={Hh - 5} textAnchor={i ? 'end' : 'start'} fontSize={10.5} fill="currentColor" fillOpacity={0.55}>
            {tick(t)}
          </text>
        ))}
        {m.excursions.map((e, i) => (
          <rect key={`x${i}`} x={x(e.from)} width={Math.max(2, x(e.to) - x(e.from))} y={T} height={Hh - T - B} fill="var(--red, #d93025)" fillOpacity={0.16} data-testid="sensor-excursion">
            <title>{describe(e)}</title>
          </rect>
        ))}
        {[...byDev.values()].map((ps, i) => (
          <path key={i} d={`M${ps.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('L')}`} fill="none" stroke={LINE} strokeWidth={1.5} strokeOpacity={i ? 0.6 : 1} />
        ))}
        {markers.map((p, i) => (
          <circle key={i} cx={x(p.t)} cy={y(p.v)} r={4} fill="transparent">
            <title>
              {tick(p.t)}: {fmtV(p.v, m.spec.unit)} from {p.deviceId}
            </title>
          </circle>
        ))}
      </svg>
    </figure>
  );
}

function DoorStrip({ v }: { v: SensorView }) {
  if (!v.doorOpen.length && !v.openings.length) return null;
  const span = Math.max(1, v.to - v.from);
  const x = (t: number) => L + ((t - v.from) / span) * (W - L - R);
  return (
    <figure className="mt-2">
      <figcaption className="text-[12px] font-medium">
        Door
        <span className="font-normal text-muted">
          {' '}
          · {v.doorOpen.length} open reading{v.doorOpen.length === 1 ? '' : 's'}
          {v.openings.length ? `, ${v.openings.length} judged as opened in transit` : ''}
        </span>
      </figcaption>
      <svg width="100%" viewBox={`0 0 ${W} 22`} role="img" aria-label="Door openings over time">
        <line x1={L} x2={W - R} y1={11} y2={11} stroke="currentColor" strokeOpacity={0.15} />
        {v.doorOpen.map((t, i) => (
          <rect key={i} x={x(t) - 1} y={4} width={2} height={14} fill={LINE}>
            <title>Door open at {tick(t)}</title>
          </rect>
        ))}
        {v.openings.map((e, i) => (
          <rect key={`o${i}`} x={x(e.from) - 3} y={2} width={Math.max(6, x(e.to) - x(e.from) + 6)} height={18} fill="var(--red, #d93025)" fillOpacity={0.2} data-testid="sensor-excursion">
            <title>{describe(e)}</title>
          </rect>
        ))}
      </svg>
    </figure>
  );
}

/** The readings as charts: one per measure, the allowed band shaded and excursions marked. */
export function SensorCharts({ v }: { v: SensorView }) {
  return (
    <div>
      {v.measures.map((m) => (
        <MeasureChart key={m.spec.key} m={m} from={v.from} to={v.to} />
      ))}
      <DoorStrip v={v} />
    </div>
  );
}

const field = 'h-6 w-16 rounded-[4px] border border-line bg-raise px-1 text-right text-[16px] tnum sm:text-[12px]';

function LimitsFields({ f, set }: { f: LimitsForm; set: (f: LimitsForm) => void }) {
  const box = (key: keyof Omit<LimitsForm, 'doorAlarm'>, label: string, unit: string) => (
    <label className="flex items-center gap-1.5">
      <span className="text-muted">{label}</span>
      <input aria-label={label} inputMode="decimal" className={field} value={f[key]} onChange={(e) => set({ ...f, [key]: e.target.value })} />
      <span className="text-muted">{unit}</span>
    </label>
  );
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px]">
      {box('tempMinC', 'Lowest temperature', '°C')}
      {box('tempMaxC', 'Highest temperature', '°C')}
      {box('humidityMaxPct', 'Highest humidity', '%')}
      {box('shockMaxG', 'Largest shock', 'g')}
      {box('lightMaxLux', 'Most light inside', 'lux')}
      {box('graceMin', 'Minutes allowed outside', 'min')}
      <label className="flex items-center gap-1.5">
        <input type="checkbox" checked={f.doorAlarm} onChange={(e) => set({ ...f, doorAlarm: e.target.checked })} />
        <span>Door must stay closed in transit</span>
      </label>
    </div>
  );
}

/** The cargo sensor section on a shipment: device, readings, the limits and where they came from. */
export function ShipmentSensors({ s, live, now }: { s: ShipmentState; live: boolean; now: number }) {
  const k = useKernel();
  const v = useMemo(() => sensorView(s, now), [s, now]);
  const practiceLast = useMemo(() => practiceSensorLastReadings(s, now, k.workspace === 'sandbox' && k.canSimulate), [s, now, k.workspace, k.canSimulate]);
  const own = useMemo(() => [...s.events].reverse().find((e) => e.type === 'SENSOR_LIMITS_SET' && e.scope === 'shipment' && e.key === s.id), [s.events, s.id]);
  const clientLimits = CLIENT_SENSOR_LIMITS[s.plan.clientId];
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState<LimitsForm>(EMPTY_FORM);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const canSet = live && k.canWrite && k.can('SENSOR_LIMITS_SET');
  const hasOwn = !!own && own.type === 'SENSOR_LIMITS_SET' && !!own.limits;
  // the database links a device to a live-workspace shipment only (link_sensor), so the sandbox offers no link
  const canLink = live && k.canWrite && !!k.sensors && k.workspace === 'live';
  if (!v && !hasOwn && !clientLimits && !canSet && !canLink) return null;
  const run = async (fn: () => Promise<void>, ok: string) => {
    try {
      await fn();
      setMsg({ ok: true, t: ok });
      setEdit(false);
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) });
    }
  };
  const save = () => {
    const r = limitsFromForm(f);
    if (r.errors.length) return setMsg({ ok: false, t: r.errors.join(' ') });
    return run(() => k.setSensorLimits('shipment', s.id, r.limits), 'Limits saved for this shipment. Its readings are judged against them from now on.');
  };
  const clear = () => run(() => k.setSensorLimits('shipment', s.id, null), clientLimits ? `This shipment's limits cleared: it follows ${CLIENT[s.plan.clientId]?.name ?? 'its client'}'s limits again.` : "This shipment's limits cleared: its readings are no longer judged.");
  const applied = limitsOf(s);
  const lim = applied?.limits ?? null;
  const from = applied?.from ?? null;
  const simulated = !!s.plan.sim || (v?.devices.some((d) => d.startsWith('SIM-')) ?? false);
  return (
    <section className="border-t border-line px-4 py-3" aria-label="Cargo sensors" data-testid="shipment-sensors">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-[12.5px] font-semibold">Cargo sensors</h3>
        {v ? (
          <span className="text-[12px] text-muted">
            {v.readings} readings from {v.devices.join(', ')}, {abs(v.from)} to {abs(v.to)}
            {simulated ? ' · practice readings, not real' : ''}
          </span>
        ) : (
          <span className="text-[12px] text-muted">No readings from a tracker on this shipment yet.</span>
        )}
      </div>
      <PracticeSensorArrival shipment={s} now={now} canSimulate={k.workspace === 'sandbox' && k.canSimulate} />
      <p className="mt-1 text-[12.5px]" data-testid="sensor-limits-source">
        {lim ? (
          <>
            Judged against {limitsText(lim)}, {from === 'shipment' ? "this shipment's own limits" : `${CLIENT[s.plan.clientId]?.name ?? s.plan.clientId}'s limits`}.
          </>
        ) : (
          <span className="text-muted">No limits apply, so nothing here raises an exception. A limit is never guessed.</span>
        )}
      </p>
      {v?.last && (
        <p className="text-[12px] text-muted">
          Last reading {abs(v.last.t)} on leg {legAt(s, v.last.t)}
          {v.last.tempC != null ? `: ${v.last.tempC} °C` : ''}
          {v.last.humidityPct != null ? `, ${v.last.humidityPct} % humidity` : ''}.
        </p>
      )}
      {practiceLast && practiceLast.length > 0 && <section className="mt-2 text-[12px]" aria-label="Practice tracker latest readings" data-testid="sensor-practice-last">
        <p className="text-muted">Practice tracker history: sample reading and upload times and the longest interval between consecutive distinct sample readings. These observations do not establish an outage, expected reporting frequency, device health or cargo condition.</p>
        <ul>{practiceLast.map((r) => <li key={r.deviceId}>{r.deviceId} · {r.count} distinct sample {r.count === 1 ? 'reading time' : 'reading times'} · first sample reading {Math.abs(r.firstAt) <= 8.64e15 ? abs(r.firstAt) : 'unavailable'} · last sample reading {abs(r.at)} · last sample upload recorded {practiceUploadTime(r.uploadedAt)} · {r.longestInterval ? `longest recorded interval ${(r.longestInterval.ms / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} seconds, ${practiceUploadTime(r.longestInterval.from)} to ${practiceUploadTime(r.longestInterval.to)}` : 'at least two distinct reading times needed for an interval'}</li>)}</ul>
      </section>}
      {v && <SensorCharts v={v} />}
      {canSet && !edit && (
        <div className="mt-2 flex gap-2">
          <Btn
            onClick={() => {
              setF(formOf(hasOwn && own?.type === 'SENSOR_LIMITS_SET' ? own.limits : (lim ?? null)));
              setEdit(true);
              setMsg(null);
            }}
          >
            {hasOwn ? 'Change limits for this shipment' : 'Set limits for this shipment'}
          </Btn>
          {hasOwn && <Btn onClick={clear}>Clear this shipment's limits</Btn>}
        </div>
      )}
      {canSet && edit && (
        <div className="mt-2 space-y-2 rounded-[4px] border border-line bg-raise p-2.5">
          <LimitsFields f={f} set={setF} />
          <div className="flex gap-2">
            <Btn kind="solid" onClick={save}>
              Save limits
            </Btn>
            <Btn onClick={() => setEdit(false)}>Cancel</Btn>
          </div>
        </div>
      )}
      {msg && (
        <p role="status" className={cx('mt-1 text-[12px]', msg.ok ? 'text-muted' : 'text-red')}>
          {msg.t}
        </p>
      )}
      {canLink && <Trackers shipmentId={s.id} />}
    </section>
  );
}

/** Trackers travelling with a live shipment (#239): link one, move one here from another shipment, or stop one. Standalone, signed in. */
function Trackers({ shipmentId }: { shipmentId: string }) {
  const k = useKernel();
  const api = k.sensors;
  const [all, setAll] = useState<LinkedDevice[]>([]);
  const [device, setDevice] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(async () => {
    if (!api) return;
    try {
      setAll(await api.devices());
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) });
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!api) return null;
  const here = all.filter((d) => d.shipmentId === shipmentId);
  const act = async (fn: () => Promise<void>, ok: string) => {
    try {
      await fn();
      setMsg({ ok: true, t: ok });
      await load();
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) });
    }
  };
  const errs = device.trim() ? deviceErrors(device) : [];
  return (
    <div className="mt-3 border-t border-line2 pt-2" data-testid="sensor-trackers">
      <div className="text-[12.5px] font-medium">Trackers on this shipment</div>
      {here.length ? (
        <ul className="mt-1 text-[12.5px]">
          {here.map((d) => (
            <li key={d.deviceId} className="flex items-center gap-2 py-0.5">
              <span>{d.deviceId}</span>
              <span className="text-[12px] text-muted">linked {abs(d.linkedAt)}</span>
              <Btn kind="line" onClick={() => act(() => api.unlink(d.deviceId), `${d.deviceId} stopped: its later readings go to Intake until it is linked again.`)}>
                Stop
              </Btn>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[12px] text-muted">No tracker linked. Readings from a tracker linked to nothing wait in Intake.</p>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <input aria-label="Device id" className="h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" value={device} maxLength={80} placeholder="Device id" onChange={(e) => setDevice(e.target.value)} />
        <Btn kind="solid" disabled={!device.trim() || errs.length > 0} onClick={() => act(() => api.link(device, shipmentId), linkWords(device, shipmentId, all).replace('will be recorded', 'are now recorded')).then(() => setDevice(''))}>
          Link tracker
        </Btn>
        {device.trim() && <span className="text-[12px] text-muted">{errs.length ? errs[0] : linkWords(device, shipmentId, all)}</span>}
      </div>
      {msg && (
        <p role="status" className={cx('mt-1 text-[12px]', msg.ok ? 'text-muted' : 'text-red')}>
          {msg.t}
        </p>
      )}
    </div>
  );
}

/** The readings for a claim's leg, beside its evidence. Nothing when the leg has none. */
export function ClaimSensors({ s, legSeq }: { s: ShipmentState; legSeq: number }) {
  const v = useMemo(() => sensorView(s, Infinity, legSeq), [s, legSeq]);
  if (!v) return null;
  return (
    <div data-testid="claim-sensors">
      <div className="text-[12.5px] font-medium">Sensor readings on leg {legSeq}</div>
      <p className="text-[12px] text-muted">
        {v.readings} readings from {v.devices.join(', ')}
        {v.limits ? `, judged against ${limitsText(v.limits)}` : ', with no limits set'}
        {v.devices.some((d) => d.startsWith('SIM-')) ? '. Practice readings, not real.' : '.'}
      </p>
      <SensorCharts v={v} />
    </div>
  );
}

/** Each client's cargo sensor limits, set by admins; in the sandbox, practice readings for the sample cold-chain client. */
export function SensorLimitsEditor() {
  const k = useKernel();
  const [client, setClient] = useState<string | null>(null);
  const [f, setF] = useState<LimitsForm>(EMPTY_FORM);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const isAdmin = k.canWrite && allowsEvent(k.role, { type: 'SENSOR_LIMITS_SET', scope: 'client' });
  const [queue, setQueue] = useState<ClientLimitsQueue>('all');
  const set = Object.entries(CLIENT_SENSOR_LIMITS);
  const queueOptions: readonly QueueOption<ClientLimitsQueue>[] = [
    ['temp', 'Temperature', 'Queue: clients whose temperature is judged', filterClientLimits(set, 'temp').length],
    ['humidity', 'Humidity', 'Queue: clients whose humidity is judged', filterClientLimits(set, 'humidity').length],
    ['shock', 'Shock', 'Queue: clients whose shock is judged', filterClientLimits(set, 'shock').length],
    ['door', 'Door or light', 'Queue: clients whose door or light is judged', filterClientLimits(set, 'door').length],
    ['all', 'All clients', 'Queue: every client with sensor limits', filterClientLimits(set, 'all').length],
  ];
  const shown = queueShown(set, filterClientLimits(set, queue), queueOptions.map(([, , , count]) => count));
  const last = (id: string) => [...k.events].reverse().find((e) => e.type === 'SENSOR_LIMITS_SET' && e.scope === 'client' && e.key === id);
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      setMsg({ ok: true, t: await fn() });
      setClient(null);
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    if (!client) return;
    const r = limitsFromForm(f);
    if (r.errors.length) return setMsg({ ok: false, t: r.errors.join(' ') });
    return run(async () => {
      await k.setSensorLimits('client', client, r.limits);
      return `Limits saved for ${CLIENT[client]?.name ?? client}. Its shipments without their own limits are judged against them from now on.`;
    });
  };
  const hasSample = k.events.some((e) => e.type === 'SENSOR_READINGS' && e.provider === 'sample');
  const sum = useMemo(
    () =>
      sensorSummary(
        k.list.map((sh) => {
          const rs = readingsOf(sh, k.now);
          return { readings: rs.length, devices: [...new Set(rs.map((r) => r.deviceId))], judged: !!limitsOf(sh), excursions: rs.length ? excursions(sh, k.now).length : 0 };
        }),
      ),
    [k.list, k.now],
  );
  return (
    <div data-testid="sensor-limits">
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <h2 className="text-[13px] font-semibold">Cargo sensor limits by client</h2>
        {k.canSimulate && (
          <Btn
            className="ml-auto"
            disabled={busy || !k.canWrite}
            title={`Practice tracker readings on the 12 most recently started simulated ${CLIENT[SAMPLE_LIMITS.clientId]?.name ?? 'sample'} shipments, with practice limits`}
            onClick={() => run(async () => `${(await k.simSensors()).toLocaleString('en-IN')} practice readings written. They are simulated and stay in the sandbox.`)}
          >
            {hasSample ? 'Refresh sample readings' : 'Add sample readings'}
          </Btn>
        )}
      </div>
      <p className="mt-0.5 text-[12px] text-muted">
        Readings from a tracker are judged against the shipment's own limits, or its client's when it has none. A client with no limits has nothing judged. Only admins change a client's limits; anyone who runs shipments can set one shipment's.
        {k.canSimulate ? ' Sandbox: sample readings and limits are practice data, not real.' : ''}
      </p>
      {sum.shipments > 0 && (
        <p className="mt-1 text-[12.5px] text-muted" data-testid="sensor-summary">
          {sum.shipments} shipment{sum.shipments === 1 ? '' : 's'} with readings from {sum.trackers} tracker{sum.trackers === 1 ? '' : 's'} ({sum.readings.toLocaleString('en-IN')} readings) · {sum.judged} judged against limits
          {sum.unjudged ? ` · ${sum.unjudged} with readings but no limits, so nothing on ${sum.unjudged === 1 ? 'it' : 'them'} is judged` : ''}
          {sum.excursions ? ` · ${sum.excursions} excursion${sum.excursions === 1 ? '' : 's'} on ${sum.shipmentsWithExcursions} shipment${sum.shipmentsWithExcursions === 1 ? '' : 's'}` : ' · no excursions'}
          {k.canSimulate ? ' · practice readings are simulated' : ''}
        </p>
      )}
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={set.length} shown={shown.length} groupLabel="Cargo sensor limits queue" countTestId="sensor-limits-queue-count" className="mt-2" />
      <div className="overflow-x-auto">
      <table className="mt-2 w-full text-[12.5px]" aria-label="Cargo sensor limits by client">
        <tbody>
          {set.length === 0 && (
            <tr className="border-t border-line2">
              <td className="py-1 text-muted">No client has limits yet.</td>
            </tr>
          )}
          {set.length > 0 && shown.length === 0 && (
            <tr className="border-t border-line2">
              <td className="py-1 text-muted">No client in this queue.</td>
            </tr>
          )}
          {shown.map(([id, l]) => {
            const e = last(id);
            return (
              <tr key={id} className="border-t border-line2" data-testid="sensor-limits-row">
                <td className="py-1 pr-2">{CLIENT[id]?.name ?? id}</td>
                <td className="py-1 pr-2">{limitsText(l)}</td>
                <td className="py-1 text-[11.5px] text-muted">{e ? `set ${abs(e.recordedAt)} by ${k.nameOf(e.actor)}` : ''}</td>
                {isAdmin && (
                  <td className="py-1 text-right">
                    <button
                      className="text-[12px] text-ai hover:underline"
                      onClick={() => {
                        setClient(id);
                        setF(formOf(l));
                        setMsg(null);
                      }}
                    >
                      Change
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      {isAdmin && client == null && (
        <div className="mt-2 flex items-center gap-2 text-[12.5px]">
          <label htmlFor="sensor-client" className="text-muted">
            Set limits for
          </label>
          <select id="sensor-client" className="h-6 rounded-[4px] border border-line bg-raise px-1 text-[16px] sm:text-[12px]" value="" onChange={(e) => (setClient(e.target.value), setF(formOf(CLIENT_SENSOR_LIMITS[e.target.value])), setMsg(null))}>
            <option value="">choose a client</option>
            {CLIENTS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {isAdmin && client != null && (
        <div className="mt-2 space-y-2 rounded-[4px] border border-line bg-raise p-2.5">
          <div className="text-[12.5px] font-medium">Limits for {CLIENT[client]?.name ?? client}</div>
          <LimitsFields f={f} set={setF} />
          <div className="flex gap-2">
            <Btn kind="solid" disabled={busy} onClick={save}>
              Save limits
            </Btn>
            {CLIENT_SENSOR_LIMITS[client] && (
              <Btn
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await k.setSensorLimits('client', client, null);
                    return `${CLIENT[client]?.name ?? client}'s limits cleared. Its shipments are judged only against limits set on them.`;
                  })
                }
              >
                Clear
              </Btn>
            )}
            <Btn onClick={() => setClient(null)}>Cancel</Btn>
          </div>
        </div>
      )}
      {!isAdmin && <p className="mt-1 text-[11.5px] text-muted">Changing a client's limits needs admin access.</p>}
      {msg && (
        <p role="status" className={cx('mt-1 text-[12px]', msg.ok ? 'text-muted' : 'text-red')}>
          {msg.t}
        </p>
      )}
    </div>
  );
}
