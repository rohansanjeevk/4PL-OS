// What the cargo sensor screens show (#197): readings arranged for a chart, the limits beside them and where those
// came from, and the limits form read back into SensorLimits. Pure: the screens in ui/Sensors.tsx draw it, the
// tests check it. The judging itself (excursions, exceptions, claim evidence) stays in sensors.ts.
import type { ShipmentState } from './types';
import { cleanLimits, excursions, legAt, limitsOf, readingsOf, type Excursion, type Reading, type SensorLimits } from './sensors';

export type Measure = 'temp' | 'humidity' | 'shock' | 'light';
export interface MeasureSpec {
  key: Measure;
  col: 'tempC' | 'humidityPct' | 'shockG' | 'lux';
  label: string;
  unit: string;
}
export const MEASURES: MeasureSpec[] = [
  { key: 'temp', col: 'tempC', label: 'Temperature', unit: '°C' },
  { key: 'humidity', col: 'humidityPct', label: 'Humidity', unit: '%' },
  { key: 'shock', col: 'shockG', label: 'Shock', unit: 'g' },
  { key: 'light', col: 'lux', label: 'Light inside the unit', unit: 'lux' },
];

export interface SeriesPoint {
  t: number;
  v: number;
  deviceId: string;
}
export interface MeasureSeries {
  spec: MeasureSpec;
  points: SeriesPoint[];
  /** the band the limits allow; either end may be open */
  lo?: number;
  hi?: number;
  min: number;
  max: number;
  /** excursions judged on this measure (light counts toward opened in transit, which has its own strip) */
  excursions: Excursion[];
}
export interface SensorView {
  readings: number;
  devices: string[];
  from: number;
  to: number;
  measures: MeasureSeries[];
  /** door-open readings, and openings judged in transit */
  doorOpen: number[];
  openings: Excursion[];
  limits: SensorLimits | null;
  limitsFrom: 'shipment' | 'client' | null;
  last: Reading | null;
}

const BAND: Record<Measure, (l: SensorLimits) => [number | undefined, number | undefined]> = {
  temp: (l) => [l.tempMinC, l.tempMaxC],
  humidity: (l) => [undefined, l.humidityMaxPct],
  shock: (l) => [undefined, l.shockMaxG],
  light: (l) => [undefined, l.lightMaxLux],
};

/** The readings on a shipment as known at `now`, one leg's when `legSeq` is given; null when there are none. */
export function sensorView(s: ShipmentState, now = Infinity, legSeq?: number): SensorView | null {
  const all = readingsOf(s, now);
  const rs = legSeq == null ? all : all.filter((r) => legAt(s, r.t) === legSeq);
  const lim = limitsOf(s);
  if (!rs.length) return null;
  const xs = excursions(s, now).filter((x) => legSeq == null || x.legSeq === legSeq);
  const measures: MeasureSeries[] = [];
  for (const spec of MEASURES) {
    const points = rs.filter((r) => r[spec.col] != null).map((r) => ({ t: r.t, v: r[spec.col] as number, deviceId: r.deviceId }));
    if (!points.length) continue;
    const [lo, hi] = lim ? BAND[spec.key](lim.limits) : [undefined, undefined];
    const vals = points.map((p) => p.v);
    measures.push({
      spec,
      points,
      ...(lo != null ? { lo } : {}),
      ...(hi != null ? { hi } : {}),
      min: Math.min(...vals, ...(lo != null ? [lo] : []), ...(hi != null ? [hi] : [])),
      max: Math.max(...vals, ...(lo != null ? [lo] : []), ...(hi != null ? [hi] : [])),
      excursions: spec.key === 'light' ? [] : xs.filter((x) => x.metric === spec.key),
    });
  }
  return {
    readings: rs.length,
    devices: [...new Set(rs.map((r) => r.deviceId))],
    from: rs[0].t,
    to: rs[rs.length - 1].t,
    measures,
    doorOpen: rs.filter((r) => r.door === 1).map((r) => r.t),
    openings: xs.filter((x) => x.metric === 'door'),
    limits: lim?.limits ?? null,
    limitsFrom: lim?.from ?? null,
    last: rs[rs.length - 1],
  };
}

