// What explains a measure (#202). For one outcome per delivered shipment (on time, transit time, cost), a
// linear model on eight factors at once, fitted in the browser by least squares, says which factors matter
// once the others are held fixed: on-time can be low because of a port, not the carrier booked through it.
//
// The fit is a pivoted Gram-Schmidt: columns are taken in a fixed order and one that the columns before it
// already explain (every carrier runs one mode, so mode adds nothing once carrier is in) is dropped and
// reported as "cannot be told apart". A value's effect is given only against another value of the same
// factor where that comparison can be estimated from the data, with a 95% range from robust (HC1) errors.
// The definition is OTHER_DEFINITIONS.factors in metrics.ts. Pure: no events, no state.
import type { Row } from './metrics';
import { MIN_N, transitH } from './metrics';
import { LOC, MODE_LABEL, PARTY } from './ref';
import type { Mode } from './types';

const H = 36e5,
  D = 864e5,
  IST = 5.5 * H;

// ---------- outcomes ----------
export type OutcomeId = 'onTime' | 'transit' | 'cost';
export interface Outcome {
  id: OutcomeId;
  name: string;
  /** the per-shipment value the model fits; null leaves the shipment out */
  value: (r: Row) => number | null;
  /** a difference in the outcome, in words with its unit ("4.2 points", "18 h", "₹2,400") */
  amount: (v: number) => string;
  /** which way is good */
  better: 'high' | 'low';
  /** money a client must never see (rule 11) */
  internal?: true;
  /** what a shipment with no value is missing */
  missing: string;
}
const pts = (v: number) => `${Math.abs(v * 100).toFixed(Math.abs(v) < 0.1 ? 1 : 0)} points`;
const hrs = (v: number) => (Math.abs(v) >= 48 ? `${(Math.abs(v) / 24).toFixed(1)} days` : `${Math.abs(v).toFixed(Math.abs(v) < 10 ? 1 : 0)} h`);
const rupees = (v: number) => `₹${Math.round(Math.abs(v)).toLocaleString('en-IN')}`;
export const OUTCOMES: Outcome[] = [
  { id: 'onTime', name: 'On time', value: (r) => (r.onTime ? 1 : 0), amount: pts, better: 'high', missing: '' },
  { id: 'transit', name: 'Transit time', value: (r) => transitH(r.s), amount: hrs, better: 'low', missing: 'no actual time on the first leg' },
  { id: 'cost', name: 'Cost per shipment', value: (r) => r.costInr, amount: rupees, better: 'low', internal: true, missing: 'no rate applies' },
];
export const OUTCOME: Record<OutcomeId, Outcome> = Object.fromEntries(OUTCOMES.map((o) => [o.id, o])) as Record<OutcomeId, Outcome>;

// ---------- factors ----------
export interface FactorDef {
  id: string;
  name: string;
  key: (r: Row) => string;
  label: (key: string) => string;
}
const place = (id: string) => LOC[id]?.name ?? id;
const NO_PORT = 'none';
/** the main sea or air leg's ends; road and warehouse shipments have no port */
const mainLeg = (r: Row) => (r.mode === 'ocean' || r.mode === 'air' ? r.s.legs.find((l) => l.mode === r.mode) : undefined);
const portLabel = (k: string) => (k === NO_PORT ? 'No port (road or warehouse)' : place(k));
/** planned first pick-up: the first planned step of the first leg */
const pickup = (r: Row) => r.s.legs[0]?.milestones[0]?.plannedAt ?? r.s.plannedEta;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const SIZE_BANDS = ['Under 1 t', '1 to 5 t', '5 to 15 t', '15 t and over'];
export const LEAD_BANDS = ['Under 2 days', '2 to 7 days', '7 to 14 days', '14 days or more'];
export const sizeBand = (kg: number) => (kg < 1000 ? 0 : kg < 5000 ? 1 : kg < 15000 ? 2 : 3);
export const leadBand = (days: number) => (days < 2 ? 0 : days < 7 ? 1 : days < 14 ? 2 : 3);

