// The sandbox's practice case for EU carbon surcharges (#1034): three delivered ocean shipments with an invoice each.
//   1  Nhava Sheva to Rotterdam, ETS billed above the amount agreed on the rate card: a finding
//   2  the same lane with another carrier, ETS as agreed but far above the estimate: a question
//   3  Shanghai to Nhava Sheva, an ETS line on a leg that never touches the EU, with no contract term: flagged
// Everything is made up and written as simulated: the amounts, the rate card terms and the allowance prices. Loaded
// only when the button is pressed; refuses outside the sandbox.
import { CHARGE_LABEL, SAMPLE_CARD_SOURCE, conv, legContract, marketCards, projectAudit, type CardState, type Invoice, type RateCard } from './audit';
import { legCo2 } from './carbon';
import { estimateCarbon, projectEua, type EuaPrice } from './eucarbon';
import { D, H, evtId, hash } from './ids';
import { practiceShip } from './lessons/opscases';
import { project } from './projector';
import { eligibleParties } from './sim';
import type { KernelEvent } from './types';

const r2 = (v: number) => Math.round(v * 100) / 100;
export const PRACTICE_PRICE_SOURCE = 'Practice data: made-up prices, not the market';
/** Made-up allowance prices, one a fortnight over 26 weeks. */
export const practicePrices = (now: number): EuaPrice[] => Array.from({ length: 14 }, (_, i) => ({ date: new Date(now - i * 14 * D - D).toISOString().slice(0, 10), eur: 70 + ((i * 7) % 11) }));

