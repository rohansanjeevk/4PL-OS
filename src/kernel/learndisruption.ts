// Disruption delays learned from history instead of fixed hour ranges (#464).
//
// Weather, strike and congestion scenarios used to add a fixed assumed delay (0.75 to 1.25 times a round
// figure; kernel/weather.ts, kernel/scenario.ts, kernel/stress.ts). This learns the delay from the event log
// instead, per disruption kind, lane or place, and calendar month: completed legs that kind was recorded on
// (DISRUPTION events) against similar completed legs with no disruption recorded on them — same lane or place,
// same mode where one is named, same month. A leg's delay is the delay it added (kernel/metrics.ts
// LEG_ADDED_DELAY), so delay carried in from an earlier leg is not counted again.
//
// Honest about sample sizes (rules 9 and 10): below MIN_DISRUPTION_CASES legs on either side there is no
// learned figure at all — the assumption stays and the text says so, with the counts. Above it, the learned
// median difference is shown beside the assumption, with its range, and changes nothing until an admin adopts
// it (DISRUPTION_DELAY_ADOPTED, admin-only in the page; see roles.ts ADMIN_ONLY_AWAITING_DB). A difference is
// called real, and may be adopted, only when change() says the exposed legs really added more. Retiring an
// adoption returns to the assumption. A learned figure is an estimate from past legs: it is never added to a
// measured delay, and the assumption beside it states its own basis.
//
// Two gaps in the log are said wherever they bite: a weather warning's kind and level are not recorded on a
// leg, so weather learns from legs with weather recorded on them, whatever the warning; and no strike is
// recorded on a leg, so a port strike learns from port congestion recorded at that port.
import * as clock from './clock';
import { dateFormat } from './intl';
import type { DisruptionKind, KernelEvent, Mode, ShipmentState } from './types';
import type { Effect } from './twin';
import type { StressDef } from './stress';
import { LEG_ADDED_DELAY, change, legDelayRows, type Cell, type Change } from './metrics';
import { LOC } from './ref';
import { evtId } from './ids';
import type { FamilyId } from './eventfamily';

