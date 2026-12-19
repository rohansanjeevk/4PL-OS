// Made-up rate cards and diesel prices that come with the sandbox's practice data (#430).
//
// The sandbox seeds them once it holds simulated shipments, so freight audit, tenders, the fuel clause and the
// extras have something to work on without anyone pressing a button. Never in Live (rule 6): `sampleSeed` returns
// nothing there, and the kernel only calls it in the sandbox.
//
//   cards     marketCards(): one card per carrier and lane of the simulator's own lanes. Indian road cards price
//             each truck type, carry a diesel clause and a catalogue of extras. A few cards also get an older
//             version (a flat fuel charge, lower rates), so version history shows
//   diesel    one made-up price per week for the past 26 weeks and the current one, from the week alone, so every
//             copy of the page writes the same figure. Never a future week
//   ids       evt_sim_… from the card id and version, or the week: a reload or a second open copy writes the same
//             events again, which the log keeps once. Written by `system`
//   left alone  a card someone published (any actor but `system`), a card the seed already wrote (its source is
//             SAMPLE_CARD_SOURCE), and a week that already has a price. A plain sample card from the old button is
//             replaced by the richer one as its next version
import type { KernelEvent } from './types';
import { D, evtId } from './ids';
import { SAMPLE_CARD_SOURCE, marketCards, type RateCard } from './audit';
import { termsErrors, weekStart, type DieselPrice } from './surcharges';

export const SAMPLE_DIESEL_SOURCE = 'Sample prices (sandbox, made up)';
export const SAMPLE_DIESEL_WEEKS = 26;

/** The cards that also get an older version: the first Indian road lane's first two carriers, and the first ocean card. */
export function olderVersionIds(cards: RateCard[]): Set<string> {
  const road = cards.filter((c) => c.mode === 'road' && c.fuel);
  const lane = road[0] ? road.filter((c) => c.from === road[0].from && c.to === road[0].to).slice(0, 2) : [];
  const ocean = cards.find((c) => c.mode === 'ocean');
  return new Set([...lane, ...(ocean ? [ocean] : [])].map((c) => c.id));
}

/** The card as it stood a year ago: 6% cheaper, a flat fuel charge instead of the diesel clause, fewer extras. */
export function olderVersion(c: RateCard, anchor: number): RateCard {
  const base = Object.fromEntries(Object.entries(c.base).map(([k, v]) => [k, c.basis === 'kg' ? +(v * 0.94).toFixed(2) : Math.round(v * 0.94)]));
  const charges = c.fuel ? [...c.charges, { code: 'FUEL' as const, amount: Math.round((c.base['*'] ?? 0) * 0.07), ccy: c.ccy, per: 'shipment' as const }] : c.charges;
  const extras = c.extras?.filter((x) => x.code !== 'TOLL' && x.code !== 'STOP');
  const { fuel: _fuel, ...rest } = c;
  void _fuel;
  return { ...rest, version: 1, base, charges, ...(extras ? { extras } : {}), validFrom: anchor - 400 * D, validTo: anchor - 181 * D };
}

/** A made-up diesel price for the week starting `ws`, ₹ per litre: a slow swing between about 87 and 92. */
export function sampleDieselPrice(ws: number): number {
  const n = Math.round(ws / (7 * D));
  return Math.round((89.5 + 1.6 * Math.sin(n * 0.45) + 0.6 * Math.sin(n * 1.3)) * 100) / 100;
}
export function sampleDieselWeeks(now: number, weeks = SAMPLE_DIESEL_WEEKS): DieselPrice[] {
  const cur = weekStart(now);
  const out: DieselPrice[] = [];
  for (let i = weeks; i >= 0; i--) {
    const ws = cur - i * 7 * D; // India keeps no summer time, so each Monday is 7 days after the last
    out.push({ weekStart: ws, inrPerL: sampleDieselPrice(ws) });
  }
  return out;
}

export interface SeedInput {
  workspace: 'live' | 'sandbox';
  now: number;
  /** the cards on record now, with who published them */
  cards: Map<string, Pick<RateCard, 'version' | 'source'> & { publishedBy: string }>;
  /** weeks that already have a diesel price */
  dieselWeeks: Set<number>;
  /** an event already in the log or on its way */
  has: (id: string) => boolean;
}

const cardEvent = (c: RateCard, at: number): KernelEvent =>
  ({ id: evtId('sim', 'samplecard', c.id, 'v', c.version), aggregateId: c.id, shipmentId: c.id, type: 'RATECARD_PUBLISHED', card: c, occurredAt: at, recordedAt: at, source: 'sim', actor: 'system' }) as KernelEvent;

/** The sample cards and diesel prices the sandbox still needs; nothing in Live. Every card passes the rate card checks. */
export function sampleSeed(x: SeedInput): KernelEvent[] {
  if (x.workspace !== 'sandbox') return [];
  const anchor = weekStart(x.now);
  const cards = marketCards(anchor).filter((c) => !termsErrors(c).length);
  const older = olderVersionIds(cards);
  const out: KernelEvent[] = [];
  for (const c of cards) {
    const prev = x.cards.get(c.id);
    if (prev && (prev.publishedBy !== 'system' || prev.source === SAMPLE_CARD_SOURCE)) continue;
    const evs = prev
      ? [cardEvent({ ...c, version: prev.version + 1 }, x.now)] // the old button's plain card: the richer card is its next version
      : older.has(c.id)
        ? [cardEvent(olderVersion(c, anchor), anchor - 400 * D), cardEvent({ ...c, version: 2 }, anchor - 180 * D)]
        : [cardEvent(c, anchor - 180 * D)];
    for (const e of evs) if (!x.has(e.id)) out.push(e);
  }
  for (const p of sampleDieselWeeks(x.now)) {
    if (x.dieselWeeks.has(p.weekStart)) continue;
    const id = evtId('sim', 'samplediesel', p.weekStart);
    if (x.has(id)) continue;
    const at = Math.min(x.now, p.weekStart + 6 * 36e5);
    // as setDieselPrices writes it: the event's source is where the price came from
    out.push({ id, aggregateId: 'DIESEL', shipmentId: 'DIESEL', type: 'DIESEL_PRICE_SET', prices: [p], source: SAMPLE_DIESEL_SOURCE, occurredAt: at, recordedAt: at, actor: 'system' } as unknown as KernelEvent);
  }
  return out;
}