/** At most `max` points, keeping the first, the last and the highest and lowest in each stretch, so a spike survives. */
export function thin(points: SeriesPoint[], max = 240): SeriesPoint[] {
  if (points.length <= max) return points;
  const per = Math.ceil(points.length / (max / 2));
  const out: SeriesPoint[] = [];
  for (let i = 0; i < points.length; i += per) {
    const chunk = points.slice(i, i + per);
    const lo = chunk.reduce((a, b) => (b.v < a.v ? b : a));
    const hi = chunk.reduce((a, b) => (b.v > a.v ? b : a));
    out.push(...(lo.t <= hi.t ? [lo, hi] : [hi, lo]).filter((p, j, a) => j === 0 || p !== a[0]));
  }
  if (out[0] !== points[0]) out.unshift(points[0]);
  if (out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
  return out;
}

// ---------- the limits form ----------

export interface LimitsForm {
  tempMinC: string;
  tempMaxC: string;
  humidityMaxPct: string;
  shockMaxG: string;
  lightMaxLux: string;
  doorAlarm: boolean;
  graceMin: string;
}
export const EMPTY_FORM: LimitsForm = { tempMinC: '', tempMaxC: '', humidityMaxPct: '', shockMaxG: '', lightMaxLux: '', doorAlarm: false, graceMin: '' };

export function formOf(l: SensorLimits | null | undefined): LimitsForm {
  if (!l) return { ...EMPTY_FORM };
  const s = (v?: number) => (v == null ? '' : String(v));
  return { tempMinC: s(l.tempMinC), tempMaxC: s(l.tempMaxC), humidityMaxPct: s(l.humidityMaxPct), shockMaxG: s(l.shockMaxG), lightMaxLux: s(l.lightMaxLux), doorAlarm: !!l.doorAlarm, graceMin: s(l.graceMin) };
}

const RANGES: { key: keyof Omit<LimitsForm, 'doorAlarm'>; label: string; lo: number; hi: number }[] = [
  { key: 'tempMinC', label: 'Lowest temperature', lo: -100, hi: 100 },
  { key: 'tempMaxC', label: 'Highest temperature', lo: -100, hi: 100 },
  { key: 'humidityMaxPct', label: 'Highest humidity', lo: 0, hi: 100 },
  { key: 'shockMaxG', label: 'Largest shock', lo: 0, hi: 1000 },
  { key: 'lightMaxLux', label: 'Most light inside', lo: 0, hi: 200000 },
  { key: 'graceMin', label: 'Minutes allowed outside', lo: 0, hi: 24 * 60 },
];

/** The form read back: the limits to save, or what is wrong with it. An empty form saves nothing. */
export function limitsFromForm(f: LimitsForm): { limits: SensorLimits | null; errors: string[] } {
  const errors: string[] = [];
  const out: Record<string, number | boolean> = {};
  for (const r of RANGES) {
    const raw = f[r.key].trim();
    if (!raw) continue;
    const v = Number(raw);
    if (!Number.isFinite(v)) errors.push(`${r.label} must be a number.`);
    else if (v < r.lo || v > r.hi) errors.push(`${r.label} must be between ${r.lo} and ${r.hi}.`);
    else out[r.key] = v;
  }
  if (typeof out.tempMinC === 'number' && typeof out.tempMaxC === 'number' && out.tempMinC >= out.tempMaxC) errors.push('The lowest temperature must be below the highest.');
  if (f.doorAlarm) out.doorAlarm = true;
  if (errors.length) return { limits: null, errors };
  const limits = cleanLimits(out);
  if (!limits) return { limits: null, errors: ['Set at least one limit: a temperature, humidity, shock or light limit, or the door alarm.'] };
  return { limits, errors: [] };
}

/** The limits in words, for a line under a chart or a row in the client table. */
export function limitsText(l: SensorLimits): string {
  const parts: string[] = [];
  if (l.tempMinC != null && l.tempMaxC != null) parts.push(`${l.tempMinC} to ${l.tempMaxC} °C`);
  else if (l.tempMaxC != null) parts.push(`at most ${l.tempMaxC} °C`);
  else if (l.tempMinC != null) parts.push(`at least ${l.tempMinC} °C`);
  if (l.humidityMaxPct != null) parts.push(`humidity at most ${l.humidityMaxPct} %`);
  if (l.shockMaxG != null) parts.push(`shock at most ${l.shockMaxG} g`);
  if (l.lightMaxLux != null) parts.push(`light at most ${l.lightMaxLux} lux`);
  if (l.doorAlarm) parts.push('door closed in transit');
  if (l.tempMinC != null || l.tempMaxC != null || l.humidityMaxPct != null) parts.push(`${l.graceMin ?? 15} min allowed outside`);
  return parts.join(', ');
}