const H = 36e5;
/** Legs needed on each side before a learned figure is shown: the same minimum change() needs to call a change real. */
export const MIN_DISRUPTION_CASES = 8;
export const DISRUPTION_KIND_LABEL: Record<DisruptionKind, string> = {
  PORT_CONGESTION: 'port congestion',
  MISSED_CONNECTION: 'a missed connection',
  CUSTOMS_HOLD: 'a customs hold',
  BREAKDOWN: 'a vehicle breakdown',
  WEATHER: 'weather',
  DATA_GAP: 'a data gap',
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (month: number) => MONTHS[month - 1] ?? `month ${month}`;
/** Calendar month in India time, 1 to 12. */
export const monthOf = (t: number) => new Date(t + 5.5 * H).getUTCMonth() + 1;
const placeName = (id: string) => LOC[id]?.name ?? id;
const fmtH = (h: number) => `${Math.round(h * 10) / 10} h`;

// ---------- history: completed legs and the delay each added ----------
export interface LegDelayObs {
  s: ShipmentState;
  sid: string;
  legSeq: number;
  mode: Mode;
  from: string;
  to: string;
  /** "from>to" */
  lane: string;
  /** calendar month of the planned start, India time */
  month: number;
  plannedStart: number;
  plannedH: number;
  /** delay this leg added, hours (LEG_ADDED_DELAY) */
  addedH: number;
  /** disruption kinds recorded on this leg */
  kinds: DisruptionKind[];
}
/** Every completed leg in the log, with the delay it added and the disruptions recorded on it. A leg whose first or last step has no actual time is left out: its added delay is not known. */
export function legDelayHistory(shipments: Iterable<ShipmentState>): LegDelayObs[] {
  const out: LegDelayObs[] = [];
  for (const s of shipments) {
    for (const l of s.legs) {
      const first = l.milestones[0],
        last = l.milestones[l.milestones.length - 1];
      if (!first || !last || first === last || first.act == null || last.act == null) continue;
      const plannedH = (last.plannedAt - first.plannedAt) / H;
      if (!(plannedH > 0)) continue;
      out.push({
        s,
        sid: s.id,
        legSeq: l.seq,
        mode: l.mode,
        from: l.from,
        to: l.to,
        lane: `${l.from}>${l.to}`,
        month: monthOf(first.plannedAt),
        plannedStart: first.plannedAt,
        plannedH,
        addedH: (last.act - last.plannedAt - (first.act - first.plannedAt)) / H,
        kinds: [...new Set(s.disruptions.filter((d) => d.legSeq === l.seq).map((d) => d.kind))],
      });
    }
  }
  return out;
}

// ---------- the learned figure beside the assumption ----------
export interface LearnedQuery {
  kind: DisruptionKind;
  /** a place either end of the leg calls at (a port, an airport, a site) */
  place?: string;
  /** or one lane, "from>to" */
  lane?: string;
  mode?: Mode;
  /** calendar month, 1 to 12 */
  month: number;
  /** the fixed assumption this sits beside, hours where it is one */
  assumedH?: number;
  /** the assumption in words, with its basis: "40 h at the peak for heavy rain at red" */
  assumedText: string;
}
export const learnedKey = (q: Pick<LearnedQuery, 'kind' | 'place' | 'lane' | 'mode' | 'month'>) => `${q.kind}|${q.lane ?? q.place ?? ''}|${q.mode ?? ''}|${q.month}`;
const whereText = (q: LearnedQuery) => (q.lane ? `${q.lane.split('>').map(placeName).join(' to ')}${q.mode ? ` by ${q.mode}` : ''}` : `${placeName(q.place ?? '')}${q.mode ? ` (${q.mode} legs)` : ''}`);

export interface LearnedDelay {
  key: string;
  query: LearnedQuery;
  /** 'assumed': too little history, no learned figure. 'learned': a figure beside the assumption (in use only once adopted). */
  status: 'assumed' | 'learned';
  exposedN: number;
  unexposedN: number;
  /** typical delay added, exposed and unexposed, each a median with its range */
  exposed?: Cell;
  unexposed?: Cell;
  /** exposed median less unexposed median, hours, with its range; only when status is 'learned' */
  learnedH?: number;
  lo?: number;
  hi?: number;
  /** exposed against unexposed, by change() on the delay a leg added */
  change?: Change;
  /** change() calls it a real increase: the only state an admin may adopt */
  real: boolean;
  /** median planned hours of the exposed legs (of all matching legs when there is no learned figure): turns learned hours into a road share */
  plannedMedianH?: number;
  adopted?: AdoptedDelay;
  /** what a scenario uses: the adopted learned figure, else the assumption */
  source: 'assumption' | 'learned-adopted';
  usedH?: number;
  /** one line for the screen, saying which figure is used and on what counts */
  text: string;
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] + (s.length % 2 ? 0 : (s[s.length / 2] - s[s.length / 2 - 1]) / 2) : undefined;
};

/**
 * The learned delay for one kind at one lane or place in one month, beside the assumption it would replace.
 * Matching is exact — same lane or place, same mode where named, same calendar month, any year — and is not
 * pooled across months or places to reach the minimum: too little history keeps the assumption and says so.
 */