export function practiceCarbon(opts: { canSimulate: boolean; now: number; cards: Map<string, CardState>; events: readonly KernelEvent[] }): KernelEvent[] {
  if (!opts.canSimulate) throw new Error('Practice carbon surcharges are written only in the sandbox.');
  const { now } = opts;
  const parties = eligibleParties('ocean', 'INNSA').map((p) => p.id);
  const ends = now - 6 * D;
  const make = (tag: string, profile: string, clientId: string, oceanLeg: number, lastLeg: number, partyId: string) => {
    const s = practiceShip({ learner: 'practice', lessonId: 'eu-carbon', attempt: 1, now }, { profile, clientId, anchor: { leg: lastLeg, code: 'DELIVERED', at: ends }, doneUpTo: now, tag });
    const leg = s.plan.legs[oceanLeg];
    leg.partyId = partyId;
    // the sample plans for one lane share their references: give each its own, so an invoice finds the right shipment
    const no = String(Number.parseInt(hash(`eu-carbon:${tag}`).slice(0, 6), 36) % 10_000_000).padStart(7, '0');
    leg.details.container = `PRCU${no}`;
    s.plan.refs = { PO: `PO-${clientId}-PRC${no.slice(0, 5)}`, 'Practice case': 'Academy' };
    return { ...s, leg };
  };
  const cases = [
    { ...make('over', 'EXP_OCEAN_EU', 'KES', 1, 2, parties[0]), kind: 'over' as const },
    { ...make('high', 'EXP_OCEAN_EU', 'VEL', 1, 2, parties[1] ?? parties[0]), kind: 'high' as const },
    { ...make('outside', 'IMP_OCEAN_CN', 'KES', 0, 1, parties[0]), kind: 'outside' as const },
  ];
  // pressed again, the case is already there
  if (opts.events.some((e) => e.type === 'SHIPMENT_CREATED' && e.aggregateId === cases[0].id)) return [];
  const out: KernelEvent[] = [];
  const at = now - 30 * 60_000;
  const sys = (agg: string, key: string, body: Record<string, unknown>, when = at) =>
    out.push({ id: evtId('sim', 'eu-carbon', key, String(body.type)), aggregateId: agg, shipmentId: agg, occurredAt: when, recordedAt: when, source: 'sim', actor: 'practice:eu-carbon', ...body } as unknown as KernelEvent);
  sys('_eua', 'prices', { type: 'EUA_PRICE_SET', prices: practicePrices(now), via: PRACTICE_PRICE_SOURCE, sample: true });
  const prices = projectEua([...opts.events, ...out]);
  const market = marketCards(now);
  for (const c of cases) {
    out.push(...c.events);
    const ship = project(c.events, now).get(c.id)!;
    const leg = ship.legs.find((l) => l.seq === c.leg.seq)!;
    const id = `rc:${leg.partyId}:${leg.from}:${leg.to}`;
    const held = opts.cards.get(id);
    let card: RateCard | undefined = market.find((x) => x.id === id);
    if (held) {
      const { publishedBy: _a, publishedAt: _b, history: _c, versions: _d, ...plain } = held;
      card = plain;
    }
    if (!card) continue;
    const kg = legCo2(ship, leg).transportKg;
    const dep = leg.milestones[0].act ?? leg.milestones[0].plannedAt;
    const ets = estimateCarbon('ETS', leg, kg, dep, prices);
    const fuelEu = estimateCarbon('FUELEU', leg, kg, dep, prices);
    let agreed = 0;
    if (c.kind !== 'outside' && ets.ok && fuelEu.ok) {
      agreed = Math.max(1, Math.round(c.kind === 'over' ? (ets.lowEur + ets.highEur) / 2 : ets.highEur * 1.8));
      const note = 'practice tariff, made up';
      const extras = [...(card.extras ?? []).filter((x) => x.code !== 'ETS' && x.code !== 'FUELEU'), { code: 'ETS' as const, unit: 'container' as const, rate: agreed, ccy: 'EUR' as const, note }, { code: 'FUELEU' as const, unit: 'container' as const, rate: Math.max(0.5, r2(fuelEu.highEur * 0.6)), ccy: 'EUR' as const, note }];
      card = { ...card, version: (held?.version ?? 1) + 1 /* above the sandbox's own sample card, version 1, whichever is written first */, extras, validFrom: Math.min(card.validFrom, now - 180 * D), source: `${SAMPLE_CARD_SOURCE}; practice EU carbon terms` };
      sys(id, `card:${id}:${card.version}`, { type: 'RATECARD_PUBLISHED', card });
    } else {
      const extras = card.extras?.filter((x) => x.code !== 'ETS' && x.code !== 'FUELEU');
      if (!held) sys(id, `card:${id}:${card.version}`, { type: 'RATECARD_PUBLISHED', card: { ...card, ...(extras ? { extras } : {}) } });
    }
    const audit = projectAudit(out, new Map([[c.id, ship]]), new Map(), undefined, true);
    const contract = legContract(ship, leg.seq, held && c.kind === 'outside' ? opts.cards : audit.cards, new Map(), audit.evidence);
    const ccy = contract.expected[0]?.ccy ?? 'USD';
    const ref = String(leg.details.container ?? ship.plan.ref);
    const lines = contract.expected
      .filter((e) => e.amount > 0)
      .map((e, i) => ({ n: i + 1, code: e.code, description: CHARGE_LABEL[e.code], ref, amount: r2(conv(e.amount, e.ccy, ccy) * (e.code === 'ETS' && c.kind === 'over' ? 1.6 : 1)) }));
    if (c.kind === 'outside') lines.push({ n: lines.length + 1, code: 'ETS', description: CHARGE_LABEL.ETS, ref, amount: 38 });
    const invoice: Invoice = {
      id: `IP${hash(`practice:eu-carbon:${c.id}`).slice(0, 8).toUpperCase()}`,
      partyId: leg.partyId,
      number: `PRC-${hash(`eu-carbon:${c.id}`).slice(0, 6).toUpperCase()}`,
      date: now - 2 * D,
      ccy,
      lines,
      total: r2(lines.reduce((a, x) => a + x.amount, 0)),
    };
    sys(invoice.id, `inv:${invoice.id}`, { type: 'INVOICE_RECEIVED', invoice }, now - 2 * D + 2 * H);
  }
  return out;
}
