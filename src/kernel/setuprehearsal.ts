// The dress rehearsal (#1384): the client's own last 90 days, run through the new setup before anybody approves it.
// Three questions: which deliveries would have counted as late, what carriers should have charged on these rates, and
// which of their invoices would have been questioned. Only settled values are used; whatever a question still holds is
// counted as not judged, with the reason, and never guessed. Nothing is written.
import { conv } from './audit';
import * as clock from './clock';
import { fold } from './places';
import { auditProspect, FINDING_LABEL, readProspectInvoices, type Finding, type ProspectLeg, type ProspectRate } from './prospect';
import { chargeFor } from './lateness';
import { MODE_SLA } from './sla';
import { carrierOf, dayOf, settled, stamp, type Crew, type MoveMode, type RateData, type ShipRow } from './setupcrew';

const H = 36e5;
const D = 24 * H;
export const REHEARSE_DAYS = 90;
export interface LateRow {
  ref: string;
  route: string;
  mode: MoveMode;
  planned: number;
  delivered: number;
  /** hours past the planned time */
  hours: number;
}
export interface Rehearsal {
  from: number;
  to: number;
  /** shipments of the file that fall in the 90 days */
  shipments: number;
  /** those with a planned and an actual arrival, the only ones lateness can be judged on */
  judged: number;
  late: LateRow[];
  allowances: { mode: MoveMode; hours: number; from: 'agreement' | 'default' }[];
  /** what the late ones would have cost under the agreement's penalty; null when it has none that is settled */
  penaltyInr: number | null;
  priced: number;
  /** base freight the carriers should have charged for the priced ones, in rupees */
  pricedInr: number;
  unpriced: { why: string; n: number }[];
  invoices: { n: number; lines: number; billedInr: number; checked: number; questioned: { invoice: string; carrier: string; ref: string; why: string; billed: number; expected?: number; ccy: Finding['ccy']; inr: number; evidence: string }[]; unchecked: { reason: string; n: number }[] } | null;
  notes: string[];
}
const DEFAULT_LATE = (m: MoveMode) => MODE_SLA[m].etaDriftH;