export function learnedDisruptionDelay(history: readonly LegDelayObs[], q: LearnedQuery, adopted?: Map<string, AdoptedDelay>): LearnedDelay {
  const key = learnedKey(q);
  const matching = history.filter((o) => o.month === q.month && (!q.mode || o.mode === q.mode) && (q.lane ? o.lane === q.lane : o.from === q.place || o.to === q.place));
  const exposed = matching.filter((o) => o.kinds.includes(q.kind));
  const unexposed = matching.filter((o) => o.kinds.length === 0);
  const base = { key, query: q, exposedN: exposed.length, unexposedN: unexposed.length, plannedMedianH: median((exposed.length ? exposed : matching).map((o) => o.plannedH)) };
  const ad = adopted?.get(key);
  const counts = `${exposed.length} completed leg${exposed.length === 1 ? '' : 's'} with ${DISRUPTION_KIND_LABEL[q.kind]} recorded at ${whereText(q)} in ${monthName(q.month)} and ${unexposed.length} similar with no disruption recorded`;
  if (exposed.length < MIN_DISRUPTION_CASES || unexposed.length < MIN_DISRUPTION_CASES) {
    // an adoption made when there was enough history stands even if the log later shrinks; it says its own counts
    if (ad) return { ...base, status: 'assumed', real: false, adopted: ad, source: 'learned-adopted', usedH: ad.learnedH, text: adoptedText(q, ad) };
    return {
      ...base,
      status: 'assumed',
      real: false,
      source: 'assumption',
      usedH: q.assumedH,
      text: `Assumption kept: ${q.assumedText}. Too little history to learn from: ${counts}; ${MIN_DISRUPTION_CASES} of each are needed.`,
    };
  }
  const expRows = legDelayRows(exposed.map((o) => ({ s: o.s, addedH: o.addedH })));
  const unexpRows = legDelayRows(unexposed.map((o) => ({ s: o.s, addedH: o.addedH })));
  const exp = LEG_ADDED_DELAY.calc(expRows);
  const unexp = LEG_ADDED_DELAY.calc(unexpRows);
  const ch = change(LEG_ADDED_DELAY, expRows, unexpRows);
  const learnedH = (exp.value ?? 0) - (unexp.value ?? 0);
  const lo = exp.lo != null && unexp.hi != null ? exp.lo - unexp.hi : learnedH;
  const hi = exp.hi != null && unexp.lo != null ? exp.hi - unexp.lo : learnedH;
  const real = ch.verdict === 'worse' && learnedH > 0;
  const learned = `${fmtH(learnedH)} (range ${fmtH(lo)} to ${fmtH(hi)}; ${counts})`;
  if (ad)
    return { ...base, status: 'learned', exposed: exp, unexposed: unexp, learnedH, lo, hi, change: ch, real, adopted: ad, source: 'learned-adopted', usedH: ad.learnedH, text: adoptedText(q, ad, learned) };
  return {
    ...base,
    status: 'learned',
    exposed: exp,
    unexposed: unexp,
    learnedH,
    lo,
    hi,
    change: ch,
    real,
    source: 'assumption',
    usedH: q.assumedH,
    text: real
      ? `Assumption in use: ${q.assumedText}. Learned from history beside it: ${learned}, a real increase on similar legs with no disruption. An admin can adopt it; until then scenarios use the assumption.`
      : `Assumption kept: ${q.assumedText}. Learned from history beside it: ${learned}, but the difference is not clearly more than chance, so it cannot be adopted.`,
  };
}
const dayText = (t: number) => dateFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(t);
function adoptedText(q: LearnedQuery, ad: AdoptedDelay, learnedNow?: string): string {
  return `Learned delay in use: ${fmtH(ad.learnedH)} (range ${fmtH(ad.lo)} to ${fmtH(ad.hi)}; adopted ${dayText(ad.at)} from ${ad.exposedN} exposed and ${ad.unexposedN} similar unexposed legs at ${whereText(q)} in ${monthName(q.month)}), instead of the assumption (${q.assumedText}).${learnedNow ? ` Learned from history now: ${learnedNow}.` : ''}`;
}
/** An admin may adopt only a learned figure change() calls a real increase, and only while it is not already adopted. */
export const mayAdopt = (l: LearnedDelay) => l.status === 'learned' && l.real && !l.adopted;