/** The eight factors, in the order they are fitted: a later factor that an earlier one fully explains cannot be told apart from it. */
export const FACTORS: FactorDef[] = [
  { id: 'carrier', name: 'Carrier', key: (r) => r.carrier || '?', label: (k) => PARTY[k]?.name ?? (k === '?' ? 'Not set' : k) },
  { id: 'fromPort', name: 'Departure port', key: (r) => mainLeg(r)?.from ?? NO_PORT, label: portLabel },
  { id: 'toPort', name: 'Arrival port', key: (r) => mainLeg(r)?.to ?? NO_PORT, label: portLabel },
  { id: 'lane', name: 'Lane', key: (r) => `${r.s.plan.origin}>${r.s.plan.destination}`, label: (k) => k.split('>').map(place).join(' → ') },
  { id: 'mode', name: 'Mode', key: (r) => r.mode, label: (k) => MODE_LABEL[k as Mode] ?? k },
  { id: 'weekday', name: 'Pick-up weekday', key: (r) => String(new Date(pickup(r) + IST).getUTCDay()), label: (k) => DAYS[Number(k)] ?? k },
  { id: 'size', name: 'Order size', key: (r) => String(sizeBand(r.kg)), label: (k) => SIZE_BANDS[Number(k)] ?? k },
  { id: 'lead', name: 'Booking lead time', key: (r) => String(leadBand((pickup(r) - r.s.createdAt) / D)), label: (k) => LEAD_BANDS[Number(k)] ?? k },
];

// ---------- the fit ----------
export interface LevelEffect {
  key: string;
  label: string;
  n: number;
  /** the factor's most common value: the others are compared with it where they can be */
  reference?: true;
  /** outcome difference against `vs`, holding the other factors fixed; null when it cannot be estimated */
  effect: number | null;
  lo?: number;
  hi?: number;
  /** label of the value it is compared with */
  vs?: string;
  /** the range excludes zero */
  clear?: boolean;
  /** cannot be told apart from this factor (named) */
  apartFrom?: string;
}
export interface FactorResult {
  id: string;
  name: string;
  /** share of the variation between shipments the fit loses when this factor is taken out */
  share: number;
  levels: LevelEffect[];
  /** the clearest value: the largest effect whose range excludes zero, else the largest effect */
  strongest: LevelEffect | null;
  clear: boolean;
  /** every value other than the reference cannot be told apart from this factor */
  apartFrom?: string;
}
export type RankedFactorQueue = 'attention' | 'clear' | 'unclear' | 'apart' | 'nocomparison' | 'all';

/**
 * The ranked factors in one queue (#2070), by the same facts each row states, in the row’s own order:
 * cannot be told apart first, then the clearest effect clear or not clear, then no comparison possible.
 * Needs attention is every factor without a clear effect; the other four queues partition the list.
 */
export function filterRankedFactors<T extends Pick<FactorResult, 'apartFrom' | 'strongest'>>(factors: readonly T[], queue: RankedFactorQueue): T[] {
  if (queue === 'all') return [...factors];
  return factors.filter((f) => {
    const kind = f.apartFrom ? 'apart' : f.strongest ? (f.strongest.clear ? 'clear' : 'unclear') : 'nocomparison';
    return queue === 'attention' ? kind !== 'clear' : kind === queue;
  });
}

export interface LeftOut {
  name: string;
  reason: string;
}
export interface FactorFit {
  outcome: Outcome;
  n: number;
  /** shipments with no value for the outcome */
  missing: number;
  mean: number;
  r2: number;
  /** columns kept in the model, intercept included */
  p: number;
  factors: FactorResult[];
  leftOut: LeftOut[];
}