/** The settled rate for one move; a rate still in question prices nothing. */
function settledRates(c: Crew): RateData[] {
  return c.items.flatMap((i) => {
    const o = i.id.startsWith('rate:') ? settled(i) : undefined;
    const r = o && c.rates.get(`${i.id}|${o.id}`);
    return r ? [r] : [];
  });
}
export function rehearse(c: Crew): Rehearsal | null {
  const seen = c.shipments.filter((s) => !s.ask).map((s) => ({ s, when: stamp(s.delivered, 12) || stamp(s.arrive, 23.98) || stamp(s.depart, 12) })).filter((x) => Number.isFinite(x.when));
  const done = seen.filter((x) => Number.isFinite(stamp(x.s.delivered, 12)));
  if (!done.length && !c.invoices.length) return null;
  const to = done.length ? Math.max(...done.map((x) => x.when)) : Math.max(0, ...seen.map((x) => x.when));
  const from = to - REHEARSE_DAYS * D;
  const inWindow = done.filter((x) => x.when >= from && x.when <= to).map((x) => x.s);
  const notes: string[] = [];
  const term = (key: string) => settled(c.items.find((i) => i.id === `term:${key}`))?.value;

  // ---- late: past the plan by more than the agreement allows, the same test the OS uses for on time (analytics.ts)
  const modes = [...new Set(inWindow.map((s) => s.mode).filter((m): m is MoveMode => !!m))];
  const allowances = modes.map((mode) => {
    const v = term(`late.${mode}`);
    return { mode, hours: v != null ? Number(v) : DEFAULT_LATE(mode), from: v != null ? ('agreement' as const) : ('default' as const) };
  });
  const late: LateRow[] = [];
  let judged = 0;
  for (const s of inWindow) {
    const [plan, act] = [stamp(s.arrive, 23.98), stamp(s.delivered, 12)];
    const allow = allowances.find((a) => a.mode === s.mode);
    if (!Number.isFinite(plan) || !allow) continue;
    judged++;
    const hours = (act - plan) / H;
    if (hours > allow.hours) late.push({ ref: s.ref || `row ${s.row}`, route: `${s.from} to ${s.to}`, mode: s.mode!, planned: plan, delivered: act, hours: Math.round(hours) });
  }
  late.sort((a, b) => b.hours - a.hours);
  if (inWindow.some((s) => s.arrive && !/\d:\d/.test(s.arrive))) notes.push('A planned day with no time is taken to its end, and an actual day at noon, so a delivery on the planned day is on time.');
  const pen = { perLate: Number(term('penalty.perLate') ?? 0), perDay: Number(term('penalty.perDay') ?? 0), cap: term('penalty.cap') as number | undefined };
  const penaltyInr = pen.perLate || pen.perDay ? late.reduce((n, l) => n + chargeFor(pen, (l.hours - allowances.find((a) => a.mode === l.mode)!.hours) / 24), 0) : null;

  // ---- what the carriers should have charged: base freight on the settled rates
  const rates = settledRates(c);
  const why = new Map<string, number>();
  let priced = 0;
  let boxes = 0;
  let pricedInr = 0;
  const miss = (w: string) => void why.set(w, (why.get(w) ?? 0) + 1);
  const laneOf = (a: string, b: string) => `${fold(a)}|${fold(b)}`;
  for (const s of inWindow) {
    const t = [stamp(s.departed, 12), stamp(s.depart, 12), stamp(s.arrive, 12), stamp(s.delivered, 12)].find(Number.isFinite)!;
    const lane = rates.filter((r) => laneOf(r.from, r.to) === laneOf(s.from, s.to) && carrierOf(c, r.carrier) === carrierOf(c, s.carrier));
    const fit = lane.filter((r) => r.validFrom <= t && t <= r.validTo);
    if (!lane.length) miss(c.items.some((i) => i.section === 'rates' && i.ask && !settled(i)) ? 'its rate is still a question, or there is none for the carrier and lane' : 'no rate for the carrier and lane');
    else if (!fit.length) miss('no rate for the date it moved');
    else if (fit.length > 1) miss('several rates by equipment, and the shipment file does not say which it used');
    else if (fit[0].basis === 'kg' && !s.weightKg) miss('the rate is by the kg and the file gives no weight');
    else {
      priced++;
      if (fit[0].basis === 'container') boxes++;
      pricedInr += conv(fit[0].amount * (fit[0].basis === 'kg' ? s.weightKg! : 1), fit[0].ccy, 'INR');
    }
  }
  if (boxes) notes.push('Each row of the shipment file that moves by the container is taken as one container.');

  // ---- their invoices, through the freight audit's own match (prospect.ts)
  let invoices: Rehearsal['invoices'] = null;
  if (c.invoices.length) {
    const read = c.invoices.map((f) => readProspectInvoices(f.rows, f.mapping));
    const lines = read.flatMap((r) => r.items).filter((l) => !done.length || (l.serviceDate ?? l.date) >= from - 30 * D);
    const name = new Map<string, string>();
    for (const r of rates) name.set(carrierOf(c, r.carrier), r.carrier);
    const base: ProspectRate[] = rates.map((r, i) => ({ row: i + 2, carrier: r.carrier, origin: r.from, destination: r.to, code: 'BASE', per: r.basis, rate: r.amount, equipment: r.equipment === '*' ? '' : r.equipment, ccy: r.ccy, mode: r.mode, validFrom: r.validFrom, validTo: r.validTo }));
    const extra: ProspectRate[] = c.items.flatMap((i) => {
      const o = i.id.startsWith('extra:') ? settled(i) : undefined;
      const x = o && c.extras.get(`${i.id}|${o.id}`);
      if (!x || x.term.kind !== 'charge' || !x.term.code || x.term.amount == null) return [];
      return rates.filter((r) => carrierOf(c, r.carrier) === x.carrier).map((r) => ({ row: 0, carrier: r.carrier, origin: r.from, destination: r.to, code: x.term.code!, per: x.term.per ?? 'shipment', rate: x.term.amount, equipment: '', ccy: x.term.ccy ?? r.ccy, mode: r.mode, validFrom: r.validFrom, validTo: r.validTo }));
    });
    const legs: ProspectLeg[] = c.shipments.filter((s) => !s.ask && s.ref && s.carrier).map((s: ShipRow) => ({ row: s.row, ref: s.ref, carrier: name.get(carrierOf(c, s.carrier)) ?? s.carrier, origin: s.from, destination: s.to, mode: s.mode, weightKg: s.weightKg, pickup: stamp(s.departed, 12) || stamp(s.depart, 12) || undefined, delivered: stamp(s.delivered, 23.98) || undefined }));
    const rep = auditProspect({ lines: lines.map((l) => ({ ...l, carrier: name.get(carrierOf(c, l.carrier)) ?? l.carrier })), rates: [...base, ...extra], legs, simulated: true, files: c.invoices.map((f) => f.file) }, to || clock.now());
    invoices = {
      n: rep.counts.invoices,
      lines: rep.counts.lines,
      billedInr: rep.billedInr,
      checked: rep.lineErrors.n,
      questioned: rep.findings.map((f) => ({ invoice: f.invoice, carrier: f.carrier, ref: f.ref, why: FINDING_LABEL[f.kind], billed: f.billed, expected: f.expected, ccy: f.ccy, inr: f.recoverableInr, evidence: f.evidence })),
      unchecked: rep.uncheckedByReason.map(({ reason, n }) => ({ reason, n })),
    };
    const bad = read.reduce((n, r) => n + r.errors.length, 0);
    if (bad) notes.push(`${bad} invoice row${bad === 1 ? ' was' : 's were'} left out because a cell could not be read.`);
  }
  if (allowances.some((a) => a.from === 'default')) notes.push(`Where the agreement does not say when a delivery is late, the OS’s own allowance is used: ${allowances.filter((a) => a.from === 'default').map((a) => `${a.hours} hours by ${a.mode === 'ocean' ? 'sea' : a.mode}`).join(', ')}.`);
  if (done.length) notes.push(`The 90 days end on ${dayOf(to)}, the last delivery in the file.`);
  return { from, to, shipments: inWindow.length, judged, late, allowances, penaltyInr: penaltyInr == null ? null : Math.round(penaltyInr), priced, pricedInr: Math.round(pricedInr), unpriced: [...why].map(([w, n]) => ({ why: w, n })), invoices, notes };
}