// ---------- adoption: an admin event, projected from the log ----------
export type DisruptionDelayEvent =
  | {
      type: 'DISRUPTION_DELAY_ADOPTED';
      key: string;
      kind: DisruptionKind;
      place?: string;
      lane?: string;
      mode?: Mode;
      month: number;
      learnedH: number;
      lo: number;
      hi: number;
      exposedN: number;
      unexposedN: number;
      assumedH?: number;
      /** change()'s verdict at adoption; only 'worse' (a real increase) adopts anything */
      verdict: string;
    }
  | { type: 'DISRUPTION_DELAY_RETIRED'; key: string; reason: string };

/** Security-pack family of each DisruptionDelayEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const DISRUPTION_DELAY_EVENT_FAMILY: Record<DisruptionDelayEvent['type'], FamilyId> = {
  DISRUPTION_DELAY_ADOPTED: 'automation',
  DISRUPTION_DELAY_RETIRED: 'automation',
};

export interface AdoptedDelay {
  key: string;
  kind: DisruptionKind;
  place?: string;
  lane?: string;
  mode?: Mode;
  month: number;
  learnedH: number;
  lo: number;
  hi: number;
  exposedN: number;
  unexposedN: number;
  assumedH?: number;
  at: number;
  by: string;
}
/** Adopted learned delays by key: the latest adoption wins, retiring one returns that key to the assumption. An adoption below the minimum, without a real increase, or with figures that do not hold together adopts nothing. */
export function projectAdoptedDelays(events: Iterable<KernelEvent>): Map<string, AdoptedDelay> {
  const m = new Map<string, AdoptedDelay>();
  for (const e of events) {
    if (e.type === 'DISRUPTION_DELAY_RETIRED') m.delete(e.key);
    else if (e.type === 'DISRUPTION_DELAY_ADOPTED') {
      const ok =
        e.key === learnedKey(e) &&
        e.verdict === 'worse' &&
        Number.isFinite(e.learnedH) &&
        e.learnedH > 0 &&
        Number.isFinite(e.lo) &&
        Number.isFinite(e.hi) &&
        e.lo <= e.learnedH &&
        e.learnedH <= e.hi &&
        e.exposedN >= MIN_DISRUPTION_CASES &&
        e.unexposedN >= MIN_DISRUPTION_CASES &&
        e.month >= 1 &&
        e.month <= 12;
      if (ok) m.set(e.key, { key: e.key, kind: e.kind, place: e.place, lane: e.lane, mode: e.mode, month: e.month, learnedH: e.learnedH, lo: e.lo, hi: e.hi, exposedN: e.exposedN, unexposedN: e.unexposedN, assumedH: e.assumedH, at: e.recordedAt, by: e.actor });
    }
  }
  return m;
}
export const disruptionDelayEventId = (kind: string, key: string, at: number) => evtId('disruption-delay', `${kind}:${key}:${at}`);
/** The adoption event for a learned figure, or null where it may not be adopted. */
export function adoptionEvent(l: LearnedDelay): Extract<DisruptionDelayEvent, { type: 'DISRUPTION_DELAY_ADOPTED' }> | null {
  if (!mayAdopt(l) || l.learnedH == null || l.lo == null || l.hi == null || !l.change) return null;
  const q = l.query;
  return { type: 'DISRUPTION_DELAY_ADOPTED', key: l.key, kind: q.kind, place: q.place, lane: q.lane, mode: q.mode, month: q.month, learnedH: l.learnedH, lo: l.lo, hi: l.hi, exposedN: l.exposedN, unexposedN: l.unexposedN, assumedH: q.assumedH, verdict: l.change.verdict };
}