const dot = (a: Float64Array, b: Float64Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

interface Col {
  f: number; // index into the factors in the model; -1 for the intercept
  key: string;
  x: Float64Array;
}
interface Basis {
  Q: Float64Array[];
  R: number[][]; // R[k][j]: column j's component on q_k (upper triangular over kept columns)
  kept: number[]; // indices into cols
  dropped: { j: number; r: number[] }[]; // a dropped column's components on the q's kept before it
}

/** Pivoted modified Gram-Schmidt with one re-orthogonalisation; a column whose remainder is tiny is dropped. */
function orthogonalise(cols: Col[], use: (c: Col) => boolean): Basis {
  const Q: Float64Array[] = [],
    R: number[][] = [],
    kept: number[] = [],
    dropped: Basis['dropped'] = [];
  cols.forEach((c, j) => {
    if (!use(c)) return;
    const v = Float64Array.from(c.x);
    const r = new Array<number>(Q.length).fill(0);
    for (let pass = 0; pass < 2; pass++)
      for (let k = 0; k < Q.length; k++) {
        const d = dot(Q[k], v);
        r[k] += d;
        const q = Q[k];
        for (let i = 0; i < v.length; i++) v[i] -= d * q[i];
      }
    const norm = Math.sqrt(dot(v, v)),
      orig = Math.sqrt(dot(c.x, c.x));
    if (!orig || norm < 1e-7 * orig) {
      dropped.push({ j, r });
      return;
    }
    for (let i = 0; i < v.length; i++) v[i] /= norm;
    for (let k = 0; k < Q.length; k++) R[k].push(r[k]);
    R.push(new Array<number>(Q.length).fill(0).concat([norm]));
    Q.push(v);
    kept.push(j);
  });
  return { Q, R, kept, dropped };
}
/** R⁻¹ for an upper-triangular R. */
function invUpper(R: number[][]): number[][] {
  const p = R.length;
  const X = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let j = 0; j < p; j++) {
    X[j][j] = 1 / R[j][j];
    for (let i = j - 1; i >= 0; i--) {
      let s = 0;
      for (let k = i + 1; k <= j; k++) s += R[i][k] * X[k][j];
      X[i][j] = -s / R[i][i];
    }
  }
  return X;
}
const rss = (Q: Float64Array[], y: Float64Array) => {
  const e = Float64Array.from(y);
  for (const q of Q) {
    const d = dot(q, y);
    for (let i = 0; i < e.length; i++) e[i] -= d * q[i];
  }
  return { e, rss: dot(e, e) };
};

export interface FitOpts {
  factors?: FactorDef[];
  /** fewest shipments a value needs to be fitted on its own; fewer are pooled as other */
  minN?: number;
  /** classic standard errors instead of robust ones (for the worked example) */
  classic?: boolean;
}

/** Fit an outcome on the factors over a set of delivered shipments. Null when there are too few shipments to fit. */
/** Named when a level is tangled only with the intercept or with its own factor's levels: a factor is never "told apart" from itself (#6). */
const OTHER_FACTORS = 'The other factors';

