// Where the live version goes wrong, so the next round can be aimed at it (#841). Pure. It is given the LEARNING share
// only: what it shows may reach Claude's prompt, and held-out or final-set results never may.
import type { CustomsFeatures } from './evocustoms';
import type { CustomsItem, EtaItem, GatedKind, RuleItem } from './evolve';
import type { Features } from './features';

export type SpotBy = 'mode' | 'lane' | 'carrier' | 'stage' | 'place';
export interface Spot {
  by: SpotBy;
  key: string;
  n: number; // deliveries in the group
  lost: number; // arrival and customs: hours of error in all; warning: late ones missed plus false alarms
  share: number; // of everything lost
  each: number; // lost per delivery: mean error in hours, or share judged wrong
  /** 99% range of `each` */
  lo: number;
  hi: number;
  /** each, against all deliveries: 2 is twice as wrong as the whole */
  times: number;
}
export const SPOT_MIN = 30;
export const stageOf = (f: Features) => (f.fractionDone < 1 / 3 ? 'early' : f.fractionDone < 2 / 3 ? 'middle' : 'late');
/** `place` is where a shipment clears customs, so only a customs question has one */
export const spotKeys = (f: Features & Partial<Pick<CustomsFeatures, 'customs'>>): [SpotBy, string][] => [...(f.customs ? [['place', f.customs.place] as [SpotBy, string]] : []), ['mode', f.mode], ['lane', f.lane], ['stage', stageOf(f)], ...[...new Set(f.carriers)].map((c): [SpotBy, string] => ['carrier', c])];
export const inSpot = (f: Features, s: Pick<Spot, 'by' | 'key'>) => spotKeys(f).some(([by, key]) => by === s.by && key === s.key);

/** Groups clearly worse than the whole (the 99% range of their mean is above it), the biggest loss first. Groups overlap (a lane has a mode), so shares do not add up. */
function spots(rows: { f: Features; lost: number }[], by: SpotBy[]): Spot[] {
  const total = rows.reduce((a, r) => a + r.lost, 0);
  if (!rows.length || !total) return [];
  const all = total / rows.length;
  const m = new Map<string, Spot & { sq: number }>();
  for (const r of rows)
    for (const [b, key] of spotKeys(r.f)) {
      if (!by.includes(b)) continue;
      const id = `${b}|${key}`;
      const s = m.get(id) ?? { by: b, key, n: 0, lost: 0, share: 0, each: 0, lo: 0, hi: 0, times: 0, sq: 0 };
      s.n++;
      s.lost += r.lost;
      s.sq += r.lost * r.lost;
      m.set(id, s);
    }
  return [...m.values()]
    .filter((s) => s.n >= SPOT_MIN)
    .map(({ sq, ...s }): Spot => {
      const each = s.lost / s.n;
      const half = 2.576 * Math.sqrt(Math.max(0, sq / s.n - each * each) / (s.n - 1)); // 99%: many groups are looked at together
      return { ...s, share: s.lost / total, each, lo: Math.max(0, each - half), hi: each + half, times: each / all };
    })
    .filter((s) => s.lo > all)
    .sort((a, b) => b.lost - a.lost);
}
export const etaSpots = (items: EtaItem[], errs: number[]) => spots(items.map((i, n) => ({ f: i.f, lost: errs[n] })), ['mode', 'lane', 'carrier', 'stage']);
/** Customs is asked on arrival, so there is no stage; carriers do not clear goods, so they are left out. */
export const customsSpots = (items: CustomsItem[], errs: number[]) => spots(items.map((i, n) => ({ f: i.f, lost: errs[n] })), ['place', 'mode', 'lane']);
/** A rule is asked several times on one journey, so there is no one stage to group by. */
export const ruleSpots = (items: RuleItem[], fired: (number | null)[]) => spots(items.map((i, n) => ({ f: i.snaps[0].f, lost: (fired[n] != null) === i.late ? 0 : 1 })), ['mode', 'lane', 'carrier']);

/** What a round is aimed at: a weak spot, a person's own words, or both. */
export interface Aim {
  /** `name` is what the person saw, for the record */
  spot?: Pick<Spot, 'by' | 'key'> & { name?: string };
  words?: string;
}
export const AIM_WORDS_MAX = 300;
/** The aim as the prompt states it. The person's words are quoted as a wish; the test and the rules around it stand. */
export function aimText(a: Aim | undefined, kind: GatedKind): string {
  const words = a?.words?.trim().slice(0, AIM_WORDS_MAX);
  if (!a?.spot && !words) return '';
  const field = a?.spot ? { place: 'f.customs.place', mode: 'f.mode', lane: 'f.lane', carrier: 'f.carriers (contains)', stage: 'stage of the journey from f.fractionDone (early under 1/3, middle, late from 2/3)' }[a.spot.by] : '';
  return `\nAIM OF THIS ROUND\n${a?.spot ? `The current version loses most on ${field} = ${JSON.stringify(a.spot.key)}. The examples below come from there. ${kind === 'rule' ? 'Miss fewer late shipments and raise fewer false alarms' : 'Lower the error'} there with a cause that would hold for other groups too.\n` : ''}${words ? `A person asked for: ${JSON.stringify(words)}\n` : ''}The version is still tested on ALL shipments and must win there, so do not make the others worse.\n`;
}