// ---------- scenarios say which they used ----------
/** The learned figure behind one twin effect, or null where the effect has no history to learn from (air capacity, a carrier stopping, the canal, roads by country). A port effect learns from port congestion unless the caller says weather; customs from customs holds; named road legs from weather on that lane. */
export function learnedForEffect(history: readonly LegDelayObs[], adopted: Map<string, AdoptedDelay>, e: Effect, portKind: DisruptionKind = 'PORT_CONGESTION'): LearnedDelay[] {
  if (e.kind === 'port')
    return [
      learnedDisruptionDelay(
        history,
        { kind: portKind, place: e.loc, mode: 'ocean', month: monthOf(e.start), assumedH: e.hours, assumedText: `${fmtH(e.hours)} at the peak at ${placeName(e.loc)}${portKind === 'WEATHER' ? ', assumed by weather kind and level' : ', a round figure for a stoppage'}` },
        adopted,
      ),
    ];
  if (e.kind === 'customs')
    return [learnedDisruptionDelay(history, { kind: 'CUSTOMS_HOLD', place: e.loc, month: monthOf(e.start), assumedH: e.hours, assumedText: `${fmtH(e.hours)} at the peak at ${placeName(e.loc)}, a round figure` }, adopted)];
  if (e.kind === 'roadlegs')
    return e.legs.map((lane) => {
      const planned = median(history.filter((o) => o.lane === lane && o.mode === 'road' && o.month === monthOf(e.start)).map((o) => o.plannedH));
      return learnedDisruptionDelay(
        history,
        { kind: 'WEATHER', lane, mode: 'road', month: monthOf(e.start), assumedH: planned != null ? e.factor * planned : undefined, assumedText: `road legs ${lane.split('>').map(placeName).join(' to ')} taking ${Math.round(e.factor * 100)}% longer, assumed by weather kind and level` },
        adopted,
      );
    });
  return [];
}

/**
 * A scenario with its delay basis stated, and adopted learned delays used in place of the fixed assumption:
 * port and customs hours become the adopted figure, and a named road leg's share becomes the adopted hours
 * over that lane's typical planned hours. Everything else — window, places, the twin's shapes — is the
 * original scenario's. `sampleStart` is the start the basis is worded for; the effects themselves follow
 * whatever start the run chooses, month included.
 */
export function withLearnedDelays(def: StressDef, history: readonly LegDelayObs[], adopted: Map<string, AdoptedDelay>, opt: { portKind?: DisruptionKind; sampleStart?: number } = {}): StressDef {
  const learned = (effects: Effect[]) => effects.flatMap((e) => learnedForEffect(history, adopted, e, opt.portKind));
  const basis = (effects: Effect[]) => [...new Map(learned(effects).map((l) => [l.key, l.text])).values()];
  const sample = def.effects({ start: opt.sampleStart ?? clock.now() });
  if (!basis(sample).length) return def;
  return {
    ...def,
    effects: (i) =>
      def.effects(i).flatMap((e): Effect[] => {
        const ls = learnedForEffect(history, adopted, e, opt.portKind);
        if ((e.kind === 'port' || e.kind === 'customs') && ls[0]?.source === 'learned-adopted' && ls[0].usedH != null) return [{ ...e, hours: ls[0].usedH }];
        if (e.kind === 'roadlegs') {
          const byFactor = new Map<number, string[]>();
          e.legs.forEach((lane, j) => {
            const l = ls[j];
            const factor = l?.source === 'learned-adopted' && l.usedH != null && l.plannedMedianH ? Math.min(1, l.usedH / l.plannedMedianH) : e.factor;
            byFactor.set(factor, [...(byFactor.get(factor) ?? []), lane]);
          });
          return [...byFactor].map(([factor, legs]) => ({ ...e, legs, factor }));
        }
        return [e];
      }),
    params: (i) => [...def.params(i), ...basis(def.effects(i)).map((value) => ({ label: 'Delay basis', value }))],
    assumes: [...def.assumes, 'Where a learned delay has been adopted for a kind, place and month, the scenario uses it and the delay basis says so; everywhere else the fixed assumption stands. A learned figure is an estimate from past legs, never added to a measured delay.'],
  };
}