export function fitFactors(rows: Row[], outcome: Outcome, opts: FitOpts = {}): FactorFit | null {
  const defs = opts.factors ?? FACTORS;
  const minN = opts.minN ?? MIN_N;
  const use: Row[] = [],
    ys: number[] = [];
  for (const r of rows) {
    const v = outcome.value(r);
    if (v == null || !Number.isFinite(v)) continue;
    use.push(r);
    ys.push(v);
  }
  const n = use.length;
  const missing = rows.length - n;
  if (n < 2 * minN) return null;
  const y = Float64Array.from(ys);
  const mean = ys.reduce((a, b) => a + b, 0) / n;
  const tss = ys.reduce((a, b) => a + (b - mean) ** 2, 0);

  // values per factor, rare ones pooled, one-value factors left out
  const leftOut: LeftOut[] = [];
  const inModel: { def: FactorDef; keys: string[]; counts: Map<string, number>; ref: string; labels: Map<string, string> }[] = [];
  for (const def of defs) {
    const raw = use.map(def.key);
    const counts = new Map<string, number>();
    for (const k of raw) counts.set(k, (counts.get(k) ?? 0) + 1);
    const rare = [...counts.entries()].filter(([, c]) => c < minN);
    const pooledN = rare.reduce((a, [, c]) => a + c, 0);
    const rareSet = new Set(rare.map(([k]) => k));
    const keys = raw.map((k) => (rareSet.has(k) ? '_other' : k));
    const pc = new Map<string, number>();
    for (const k of keys) pc.set(k, (pc.get(k) ?? 0) + 1);
    const big = [...pc.entries()].filter(([k, c]) => k !== '_other' && c >= minN);
    if (counts.size < 2) {
      leftOut.push({ name: def.name, reason: `every shipment has the same value (${def.label(raw[0])})` });
      continue;
    }
    if (big.length < 2 && !(big.length === 1 && pooledN >= minN)) {
      leftOut.push({ name: def.name, reason: big.length ? `fewer than ${minN} shipments outside ${def.label(big[0][0])}` : `no value has ${minN} shipments` });
      continue;
    }
    if (rare.length) leftOut.push({ name: def.name, reason: `${rare.length} ${rare.length === 1 ? 'value' : 'values'} with fewer than ${minN} shipments pooled as other (${pooledN} shipments)` });
    const ref = [...pc.entries()].filter(([k]) => k !== '_other').sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
    const labels = new Map<string, string>();
    for (const k of pc.keys()) labels.set(k, k === '_other' ? `Other (under ${minN} shipments each)` : def.label(k));
    inModel.push({ def, keys, counts: pc, ref, labels });
  }

  // columns: intercept, then one per non-reference value, factor by factor
  const cols: Col[] = [{ f: -1, key: '', x: new Float64Array(n).fill(1) }];
  inModel.forEach((m, f) => {
    const order = [...m.counts.entries()].filter(([k]) => k !== m.ref).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    for (const [k] of order) {
      const x = new Float64Array(n);
      m.keys.forEach((kk, i) => (x[i] = kk === k ? 1 : 0));
      cols.push({ f, key: k, x });
    }
  });

  const full = orthogonalise(cols, () => true);
  const p = full.kept.length;
  if (n <= p + 1) return null;
  const { e, rss: rssFull } = rss(full.Q, y);
  const Rinv = invUpper(full.R);
  // coefficients on the kept columns: β = R⁻¹ Qᵀ y
  const qy = full.Q.map((q) => dot(q, y));
  const beta = Rinv.map((row) => row.reduce((a, v, k) => a + v * qy[k], 0));
  // covariance of β
  let mid: number[][];
  if (opts.classic) {
    const s2 = rssFull / (n - p);
    mid = Array.from({ length: p }, (_, a) => Array.from({ length: p }, (_, b) => (a === b ? s2 : 0)));
  } else {
    mid = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const qi = new Float64Array(p);
    for (let i = 0; i < n; i++) {
      const w = e[i] * e[i];
      if (!w) continue;
      for (let a = 0; a < p; a++) qi[a] = full.Q[a][i];
      for (let a = 0; a < p; a++) {
        const wa = w * qi[a];
        if (!wa) continue;
        const ra = mid[a];
        for (let b = 0; b < p; b++) ra[b] += wa * qi[b];
      }
    }
    const adj = n / (n - p);
    for (const row of mid) for (let b = 0; b < p; b++) row[b] *= adj;
  }
  // cov = R⁻¹ mid R⁻ᵀ
  const tmp = Rinv.map((row) => Array.from({ length: p }, (_, b) => row.reduce((a, v, k) => a + v * mid[k][b], 0)));
  const cov = tmp.map((row) => Array.from({ length: p }, (_, b) => row.reduce((a, v, k) => a + v * Rinv[b][k], 0)));

  // where each column sits among the kept ones, and how each dropped column is made of the kept ones
  const pos = new Map<number, number>();
  full.kept.forEach((j, a) => pos.set(j, a));
  const dropDeps = full.dropped.map((d) => {
    const r = d.r.concat(new Array<number>(p - d.r.length).fill(0));
    const a = Rinv.map((row) => row.reduce((s, v, k) => s + v * r[k], 0)); // in kept original columns
    // which factor explains it most: the largest component, outside its own factor
    let best = -1,
      bw = 0;
    a.forEach((v, k) => {
      const cf = cols[full.kept[k]].f;
      if (cf >= 0 && cf !== cols[d.j].f && Math.abs(v) > bw) {
        bw = Math.abs(v);
        best = cf;
      }
    });
    return { j: d.j, a, by: best };
  });
  const coefOf = (j: number) => (pos.has(j) ? beta[pos.get(j)!] : null);

  const factors: FactorResult[] = inModel.map((m, f) => {
    const colIdx = new Map<string, number>();
    cols.forEach((c, j) => c.f === f && colIdx.set(c.key, j));
    // comparison L vs M (M may be the reference, coefficient 0) is estimable when every dropped column
    // depends on L and M equally
    const comp = (aL: number | undefined, aM: number | undefined) => dropDeps.every((d) => Math.abs((aL == null ? 0 : d.a[aL]) - (aM == null ? 0 : d.a[aM])) < 1e-6);
    const droppedHere = new Map(dropDeps.filter((d) => cols[d.j].f === f).map((d) => [cols[d.j].key, d]));
    const byCount = [...m.counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k]) => k);
    const levels: LevelEffect[] = byCount.map((k) => {
      const base = { key: k, label: m.labels.get(k)!, n: m.counts.get(k)! };
      if (k === m.ref) return { ...base, reference: true as const, effect: null };
      const j = colIdx.get(k)!;
      const dd = droppedHere.get(k);
      if (dd) return { ...base, effect: null, apartFrom: dd.by >= 0 && inModel[dd.by].def.name !== m.def.name ? inModel[dd.by].def.name : OTHER_FACTORS };
      const aL = pos.get(j)!;
      for (const other of byCount) {
        if (other === k || other === '_other') continue;
        const jm = other === m.ref ? null : colIdx.get(other)!;
        if (jm != null && !pos.has(jm)) continue;
        const aM = jm == null ? undefined : pos.get(jm)!;
        if (!comp(aL, aM)) continue;
        const eff = coefOf(j)! - (jm == null ? 0 : coefOf(jm)!);
        const v = cov[aL][aL] + (aM == null ? 0 : cov[aM][aM] - 2 * cov[aL][aM]);
        const se = Math.sqrt(Math.max(0, v));
        const lo = eff - 1.96 * se,
          hi = eff + 1.96 * se;
        return { ...base, effect: eff, lo, hi, vs: m.labels.get(other)!, clear: lo > 0 || hi < 0 };
      }
      // no comparison can be estimated: name the factor it is tangled with
      const tangled = dropDeps.find((d) => Math.abs(d.a[aL]) > 1e-6);
      return { ...base, effect: null, apartFrom: !tangled ? OTHER_FACTORS : cols[tangled.j].f >= 0 && cols[tangled.j].f !== f ? inModel[cols[tangled.j].f].def.name : tangled.by >= 0 && tangled.by !== f ? inModel[tangled.by].def.name : OTHER_FACTORS };
    });
    // partial fit: refit without this factor
    const without = orthogonalise(cols, (c) => c.f !== f);
    const share = tss ? Math.max(0, (rss(without.Q, y).rss - rssFull) / tss) : 0;
    const est = levels.filter((l) => l.effect != null);
    const clearOnes = est.filter((l) => l.clear);
    const pick = (ls: LevelEffect[]) => (ls.length ? ls.reduce((a, b) => (Math.abs(b.effect!) > Math.abs(a.effect!) ? b : a)) : null);
    const nonRef = levels.filter((l) => !l.reference);
    const apart = nonRef.length && nonRef.every((l) => l.apartFrom) ? nonRef[0].apartFrom : undefined;
    return { id: m.def.id, name: m.def.name, share, levels, strongest: pick(clearOnes) ?? pick(est), clear: clearOnes.length > 0, apartFrom: apart };
  });
  factors.sort((a, b) => b.share - a.share || (a.name < b.name ? -1 : 1));
  return { outcome, n, missing, mean, r2: tss ? 1 - rssFull / tss : 0, p, factors, leftOut };
}

// ---------- words ----------
/** One value's effect in words: "were on time 18 points less often than Nhava Sheva (JNPT)". */
export function effectWords(o: Outcome, l: LevelEffect): string {
  if (l.effect == null) return l.apartFrom ? `cannot be told apart from ${l.apartFrom.toLowerCase()}` : 'no comparison possible';
  const up = l.effect > 0;
  const amt = o.amount(l.effect);
  const vs = l.vs ?? 'the most common value';
  if (o.id === 'onTime') return `on time ${amt} ${up ? 'more' : 'less'} often than ${vs}`;
  if (o.id === 'transit') return `${amt} ${up ? 'longer' : 'shorter'} in transit than ${vs}`;
  return `${amt} ${up ? 'more' : 'less'} per shipment than ${vs}`;
}
export const rangeWords = (o: Outcome, l: LevelEffect) => {
  if (l.lo == null || l.hi == null) return '';
  const f = (v: number) => (o.id === 'onTime' ? `${(v * 100).toFixed(1)}` : o.id === 'transit' ? v.toFixed(1) : Math.round(v).toLocaleString('en-IN'));
  const u = o.id === 'onTime' ? ' points' : o.id === 'transit' ? ' h' : '';
  const pre = o.id === 'cost' ? '₹' : '';
  return `${pre}${f(l.lo)} to ${pre}${f(l.hi)}${u}`;
};
const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
const worse = (o: Outcome, l: LevelEffect) => l.effect != null && (o.better === 'high' ? l.effect < 0 : l.effect > 0);

/** The plain-words summary, written by rules from the fit. */
export function summarize(fit: FactorFit): string {
  const o = fit.outcome;
  const top = fit.factors.find((f) => f.clear && f.strongest?.clear);
  if (!top) return `No factor stands out for ${o.name.toLowerCase()}: across ${fit.n} shipments, no value of any factor differs clearly from the one it is compared with once the others are held fixed.`;
  const s = top.strongest!;
  const out: string[] = [];
  out.push(`${o.name} is explained most by ${top.name.toLowerCase()} (${pct(top.share)} of the variation between shipments): ${s.label} ${s.n === 1 ? 'was' : 'shipments were'} ${effectWords(o, s)}, holding the other factors fixed (range ${rangeWords(o, s)}).`);
  const carrier = fit.factors.find((f) => f.id === 'carrier');
  if (top.id !== 'carrier' && carrier) {
    const because = o.id === 'onTime' && worse(o, s) ? 'late' : o.id === 'transit' && worse(o, s) ? 'slow' : o.id === 'cost' && worse(o, s) ? 'dear' : null;
    if (!carrier.clear)
      out.push(`${because ? `Shipments are ${because} more because of the ${top.name.toLowerCase()} than the carrier: ` : ''}no carrier differs clearly from the one it is compared with once the ${top.name.toLowerCase()} is taken into account.`);
    else if (carrier.strongest?.clear) out.push(`The carrier matters too, less (${pct(carrier.share)}): ${carrier.strongest.label} ${effectWords(o, carrier.strongest)}.`);
  }
  const next = fit.factors.filter((f) => f !== top && f.id !== 'carrier' && f.share >= 0.01 && f.clear && f.strongest?.clear).slice(0, 1);
  for (const f of next) out.push(`Next is ${f.name.toLowerCase()} (${pct(f.share)}): ${f.strongest!.label} ${effectWords(o, f.strongest!)}.`);
  return out.join(' ');
}

/** Fact lines for Claude: only what the fit says. */
export function factLines(fit: FactorFit, simulated: boolean): string[] {
  const o = fit.outcome;
  const lines = [`Outcome: ${o.name}. Shipments fitted: ${fit.n}${fit.missing ? ` (${fit.missing} left out: ${o.missing})` : ''}. Data: ${simulated ? 'simulated practice data' : 'live'}. Model explains ${pct(fit.r2)} of the variation.`];
  for (const f of fit.factors) {
    const s = f.strongest;
    lines.push(`${f.name}: share ${pct(f.share)}${f.apartFrom ? `, cannot be told apart from ${f.apartFrom.toLowerCase()}` : ''}${s && s.effect != null ? `; strongest: ${s.label} ${effectWords(o, s)} (95% range ${rangeWords(o, s)}${s.clear ? ', clear' : ', range includes zero'})` : ''}.`);
  }
  for (const l of fit.leftOut) lines.push(`Left out or pooled: ${l.name}, ${l.reason}.`);
  return lines;
}
