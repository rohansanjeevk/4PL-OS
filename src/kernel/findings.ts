// More recovery types (#567): rule-based detectors that look for money owed back in places the line-by-line freight
// audit does not, and list each as a finding with its evidence. A finding is not a case: a person reads it and opens a
// recovery case from it (recovery.ts), and nothing is raised or sent to a carrier without that person.
//
//   service-failure   a leg late beyond the carrier's guaranteed service on its rate card (`serviceCredit`), counting
//                     only the carrier's own delay (a leg that started late because the leg before it ran late is
//                     judged on its own transit); the client contract's late allowance (#126) and penalty are evidence
//   demurrage         demurrage billed for days the container could not be collected: the line released it (recorded
//                     release, else the AVAILABLE milestone) later than planned after discharge or customs clearance
//   reweigh           a billed chargeable weight (written on the invoice line) above our weight: the documents' gross
//                     weight, else the product master, else the booking; with air volume weight from the product master
//   rebate            a volume tier on the rate card (`volumeTiers`) the month's shipments reached, not applied to the
//                     base freight billed that month
//   index             a fuel line above the card's fuel clause at the week's diesel price (#387), or a rupee invoice for a
//                     foreign-currency card billed at an exchange rate above finance's rate on the invoice date
//   overpayment       paid twice (a re-sent invoice paid in a second run) or paid more than the amount approved now (a
//                     credit settled after the run was drafted), from approved payment runs whose pay date has passed; or
//                     approved for more than its lines come to, before the audit refused that (#1423)
//   gst-input         carrier invoices missing from, or taxed differently on, the GST portal's supplier statement the
//                     team imports (a spreadsheet they download; nothing here calls any portal). A matching report, not
//                     tax advice
//   post-payment      the prospect audit (#486) run each month over a client's invoices paid in full: what it finds
//                     recoverable after payment
//
// An invoice line belongs to one case at most: a finding whose lines are already in a case (from the audit or from a
// finding) is left out, and opening a case from a finding takes its lines out of the audit's "Ready to open".
//
// Pure: reads state, writes nothing.
import type { ShipmentState, LegState, Mode } from './types';
import { exactMoney, rateMoney } from './intl';
import { CHARGE_LABEL, SAMPLE_CARD_SOURCE, cardAt, conv, gateOut, totalGap, DEFAULT_DEMURRAGE, type CardState, type InvoiceState, type LegContract, type LineMatch, type RateCard } from './audit';
import type { Ccy } from './orders';
import type { PayRunState } from './payables';
import type { Doc } from './docs';
import type { ProductMaster } from './product';
import { hasSize } from './product';
import type { ContractState } from './clientcontract';
import { penaltyOf } from './clientcontract';
import { shipSla } from './sla';
import { CLIENT, LOC, PARTY, canonicalRef } from './ref';
import { evtId, hash } from './ids';
import type { RecoveryCase, RecoveryLedger } from './recovery';
import { auditProspect, type ProspectLeg, type ProspectLine, type ProspectRate } from './prospect';

const D = 864e5;
const H = 36e5;
const r2 = (v: number) => Math.round(v * 100) / 100;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const hrs = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1)} days` : `${Math.round(h)} h`);
const kg = (v: number) => `${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg`;
const pname = (id: string) => PARTY[id]?.name ?? id;
const lname = (id: string) => LOC[id]?.name ?? id;

/** Events for the detectors' inputs: the line's release of a container (a person records it from the delivery order or
 *  the terminal), and the GST supplier statement the team downloads and imports. Both contributor. */
export type FindingEvent =
  | {
      type: 'CONTAINER_RELEASED';
      legSeq: number;
      at: number;
      ref?: string;
      sample?: boolean;
    }
  | {
      type: 'GST_STATEMENT_IMPORTED';
      period: string;
      rows: GstStatementRow[];
      via: string;
      sample?: boolean;
    };

/** Security-pack family of each FindingEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const FINDING_EVENT_FAMILY: Record<FindingEvent['type'], FamilyId> = {
  CONTAINER_RELEASED: 'shipments',
  GST_STATEMENT_IMPORTED: 'audit',
};

export { recoveryTermsErrors, type ServiceCredit, type VolumeTiers } from './recoveryterms';
import { recoveryTermsErrors, type VolumeTiers } from './recoveryterms';
import type { FamilyId } from './eventfamily';

// ---------- findings ----------
export interface FindingLine {
  invoiceId: string;
  invoiceNumber: string;
  n: number;
}
export interface Finding {
  id: string;
  type: string;
  /** which rule found it, for the evidence and the case */
  rule: string;
  title: string;
  partyId: string;
  clientId?: string;
  shipmentId?: string;
  ref?: string;
  ccy: Ccy;
  amount: number;
  amountInr: number;
  evidence: string[];
  /** when it happened: delivery, invoice date or payment */
  at: number;
  /** the invoice lines it rests on; each line goes into one case at most */
  lines: FindingLine[];
  /** a line of it is also flagged by the freight audit: opening either takes the line */
  alsoAudit: boolean;
  /** a caveat shown with it */
  note?: string;
  simulated: boolean;
}
export const RULE_LABEL: Record<string, string> = {
  'late-guarantee': 'Late beyond the guaranteed service',
  'late-release': 'Container released late',
  reweigh: 'Billed weight above ours',
  'tier-missed': 'Volume tier not applied',
  'fuel-index': 'Fuel above the clause',
  'fx-index': 'Exchange rate above finance’s rate',
  'paid-twice': 'Paid twice',
  'paid-over': 'Paid more than approved',
  'over-lines': 'Approved above its lines',
  'gst-missing': 'Missing from the GST statement',
  'gst-differs': 'Tax differs on the GST statement',
  'post-payment': 'Monthly post-payment audit',
  'carbon-contract': 'EU carbon surcharge outside the contract',
  'parcel-zone': 'Parcel billed in the wrong zone',
  'parcel-weight': 'Parcel billed above our chargeable weight',
  'parcel-slab': 'Parcel price above the published slab',
};
const AUDIT_FLAGS = new Set(['over', 'included', 'unexpected', 'duplicate', 'no-evidence']);
const fid = (s: string) => `F${hash(s).slice(0, 10).toUpperCase()}`;
export const caseIdOf = (f: Pick<Finding, 'id'>) => `RC${hash(`finding:${f.id}`).slice(0, 9).toUpperCase()}`;

/** Invoice lines already in a case that is not rejected, from the audit or from a finding: `invoiceId:n`. */
export function takenLines(ledger: Pick<RecoveryLedger, 'cases'>): Set<string> {
  const out = new Set<string>();
  for (const c of ledger.cases) {
    if (c.status === 'rejected') continue;
    const s = c.source;
    if (s.kind === 'audit') for (const n of s.lines) out.add(`${s.invoiceId}:${n}`);
    else if (s.kind === 'finding') for (const l of s.lines ?? []) out.add(`${l.invoiceId}:${l.n}`);
  }
  return out;
}
/** The case a person opens from a finding: same amount, evidence and lines; a manual step still raises it. */
export function caseFromFinding(f: Finding): RecoveryCase {
  return {
    id: caseIdOf(f),
    type: f.type,
    partyId: f.partyId,
    ...(f.clientId ? { clientId: f.clientId } : {}),
    ...(f.shipmentId ? { shipmentId: f.shipmentId } : {}),
    ...(f.ref ? { ref: f.ref } : {}),
    ccy: f.ccy,
    amount: r2(f.amount),
    amountInr: r2(f.amountInr),
    description: f.title.slice(0, 500),
    evidence: [...f.evidence, ...(f.note ? [f.note] : [])].slice(0, 20).map((x) => x.slice(0, 400)),
    source: {
      kind: 'finding',
      findingId: f.id,
      rule: f.rule,
      lines: f.lines.map((l) => ({ invoiceId: l.invoiceId, n: l.n })),
    },
    ...(f.simulated ? { sample: true } : {}),
  };
}

const legEnd = (l: LegState) => l.milestones[l.milestones.length - 1];
const legStart = (l: LegState) => l.milestones[0];
const act = (l: LegState, code: string) => l.milestones.find((m) => m.code === code);
const lineOf = (inv: InvoiceState, m: LineMatch): FindingLine => ({
  invoiceId: inv.id,
  invoiceNumber: inv.number,
  n: m.n,
});
const cardOf = (cards: Map<string, CardState>, l: LegState) => {
  const c = cards.get(`rc:${l.partyId}:${l.from}:${l.to}`);
  return c ? cardAt(c, legStart(l)?.act ?? legStart(l)?.plannedAt ?? NaN) : undefined;
};

// ---------- 1. service failure credits ----------
/**
 * Legs late beyond the carrier's guaranteed service. The carrier's own delay is how much later the leg ended than
 * planned, less how much later it started (it cannot make up for a late hand-over). The credit is the guarantee's
 * share of the leg's base freight under its contract.
 */
export function serviceFailures(inp: {
  ships: Iterable<ShipmentState>;
  cards: Map<string, CardState>;
  contractFor: (sid: string, seq: number) => LegContract;
  contracts?: Map<string, ContractState>;
  sandbox: boolean;
}): Finding[] {
  const out: Finding[] = [];
  for (const s of inp.ships)
    for (const l of s.legs) {
      const end = legEnd(l);
      if (end?.act == null) continue;
      const card = cardOf(inp.cards, l);
      const g = card?.serviceCredit;
      if (!card || !g || recoveryTermsErrors(card).length) continue;
      const lateEndH = (end.act - end.plannedAt) / H;
      const st = legStart(l);
      const lateStartH = Math.max(0, st?.act != null ? (st.act - st.plannedAt) / H : 0);
      const ownH = lateEndH - lateStartH;
      if (!(ownH > g.lateH)) continue;
      const c = inp.contractFor(s.id, l.seq);
      const base = c.expected.find((x) => x.code === 'BASE');
      if (!base || !(base.amount > 0)) continue;
      const amount = r2((base.amount * g.creditPct) / 100);
      const ev = [
        `Leg ${l.seq} ${lname(l.from)} to ${lname(l.to)} with ${pname(l.partyId)}: planned to end ${iso(end.plannedAt)}, ended ${iso(end.act)} (from the shipment’s milestones)`,
        `The carrier’s own delay: ${hrs(ownH)}${lateStartH > 0 ? ` (ended ${hrs(lateEndH)} late, less ${hrs(lateStartH)} it started late)` : ''}`,
        `Guaranteed service on rate card v${card.version}: ${g.creditPct}% of base freight back when more than ${hrs(g.lateH)} late`,
        `Base freight under the contract: ${exactMoney(base.amount, base.ccy)} (${base.why})`,
      ];
      if (s.actualDelivery != null) {
        const allowH = shipSla(s).etaDriftH;
        const lateShipH = (s.actualDelivery - s.plannedEta) / H;
        ev.push(
          lateShipH > allowH
            ? `The delivery was late for the client too: ${hrs(lateShipH)} past plan, beyond the ${hrs(allowH)} allowed`
            : `The delivery was within the client’s allowance of ${hrs(allowH)}`,
        );
        const ct = inp.contracts?.get(s.plan.clientId);
        const p = ct?.terms ? penaltyOf(s, ct.terms) : null;
        if (p) ev.push(`The client contract’s late-delivery penalty on it: ${exactMoney(p.amountInr, 'INR')}`);
      }
      out.push({
        id: fid(`sf:${s.id}:${l.seq}`),
        type: 'service-failure',
        rule: 'late-guarantee',
        title: `Service failure credit on ${s.plan.ref}, leg ${l.seq}: ${hrs(ownH)} late against a ${hrs(g.lateH)} guarantee`,
        partyId: l.partyId,
        clientId: s.plan.clientId,
        shipmentId: s.id,
        ref: s.plan.ref,
        ccy: base.ccy,
        amount,
        amountInr: r2(conv(amount, base.ccy, 'INR')),
        evidence: ev,
        at: end.act,
        lines: [],
        alsoAudit: false,
        simulated: inp.sandbox,
      });
    }
  return out;
}

// ---------- 2. demurrage and detention disputes ----------
export interface Release {
  at: number;
  ref?: string;
}
export const releaseKey = (sid: string, seq: number) => `${sid}:${seq}`;
/** Releases people recorded (CONTAINER_RELEASED), by shipment and leg; the latest wins. */
export function projectReleases(events: readonly { type: string; shipmentId: string; [k: string]: unknown }[]): Map<string, Release> {
  const m = new Map<string, Release>();
  for (const e of events)
    if (e.type === 'CONTAINER_RELEASED' && typeof e.at === 'number' && typeof e.legSeq === 'number')
      m.set(releaseKey(e.shipmentId, e.legSeq), {
        at: e.at,
        ...(typeof e.ref === 'string' && e.ref ? { ref: e.ref } : {}),
      });
  return m;
}
/**
 * Demurrage billed for days the box could not be collected. Ready is customs clearance (discharge when there was
 * none); the line should release it within the planned gap. Every whole day past that, inside the chargeable days the
 * clock counts, is disputed at the card's daily rate, never more than the line billed.
 */
export function demurrageDisputes(inp: {
  ships: Map<string, ShipmentState>;
  invoices: InvoiceState[];
  cards: Map<string, CardState>;
  releases: Map<string, Release>;
  unitsOf?: (s: ShipmentState) => number;
  sandbox: boolean;
}): Finding[] {
  const out: Finding[] = [];
  for (const inv of inp.invoices)
    for (const m of inv.matches) {
      if (m.code !== 'DEMURRAGE' || !m.shipmentId || m.legSeq == null || !(m.amount > 0)) continue;
      const s = inp.ships.get(m.shipmentId);
      const l = s?.legs.find((x) => x.seq === m.legSeq);
      if (!s || !l || l.mode !== 'ocean') continue;
      const disc = act(l, 'DISCHARGED');
      const cus = act(l, 'CUSTOMS_CLEARED');
      const avail = act(l, 'AVAILABLE');
      const ready = cus?.act ?? disc?.act;
      const rec = inp.releases.get(releaseKey(s.id, l.seq));
      const released = rec?.at ?? avail?.act;
      const out_ = gateOut(s, l.seq);
      if (disc?.act == null || ready == null || released == null || out_ == null || !avail) continue;
      const plannedGapH = Math.max(0, (avail.plannedAt - (cus ?? disc).plannedAt) / H);
      const lostH = (Math.min(released, out_) - ready) / H - plannedGapH;
      const lostDays = Math.floor(lostH / 24);
      if (lostDays < 1) continue;
      const card = cardOf(inp.cards, l);
      const dm = card?.demurrage ?? DEFAULT_DEMURRAGE;
      const days = Math.max(0, Math.ceil((out_ - disc.act) / D));
      const chargeable = Math.max(0, days - dm.freeDays);
      const disputedDays = Math.min(lostDays, chargeable);
      if (disputedDays < 1) continue;
      const units = Math.max(1, inp.unitsOf?.(s) ?? 1);
      const amount = r2(Math.min(m.amount, conv(disputedDays * dm.perDay * units, dm.ccy, inv.ccy)));
      if (!(amount > 0)) continue;
      out.push({
        id: fid(`dm:${inv.id}:${m.n}`),
        type: 'demurrage',
        rule: 'late-release',
        title: `Demurrage dispute on invoice ${inv.number}, line ${m.n} (${s.plan.ref}): ${disputedDays} day${disputedDays === 1 ? '' : 's'} the container was not released`,
        partyId: inv.partyId,
        clientId: s.plan.clientId,
        shipmentId: s.id,
        ref: s.plan.ref,
        ccy: inv.ccy,
        amount,
        amountInr: r2(conv(amount, inv.ccy, 'INR')),
        evidence: [
          `Discharged at ${lname(l.to)} ${iso(disc.act)}${cus?.act != null ? `, customs cleared ${iso(cus.act)}` : ''} (from the shipment’s milestones)`,
          `Released ${iso(released)} ${rec ? `as recorded${rec.ref ? `, release reference ${rec.ref}` : ''}` : '(the AVAILABLE milestone)'}; planned ${hrs(plannedGapH)} after it was ready, so ${lostDays} whole day${lostDays === 1 ? '' : 's'} late`,
          `Gate-out ${iso(out_)}: ${days} days in the terminal, ${dm.freeDays} free (${card?.demurrage ? `rate card v${card.version}` : 'standard terms, no card'}), ${chargeable} chargeable`,
          `Line ${m.n} billed ${exactMoney(m.amount, inv.ccy)}; ${disputedDays} day${disputedDays === 1 ? '' : 's'} × ${rateMoney(dm.perDay, dm.ccy)} × ${units} container${units === 1 ? '' : 's'} disputed`,
        ],
        at: inv.date,
        lines: [lineOf(inv, m)],
        alsoAudit: AUDIT_FLAGS.has(m.status),
        simulated: inp.sandbox,
      });
    }
  return out;
}

// ---------- 3. weight and size corrections ----------
/** Air volume weight: 6,000 cm³ to the kg, the IATA divisor (167 kg a cubic metre). */
export const AIR_KG_PER_CBM = 1e6 / 6000;
const KG_RE = /(\d[\d,]*(?:\.\d+)?)\s*(?:kgs?|kilograms?)\b/i;
/** The kilograms an invoice line says it charged for, when it says. */
export function billedKg(description: string): number | null {
  const m = KG_RE.exec(description);
  if (!m) return null;
  const v = Number(m[1].replace(/,/g, ''));
  return v > 0 ? v : null;
}
export interface OurWeight {
  grossKg: number;
  basis: 'documents' | 'product master' | 'booking';
  volumeKg?: number;
  chargeableKg: number;
  notes: string[];
}
/** Our weight for a shipment: the documents' gross weight, else the product master's, else the booking; with air volume weight when every line has a size. */
export function ourWeight(s: ShipmentState, mode: Mode, docs?: Doc[], master?: ProductMaster): OurWeight {
  const notes: string[] = [];
  const docW = (docs ?? []).map((d) => ({ d, v: Number(d.fields?.grossWeightKg?.value) })).filter((x) => x.v > 0);
  let fromMaster: number | null = null;
  let cbm: number | null = null;
  if (master && s.plan.lines?.length) {
    let w = 0,
      v = 0,
      allW = true,
      allV = true;
    for (const ln of s.plan.lines) {
      const p = master.items.get(ln.sku);
      const pk = Math.ceil(Math.max(1, ln.qty ?? 1) / Math.max(1, p?.unitsPer ?? 1));
      if (p?.grossKg) w += pk * p.grossKg;
      else allW = false;
      if (p && hasSize(p)) v += pk * p.l! * p.w! * p.h!;
      else allV = false;
    }
    if (allW && w > 0) fromMaster = w;
    if (allV && v > 0) cbm = v;
  }
  let grossKg: number;
  let basis: OurWeight['basis'];
  if (docW.length) {
    const top = docW.reduce((a, b) => (b.v > a.v ? b : a));
    grossKg = top.v;
    basis = 'documents';
    notes.push(`Gross weight on the ${top.d.name}: ${kg(top.v)}${docW.length > 1 ? ` (the highest of ${docW.length} documents)` : ''}`);
  } else if (fromMaster != null) {
    grossKg = fromMaster;
    basis = 'product master';
    notes.push(`Gross weight from the product master for the order lines carried: ${kg(fromMaster)}`);
  } else {
    grossKg = s.plan.weightKg;
    basis = 'booking';
    notes.push(`Gross weight on the booking: ${kg(s.plan.weightKg)} (no document or product weight on file)`);
  }
  let volumeKg: number | undefined;
  if (mode === 'air' && cbm != null) {
    volumeKg = cbm * AIR_KG_PER_CBM;
    notes.push(`Volume weight from the product master’s package sizes: ${cbm.toFixed(2)} m³ × 167 = ${kg(volumeKg)}`);
  }
  return {
    grossKg,
    basis,
    volumeKg,
    chargeableKg: Math.max(grossKg, volumeKg ?? 0),
    notes,
  };
}
/** Tolerance before a billed weight is disputed: 2% or 5 kg, whichever is more. */
export const REWEIGH_TOL = { pct: 0.02, kg: 5 };
export function reweighs(inp: { ships: Map<string, ShipmentState>; invoices: InvoiceState[]; docs?: Map<string, Doc[]>; master?: ProductMaster; sandbox: boolean }): Finding[] {
  const out: Finding[] = [];
  for (const inv of inp.invoices)
    for (const m of inv.matches) {
      if (m.code === 'TAX' || !m.shipmentId || !(m.amount > 0)) continue;
      const b = billedKg(m.description);
      if (b == null) continue;
      const s = inp.ships.get(m.shipmentId);
      const l = s?.legs.find((x) => x.seq === m.legSeq) ?? s?.legs.find((x) => x.partyId === inv.partyId);
      if (!s || !l) continue;
      const w = ourWeight(s, l.mode, inp.docs?.get(s.id), inp.master);
      const extra = b - w.chargeableKg;
      if (!(extra > Math.max(REWEIGH_TOL.kg, w.chargeableKg * REWEIGH_TOL.pct))) continue;
      const perKg = m.amount / b;
      const amount = r2(extra * perKg);
      out.push({
        id: fid(`rw:${inv.id}:${m.n}`),
        type: 'reweigh',
        rule: 'reweigh',
        title: `Reweigh dispute on invoice ${inv.number}, line ${m.n} (${s.plan.ref}): billed ${kg(b)}, ours ${kg(w.chargeableKg)}`,
        partyId: inv.partyId,
        clientId: s.plan.clientId,
        shipmentId: s.id,
        ref: s.plan.ref,
        ccy: inv.ccy,
        amount,
        amountInr: r2(conv(amount, inv.ccy, 'INR')),
        evidence: [
          `Line ${m.n} “${m.description}”: ${exactMoney(m.amount, inv.ccy)} for ${kg(b)}, ${rateMoney(perKg, inv.ccy)} a kg`,
          ...w.notes,
          `Our chargeable weight ${kg(w.chargeableKg)} (${w.volumeKg != null && w.volumeKg > w.grossKg ? 'volume' : 'gross'}); ${kg(extra)} billed above it`,
        ],
        at: inv.date,
        lines: [lineOf(inv, m)],
        alsoAudit: AUDIT_FLAGS.has(m.status),
        simulated: inp.sandbox,
      });
    }
  return out;
}

// ---------- 4. volume rebates and tiered rates ----------
const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7);
/** Shipments per month on each card's lane with its carrier, counted at the leg's start. */
export function laneVolumes(ships: Iterable<ShipmentState>): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of ships)
    for (const l of s.legs) {
      const t = legStart(l)?.act;
      if (t == null) continue;
      const k = `rc:${canonicalRef('party', l.partyId)}:${canonicalRef('location', l.from)}:${canonicalRef('location', l.to)}|${monthOf(t)}`;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
  return m;
}
export function tierFor(v: VolumeTiers, n: number) {
  return v.tiers.filter((t) => n >= t.from).sort((a, b) => b.from - a.from)[0] ?? null;
}
/**
 * Base freight billed in a month whose shipments reached a tier, above the tier's price. The undiscounted contract
 * price is the audit's expected base; anything billed above that is the audit's overcharge, not counted here.
 */
export function volumeRebates(inp: {
  ships: Map<string, ShipmentState>;
  invoices: InvoiceState[];
  cards: Map<string, CardState>;
  contractFor: (sid: string, seq: number) => LegContract;
  sandbox: boolean;
}): Finding[] {
  const vols = laneVolumes(inp.ships.values());
  const groups = new Map<
    string,
    {
      card: CardState;
      month: string;
      n: number;
      pct: number;
      from: number;
      lines: { inv: InvoiceState; m: LineMatch; owed: number }[];
    }
  >();
  for (const inv of inp.invoices)
    for (const m of inv.matches) {
      if (m.code !== 'BASE' || !m.shipmentId || m.legSeq == null || m.expected == null || !(m.expected > 0)) continue;
      const s = inp.ships.get(m.shipmentId);
      const l = s?.legs.find((x) => x.seq === m.legSeq);
      const t = l && legStart(l)?.act;
      if (!s || !l || t == null) continue;
      const card = cardOf(inp.cards, l);
      if (!card?.volumeTiers || recoveryTermsErrors(card).length) continue;
      if (inp.contractFor(s.id, l.seq).source !== 'ratecard') continue;
      const month = monthOf(t);
      const n = vols.get(`${card.id}|${month}`) ?? 0;
      const tier = tierFor(card.volumeTiers, n);
      if (!tier) continue;
      const due = m.expected * (1 - tier.discountPct / 100);
      const owed = Math.min(m.amount, m.expected) - due;
      if (!(owed > Math.max(1, m.expected * 0.005))) continue;
      const key = `${card.id}|${month}|${inv.ccy}`;
      const g = groups.get(key) ?? {
        card,
        month,
        n,
        pct: tier.discountPct,
        from: tier.from,
        lines: [],
      };
      g.lines.push({ inv, m, owed });
      groups.set(key, g);
    }
  const out: Finding[] = [];
  for (const [key, g] of groups) {
    const ccy = g.lines[0].inv.ccy;
    const amount = r2(g.lines.reduce((a, x) => a + r2(x.owed), 0));
    const clients = new Set(g.lines.map((x) => inp.ships.get(x.m.shipmentId!)?.plan.clientId));
    const one = g.lines.length === 1 ? inp.ships.get(g.lines[0].m.shipmentId!) : undefined;
    out.push({
      id: fid(`vt:${key}`),
      type: 'rebate',
      rule: 'tier-missed',
      title: `Volume tier not applied: ${pname(g.card.partyId)} ${lname(g.card.from)} to ${lname(g.card.to)}, ${g.month}, ${g.n} shipments reached the ${g.pct}% tier`,
      partyId: g.card.partyId,
      ...(clients.size === 1 && [...clients][0] ? { clientId: [...clients][0] } : {}),
      ...(one ? { shipmentId: one.id, ref: one.plan.ref } : {}),
      ccy,
      amount,
      amountInr: r2(conv(amount, ccy, 'INR')),
      evidence: [
        `Rate card v${g.card.version}: ${g.card.volumeTiers!.tiers.map((t) => `${t.discountPct}% off base freight from ${t.from} shipments a month`).join('; ')}`,
        `${g.n} shipments started on this lane with this carrier in ${g.month} (from the shipments’ milestones)`,
        ...g.lines
          .slice(0, 15)
          .map(
            (x) => `Invoice ${x.inv.number} line ${x.m.n}: billed ${exactMoney(x.m.amount, ccy)}, contract ${exactMoney(x.m.expected!, ccy)} less ${g.pct}% = ${exactMoney(x.m.expected! * (1 - g.pct / 100), ccy)}, ${exactMoney(x.owed, ccy)} to come back`,
          ),
        ...(g.lines.length > 15 ? [`and ${g.lines.length - 15} more lines`] : []),
      ].slice(0, 20),
      at: Math.max(...g.lines.map((x) => x.inv.date)),
      lines: g.lines.map((x) => lineOf(x.inv, x.m)),
      alsoAudit: g.lines.some((x) => AUDIT_FLAGS.has(x.m.status)),
      simulated: inp.sandbox,
    });
  }
  return out;
}

// ---------- 5. currency and fuel index errors ----------
export interface FxEntry {
  ccy: Ccy;
  rate: number;
  date: number;
}
/** Finance's rate for a currency on a day: the latest entry dated on or before it; null when there is none. */
export function fxOn(fx: FxEntry[], ccy: Ccy, t: number): FxEntry | null {
  let best: FxEntry | null = null;
  for (const f of fx) if (f.ccy === ccy && f.date <= t && f.rate > 0 && (!best || f.date >= best.date)) best = f;
  return best;
}
/** Index differences below this are left alone: 0.5% of the amount, and at least ₹50. */
export const INDEX_TOL = { pct: 0.005, inr: 50 };
export function indexErrors(inp: {
  ships: Map<string, ShipmentState>;
  invoices: InvoiceState[];
  cards: Map<string, CardState>;
  contractFor: (sid: string, seq: number) => LegContract;
  fx: FxEntry[];
  sandbox: boolean;
}): Finding[] {
  const out: Finding[] = [];
  for (const inv of inp.invoices)
    for (const m of inv.matches) {
      if (!m.shipmentId || m.legSeq == null || !(m.amount > 0)) continue;
      const s = inp.ships.get(m.shipmentId);
      const l = s?.legs.find((x) => x.seq === m.legSeq);
      if (!s || !l) continue;
      const card = cardOf(inp.cards, l);
      if (!card) continue;
      const base = {
        partyId: inv.partyId,
        clientId: s.plan.clientId,
        shipmentId: s.id,
        ref: s.plan.ref,
        at: inv.date,
        lines: [lineOf(inv, m)],
        alsoAudit: AUDIT_FLAGS.has(m.status),
        simulated: inp.sandbox,
      };
      if (m.code === 'FUEL' && card.fuel) {
        const e = inp.contractFor(s.id, l.seq).expected.find((x) => x.code === 'FUEL');
        if (!e) continue;
        const exp = conv(e.amount, e.ccy, inv.ccy);
        const over = m.amount - exp;
        if (!(over > Math.max(exp * INDEX_TOL.pct, conv(INDEX_TOL.inr, 'INR', inv.ccy)))) continue;
        out.push({
          ...base,
          id: fid(`fi:${inv.id}:${m.n}`),
          type: 'index',
          rule: 'fuel-index',
          title: `Fuel above the clause on invoice ${inv.number}, line ${m.n} (${s.plan.ref})`,
          ccy: inv.ccy,
          amount: r2(over),
          amountInr: r2(conv(over, inv.ccy, 'INR')),
          evidence: [
            `Line ${m.n} billed ${exactMoney(m.amount, inv.ccy)}`,
            `The clause on rate card v${card.version} at the week’s diesel price: ${exactMoney(m.amount - r2(over), inv.ccy)} (${e.why})`,
            `${exactMoney(over, inv.ccy)} above the index`,
          ],
        });
      } else if (m.code === 'BASE' && inv.ccy === 'INR' && card.ccy !== 'INR' && m.expected != null && m.expected > 0) {
        const f = fxOn(inp.fx, card.ccy, inv.date);
        if (!f) continue;
        const inCard = conv(m.expected, inv.ccy, card.ccy);
        const atIndex = inCard * f.rate;
        const over = m.amount - atIndex;
        if (!(over > Math.max(atIndex * INDEX_TOL.pct, INDEX_TOL.inr))) continue;
        out.push({
          ...base,
          id: fid(`fx:${inv.id}:${m.n}`),
          type: 'index',
          rule: 'fx-index',
          title: `Exchange rate above finance’s rate on invoice ${inv.number}, line ${m.n} (${s.plan.ref})`,
          ccy: 'INR',
          amount: r2(over),
          amountInr: r2(over),
          evidence: [
            `Line ${m.n} billed ${exactMoney(m.amount, 'INR')} for ${exactMoney(inCard, card.ccy)} on rate card v${card.version}: ${rateMoney(m.amount / inCard, 'INR')} to the ${card.ccy}`,
            `Finance’s rate on ${iso(inv.date)}: ${rateMoney(f.rate, 'INR')} to the ${card.ccy} (entered for ${iso(f.date)})`,
            `${exactMoney(over, 'INR')} above the amount at that rate`,
          ],
        });
      }
    }
  return out;
}

// ---------- 6. overpayments ----------
const normNo = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const lineSig = (i: InvoiceState) =>
  `${i.partyId}|${r2(i.total)}|${i.ccy}|${i.lines
    .filter((l) => l.code !== 'TAX')
    .map((l) => `${l.code}:${l.ref}:${r2(l.amount)}`)
    .sort()
    .join(',')}`;
/**
 * Overpayments from the payment runs: an invoice paid twice (the same carrier's invoice number, or the same lines and
 * total sent again under a new number, paid in two runs), and an invoice paid more than the amount approved now (a
 * credit settled after its run was drafted). Only approved runs whose pay date has passed count as paid. And an invoice
 * approved for more than its lines come to, paid or not: the approval stands, and a person decides what to ask back.
 */
export function overpayments(inp: { invoices: InvoiceState[]; runs: PayRunState[]; now: number; sandbox: boolean }): Finding[] {
  const paid = new Map<string, { run: PayRunState; amountInr: number }>();
  for (const r of inp.runs) if (r.status === 'approved' && r.payOn <= inp.now) for (const it of r.items) if (!paid.has(it.invoiceId)) paid.set(it.invoiceId, { run: r, amountInr: it.amountInr });
  const inv = new Map(inp.invoices.map((i) => [i.id, i]));
  const out: Finding[] = [];
  const twice = new Set<string>();
  const groups = new Map<string, InvoiceState[]>();
  for (const id of paid.keys()) {
    const i = inv.get(id);
    if (!i) continue;
    for (const k of [`no|${i.partyId}|${normNo(i.number)}`, `sig|${lineSig(i)}`]) groups.set(k, [...(groups.get(k) ?? []), i]);
  }
  for (const [k, list] of groups) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => paid.get(a.id)!.run.payOn - paid.get(b.id)!.run.payOn || a.date - b.date || a.id.localeCompare(b.id));
    const first = sorted[0];
    for (const i of sorted.slice(1)) {
      if (twice.has(i.id)) continue;
      twice.add(i.id);
      const p = paid.get(i.id)!;
      const p0 = paid.get(first.id)!;
      out.push({
        id: fid(`pt:${i.id}`),
        type: 'overpayment',
        rule: 'paid-twice',
        title: `Paid twice: invoice ${i.number} from ${pname(i.partyId)} repeats ${first.number}`,
        partyId: i.partyId,
        ccy: 'INR',
        amount: r2(p.amountInr),
        amountInr: r2(p.amountInr),
        evidence: [
          k.startsWith('no|') ? `The same invoice number ${i.number} was received twice` : `Invoice ${i.number} has the same lines and total (${exactMoney(i.total, i.ccy)}) as ${first.number}`,
          `${first.number} dated ${iso(first.date)} paid in run ${p0.run.number} on ${iso(p0.run.payOn)}: ${exactMoney(p0.amountInr, 'INR')}`,
          `${i.number} dated ${iso(i.date)} paid in run ${p.run.number} on ${iso(p.run.payOn)}: ${exactMoney(p.amountInr, 'INR')}`,
        ],
        at: p.run.payOn,
        lines: i.lines.map((l) => ({
          invoiceId: i.id,
          invoiceNumber: i.number,
          n: l.n,
        })),
        alsoAudit: i.matches.some((m) => AUDIT_FLAGS.has(m.status)),
        simulated: inp.sandbox,
      });
    }
  }
  for (const [id, p] of paid) {
    const i = inv.get(id);
    if (!i || twice.has(id) || i.approvedAmount == null) continue;
    const approvedInr = conv(i.approvedAmount, i.ccy, 'INR');
    const over = p.amountInr - approvedInr;
    if (!(over > 1)) continue;
    out.push({
      id: fid(`po:${id}`),
      type: 'overpayment',
      rule: 'paid-over',
      title: `Paid more than approved: invoice ${i.number} from ${pname(i.partyId)}`,
      partyId: i.partyId,
      ccy: 'INR',
      amount: r2(over),
      amountInr: r2(over),
      evidence: [
        `Paid ${exactMoney(p.amountInr, 'INR')} in run ${p.run.number} on ${iso(p.run.payOn)}`,
        `Approved now at ${exactMoney(i.approvedAmount, i.ccy)} (${exactMoney(approvedInr, 'INR')})${i.credit ? `, after a credit of ${exactMoney(i.credit, i.ccy)} settled` : ''}${i.approvedAt ? ` on ${iso(i.approvedAt)}` : ''}`,
      ],
      at: p.run.payOn,
      lines: [],
      alsoAudit: false,
      simulated: inp.sandbox,
    });
  }
  for (const i of inp.invoices) {
    if ((i.status !== 'Approved' && i.status !== 'Exported') || twice.has(i.id) || i.approvedAmount == null || !(i.total > 0) || !((i.totalOff ?? 0) > 0)) continue;
    const over = totalGap(i.approvedAmount, i.lines, i.ccy); // a credit settled since has already taken its part off
    if (over == null || over <= 0) continue;
    const p = paid.get(i.id);
    out.push({
      id: fid(`ol:${i.id}`),
      type: 'overpayment',
      rule: 'over-lines',
      title: `Approved above its lines: invoice ${i.number} from ${pname(i.partyId)}`,
      partyId: i.partyId,
      ccy: i.ccy,
      amount: over,
      amountInr: r2(conv(over, i.ccy, 'INR')),
      evidence: [
        `The lines of ${i.number} come to ${exactMoney(i.approvedAmount - over, i.ccy)}; its total says ${exactMoney(i.total, i.ccy)}`,
        `Approved for ${exactMoney(i.approvedAmount, i.ccy)}${i.approvedAt ? ` on ${iso(i.approvedAt)}` : ''}${p ? `, paid in run ${p.run.number} on ${iso(p.run.payOn)}` : ', not paid yet'}`,
      ],
      at: i.approvedAt ?? i.date,
      lines: [],
      alsoAudit: false,
      simulated: inp.sandbox,
    });
  }
  return out;
}

// ---------- 7. GST input credit matching (India) ----------
export interface GstStatementRow {
  gstin?: string;
  supplier?: string;
  invoiceNo: string;
  date?: number;
  taxableInr?: number;
  taxInr: number;
}
export interface GstStatement {
  /** the tax period, YYYY-MM */
  period: string;
  rows: GstStatementRow[];
  via: string;
  at: number;
  by: string;
  sample: boolean;
}
export const GST_ROWS_MAX = 600;
export function gstStatementErrors(period: string, rows: GstStatementRow[]): string[] {
  const e: string[] = [];
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) e.push('Choose the tax period, a month.');
  if (!rows.length) e.push('The statement has no rows.');
  if (rows.length > GST_ROWS_MAX) e.push(`Import at most ${GST_ROWS_MAX} rows at a time.`);
  if (rows.some((r) => !r.invoiceNo?.trim() || !(r.taxInr >= 0) || !isFinite(r.taxInr))) e.push('Every row needs an invoice number and the tax amount.');
  return e;
}
/** Statements imported (GST_STATEMENT_IMPORTED), the latest per period. */
export function projectGstStatements(events: readonly { type: string; [k: string]: unknown }[]): Map<string, GstStatement> {
  const m = new Map<string, GstStatement>();
  for (const e of events) {
    if (e.type !== 'GST_STATEMENT_IMPORTED') continue;
    const period = e.period as string;
    const rows = e.rows as GstStatementRow[];
    if (!Array.isArray(rows) || gstStatementErrors(period, rows).length) continue;
    m.set(period, {
      period,
      rows,
      via: String(e.via ?? ''),
      at: e.recordedAt as number,
      by: e.actor as string,
      sample: !!e.sample || e.source === 'sim',
    });
  }
  return m;
}
/** The statement's columns, matched by name as the spreadsheet importer does. */
export const GST_FIELDS = [
  {
    key: 'gstin',
    label: 'Supplier GSTIN',
    aliases: ['gstin of supplier', 'supplier gstin', 'gstin', 'gstin/uin of supplier', 'ctin'],
  },
  {
    key: 'supplier',
    label: 'Supplier name',
    aliases: ['trade/legal name', 'trade name', 'legal name', 'supplier name', 'supplier', 'party name'],
  },
  {
    key: 'invoiceNo',
    label: 'Invoice number',
    required: true,
    aliases: ['invoice number', 'invoice no', 'invoice no.', 'document number', 'inum', 'bill no'],
  },
  {
    key: 'date',
    label: 'Invoice date',
    aliases: ['invoice date', 'document date', 'date', 'idt'],
  },
  {
    key: 'taxable',
    label: 'Taxable value',
    aliases: ['taxable value', 'taxable value (₹)', 'taxable amount', 'txval'],
  },
  {
    key: 'igst',
    label: 'Integrated tax',
    aliases: ['integrated tax', 'integrated tax (₹)', 'igst', 'iamt'],
  },
  {
    key: 'cgst',
    label: 'Central tax',
    aliases: ['central tax', 'central tax (₹)', 'cgst', 'camt'],
  },
  {
    key: 'sgst',
    label: 'State/UT tax',
    aliases: ['state/ut tax', 'state/ut tax (₹)', 'state tax', 'sgst', 'utgst', 'samt'],
  },
  {
    key: 'tax',
    label: 'Total tax',
    aliases: ['total tax', 'tax amount', 'total tax amount'],
    hint: 'used when the three tax columns are not given',
  },
];
export type GstMatch = 'matched' | 'tax differs' | 'missing';
export interface GstReportRow {
  invoiceId: string;
  number: string;
  partyId: string;
  gstin?: string;
  date: number;
  taxInr: number;
  status: GstMatch;
  statementTaxInr?: number;
}
export interface GstReport {
  period: string;
  statement: GstStatement;
  rows: GstReportRow[];
  /** on the statement with no carrier invoice on record */
  extra: GstStatementRow[];
  taxAtRiskInr: number;
}
export const GST_NOTE = 'A matching report, not tax advice: whether and when input credit can be claimed is for the team’s tax adviser.';
const taxOf = (i: InvoiceState) => r2(i.lines.filter((l) => l.code === 'TAX').reduce((a, l) => a + l.amount, 0));
/**
 * Carrier invoices dated in a statement's period against the statement: matched (by invoice number, and GSTIN where
 * both give one), tax differs (by more than ₹1), or missing. Only rupee invoices with GST billed by a carrier that is
 * not on reverse charge are matched; on reverse charge the team pays the tax itself.
 */
export function gstMatching(invoices: InvoiceState[], st: GstStatement): GstReport {
  const used = new Set<number>();
  const rows: GstReportRow[] = [];
  for (const i of invoices) {
    if (i.ccy !== 'INR' || monthOf(i.date) !== st.period || PARTY[i.partyId]?.reverseCharge || i.duplicateOf) continue;
    const tax = taxOf(i);
    if (!(tax > 0)) continue;
    const g = PARTY[i.partyId]?.gstin?.toUpperCase();
    const idx = st.rows.findIndex((r, k) => !used.has(k) && normNo(r.invoiceNo) === normNo(i.number) && (!g || !r.gstin || r.gstin.toUpperCase().replace(/\s/g, '') === g));
    if (idx >= 0) used.add(idx);
    const r = idx >= 0 ? st.rows[idx] : undefined;
    rows.push({
      invoiceId: i.id,
      number: i.number,
      partyId: i.partyId,
      ...(g ? { gstin: g } : {}),
      date: i.date,
      taxInr: tax,
      status: !r ? 'missing' : Math.abs(r.taxInr - tax) > 1 ? 'tax differs' : 'matched',
      ...(r ? { statementTaxInr: r.taxInr } : {}),
    });
  }
  const extra = st.rows.filter((_, k) => !used.has(k));
  return {
    period: st.period,
    statement: st,
    rows: rows.sort((a, b) => a.date - b.date),
    extra,
    taxAtRiskInr: r2(rows.reduce((a, r) => a + (r.status === 'missing' ? r.taxInr : r.status === 'tax differs' ? Math.max(0, r.taxInr - (r.statementTaxInr ?? 0)) : 0), 0)),
  };
}
export function gstFindings(invoices: InvoiceState[], statements: Map<string, GstStatement>, sandbox: boolean): Finding[] {
  const out: Finding[] = [];
  const byId = new Map(invoices.map((i) => [i.id, i]));
  for (const st of statements.values())
    for (const r of gstMatching(invoices, st).rows) {
      if (r.status === 'matched') continue;
      const i = byId.get(r.invoiceId)!;
      const amount = r.status === 'missing' ? r.taxInr : r2(r.taxInr - (r.statementTaxInr ?? 0));
      if (!(amount > 0)) continue;
      const taxLines = i.lines.filter((l) => l.code === 'TAX');
      out.push({
        id: fid(`gst:${st.period}:${r.invoiceId}`),
        type: 'gst-input',
        rule: r.status === 'missing' ? 'gst-missing' : 'gst-differs',
        title:
          r.status === 'missing'
            ? `Invoice ${r.number} from ${pname(r.partyId)} is not on the GST supplier statement for ${st.period}`
            : `Invoice ${r.number} from ${pname(r.partyId)} shows less tax on the GST supplier statement for ${st.period}`,
        partyId: r.partyId,
        ccy: 'INR',
        amount,
        amountInr: amount,
        evidence: [
          `Invoice ${r.number} dated ${iso(r.date)}: GST billed ${exactMoney(r.taxInr, 'INR')}${r.gstin ? `, carrier GSTIN ${r.gstin}` : ', no carrier GSTIN on record (matched by invoice number only)'}`,
          r.status === 'missing'
            ? `Not found among the ${st.rows.length} rows of the supplier statement imported from “${st.via}”`
            : `The supplier statement imported from “${st.via}” shows ${exactMoney(r.statementTaxInr ?? 0, 'INR')}`,
          'Ask the carrier to file or correct its return; the credit can be taken once it shows',
        ],
        at: r.date,
        lines: taxLines.map((l) => ({
          invoiceId: i.id,
          invoiceNumber: i.number,
          n: l.n,
        })),
        alsoAudit: false,
        note: GST_NOTE,
        simulated: sandbox || st.sample,
      });
    }
  return out;
}

// ---------- 8. recurring post-payment audit for clients ----------
const PER: Record<RateCard['basis'], string> = {
  container: 'container',
  kg: 'kg',
  trip: 'trip',
  'pallet-day': 'pallet-day',
};
/** Invoices paid in full: approved or exported at what they billed (nothing stopped before payment). */
const paidInFull = (i: InvoiceState) => (i.status === 'Approved' || i.status === 'Exported') && i.approvedAmount != null && i.approvedAmount >= i.total - 0.005;
/**
 * The prospect audit's input (#486) built from a client's invoices paid in full in a month, the rate cards in force
 * and the shipments' dates: the same audit a prospect gets, run on our own record. `rows` maps each line back.
 */
export function postPaymentPack(
  clientId: string,
  month: string,
  inp: {
    ships: Map<string, ShipmentState>;
    invoices: InvoiceState[];
    cards: Map<string, CardState>;
    taken: Set<string>;
  },
) {
  const lines: ProspectLine[] = [];
  const rows: FindingLine[] = [];
  const legs = new Map<string, ProspectLeg>();
  const rates: ProspectRate[] = [];
  const seenCard = new Set<string>();
  for (const i of inp.invoices) {
    if (monthOf(i.date) !== month || !paidInFull(i)) continue;
    const carrier = pname(i.partyId);
    for (const m of i.matches) {
      if (!m.shipmentId || inp.taken.has(`${i.id}:${m.n}`)) continue;
      const s = inp.ships.get(m.shipmentId);
      const l = s?.legs.find((x) => x.seq === m.legSeq) ?? s?.legs.find((x) => x.partyId === i.partyId);
      if (!s || !l || s.plan.clientId !== clientId) continue;
      const start = legStart(l)?.act ?? legStart(l)?.plannedAt;
      const eq = String(l.details.equipment ?? '');
      rows.push({ invoiceId: i.id, invoiceNumber: i.number, n: m.n });
      lines.push({
        row: rows.length,
        invoice: i.number,
        carrier,
        date: i.date,
        ref: m.ref,
        origin: lname(l.from),
        destination: lname(l.to),
        charge: m.description || CHARGE_LABEL[m.code],
        code: m.code,
        amount: m.amount,
        ccy: i.ccy,
        mode: l.mode,
        ...(eq ? { equipment: eq } : {}),
        weightKg: s.plan.weightKg,
        ...(start != null ? { serviceDate: start } : {}),
      });
      if (!legs.has(`${m.ref}|${i.partyId}`)) {
        const disc = act(l, 'DISCHARGED')?.act;
        const go = l.mode === 'ocean' ? gateOut(s, l.seq) : undefined;
        legs.set(`${m.ref}|${i.partyId}`, {
          row: legs.size + 1,
          ref: m.ref,
          carrier,
          origin: lname(l.from),
          destination: lname(l.to),
          mode: l.mode,
          ...(eq ? { equipment: eq } : {}),
          weightKg: s.plan.weightKg,
          ...(legStart(l)?.act != null ? { pickup: legStart(l).act } : {}),
          ...(disc != null ? { discharged: disc } : {}),
          ...(go != null ? { gateOut: go } : {}),
          ...(legEnd(l)?.act != null ? { delivered: legEnd(l).act } : {}),
          pod: s.podUploaded,
        });
      }
      const card = inp.cards.get(`rc:${l.partyId}:${l.from}:${l.to}`);
      if (card && !seenCard.has(card.id)) {
        seenCard.add(card.id);
        for (const v of card.versions?.length ? card.versions : [card]) {
          const common = {
            carrier,
            origin: lname(v.from),
            destination: lname(v.to),
            ccy: v.ccy,
            mode: v.mode,
            validFrom: v.validFrom,
            validTo: v.validTo,
            ...(PARTY[v.partyId]?.reverseCharge ? { reverseCharge: true } : {}),
          };
          for (const [e, rate] of Object.entries(v.base))
            rates.push({
              row: rates.length + 1,
              ...common,
              code: 'BASE',
              per: PER[v.basis],
              rate,
              equipment: e === '*' ? '' : e,
            });
          for (const c of v.charges)
            rates.push({
              row: rates.length + 1,
              ...common,
              code: c.code,
              per: c.per,
              rate: c.amount,
              ccy: c.ccy,
              equipment: '',
            });
          if (v.demurrage)
            rates.push({
              row: rates.length + 1,
              ...common,
              code: 'DEMURRAGE',
              per: 'day',
              rate: v.demurrage.perDay,
              ccy: v.demurrage.ccy,
              free: v.demurrage.freeDays,
              equipment: '',
            });
        }
      }
    }
  }
  return {
    pack: {
      lines,
      rates,
      legs: [...legs.values()],
      simulated: false,
      files: [`Paid invoices, ${month}`],
    },
    rows,
  };
}
/** The monthly post-payment audit for a client: the prospect audit's findings on what was paid in full, as findings. */
export function postPaymentAudit(
  clientId: string,
  month: string,
  inp: {
    ships: Map<string, ShipmentState>;
    invoices: InvoiceState[];
    cards: Map<string, CardState>;
    taken: Set<string>;
    now: number;
    sandbox: boolean;
  },
): Finding[] {
  const { pack, rows } = postPaymentPack(clientId, month, inp);
  if (!pack.lines.length) return [];
  const rep = auditProspect({ ...pack, simulated: inp.sandbox }, inp.now);
  const byInvoice = new Map<string, { f: typeof rep.findings; lines: FindingLine[] }>();
  for (const f of rep.findings) {
    if (!(f.recoverable > 0)) continue;
    const ln = rows[f.row - 1];
    if (!ln) continue;
    const g = byInvoice.get(ln.invoiceId) ?? { f: [], lines: [] };
    g.f.push(f);
    if (!g.lines.some((x) => x.n === ln.n)) g.lines.push(ln);
    byInvoice.set(ln.invoiceId, g);
  }
  const invs = new Map(inp.invoices.map((i) => [i.id, i]));
  const out: Finding[] = [];
  for (const [iid, g] of byInvoice) {
    const i = invs.get(iid)!;
    const amount = r2(g.f.reduce((a, f) => a + f.recoverable, 0));
    if (!(amount > 0)) continue;
    const shipIds = new Set(i.matches.filter((m) => g.lines.some((l) => l.n === m.n)).map((m) => m.shipmentId));
    const one = shipIds.size === 1 ? inp.ships.get([...shipIds][0]!) : undefined;
    out.push({
      id: fid(`pp:${clientId}:${month}:${iid}`),
      type: 'post-payment',
      rule: 'post-payment',
      title: `Post-payment audit ${month} for ${CLIENT[clientId]?.short ?? clientId}: invoice ${i.number} from ${pname(i.partyId)}, paid in full`,
      partyId: i.partyId,
      clientId,
      ...(one ? { shipmentId: one.id, ref: one.plan.ref } : {}),
      ccy: i.ccy,
      amount,
      amountInr: r2(conv(amount, i.ccy, 'INR')),
      evidence: [
        `Approved at ${exactMoney(i.approvedAmount!, i.ccy)}, all it billed${i.approvedAt ? `, on ${iso(i.approvedAt)}` : ''}`,
        ...g.f.slice(0, 18).map((f) => `${f.charge} (${f.ref}): ${f.evidence}`),
      ].slice(0, 20),
      at: i.date,
      lines: g.lines,
      alsoAudit: i.matches.some((m) => g.lines.some((l) => l.n === m.n) && AUDIT_FLAGS.has(m.status)),
      simulated: inp.sandbox,
    });
  }
  return out;
}
/** The last `n` full months before `now`, newest first. */
export function fullMonths(now: number, n: number): string[] {
  const d = new Date(now);
  const out: string[] = [];
  for (let k = 1; k <= n; k++) out.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - k, 1)).toISOString().slice(0, 7));
  return out;
}

// ---------- all of them ----------
export interface FindingInput {
  now: number;
  ships: Map<string, ShipmentState>;
  invoices: InvoiceState[];
  cards: Map<string, CardState>;
  contractFor: (sid: string, seq: number) => LegContract;
  contracts?: Map<string, ContractState>;
  releases: Map<string, Release>;
  unitsOf?: (s: ShipmentState) => number;
  docs?: Map<string, Doc[]>;
  master?: ProductMaster;
  fx: FxEntry[];
  runs: PayRunState[];
  gst: Map<string, GstStatement>;
  clients: string[];
  /** months the post-payment audit covers; the last three full months when absent */
  months?: string[];
  ledger: Pick<RecoveryLedger, 'cases'>;
  /** findings worked out elsewhere and listed here: the parcel invoice audit (#698, parcel.ts `parcelFindings`) */
  extra?: Finding[];
  /** the sandbox: every finding is simulated */
  sandbox: boolean;
}
export const DETECTORS: { type: string; label: string; rules: string[] }[] = [
  {
    type: 'service-failure',
    label: 'Service failure credits',
    rules: ['late-guarantee'],
  },
  { type: 'demurrage', label: 'Demurrage disputes', rules: ['late-release'] },
  { type: 'reweigh', label: 'Weight and size corrections', rules: ['reweigh', 'parcel-weight'] },
  { type: 'rebate', label: 'Volume rebates and tiers', rules: ['tier-missed'] },
  {
    type: 'index',
    label: 'Currency and fuel index',
    rules: ['fuel-index', 'fx-index'],
  },
  {
    type: 'overpayment',
    label: 'Overpayments',
    rules: ['paid-twice', 'paid-over', 'over-lines'],
  },
  {
    type: 'gst-input',
    label: 'GST input credit matching',
    rules: ['gst-missing', 'gst-differs'],
  },
  {
    type: 'post-payment',
    label: 'Monthly post-payment audit',
    rules: ['post-payment'],
  },
  // EU ETS and FuelEU lines outside the contract (#1034, eucarbon.ts `carbonFindings`, passed in as `extra`)
  { type: 'eu-carbon', label: 'EU carbon surcharges', rules: ['carbon-contract'] },
  // the parcel invoice audit (#698): a weight above ours goes under weight and size corrections
  { type: 'parcel-zone', label: 'Parcel zone errors', rules: ['parcel-zone'] },
  { type: 'overcharge', label: 'Parcel price above the slab', rules: ['parcel-slab'] },
];
/**
 * Every detector's findings not yet in a case: a finding whose case exists (unless rejected) or any of whose invoice
 * lines are already in a case is left out. Largest first.
 */
export function findAll(inp: FindingInput): Finding[] {
  const taken = takenLines(inp.ledger);
  const cases = new Map(inp.ledger.cases.map((c) => [c.id, c]));
  const sb = inp.sandbox;
  const all = [
    ...serviceFailures({
      ships: inp.ships.values(),
      cards: inp.cards,
      contractFor: inp.contractFor,
      contracts: inp.contracts,
      sandbox: sb,
    }),
    ...demurrageDisputes({
      ships: inp.ships,
      invoices: inp.invoices,
      cards: inp.cards,
      releases: inp.releases,
      unitsOf: inp.unitsOf,
      sandbox: sb,
    }),
    ...reweighs({
      ships: inp.ships,
      invoices: inp.invoices,
      docs: inp.docs,
      master: inp.master,
      sandbox: sb,
    }),
    ...volumeRebates({
      ships: inp.ships,
      invoices: inp.invoices,
      cards: inp.cards,
      contractFor: inp.contractFor,
      sandbox: sb,
    }),
    ...indexErrors({
      ships: inp.ships,
      invoices: inp.invoices,
      cards: inp.cards,
      contractFor: inp.contractFor,
      fx: inp.fx,
      sandbox: sb,
    }),
    ...overpayments({
      invoices: inp.invoices,
      runs: inp.runs,
      now: inp.now,
      sandbox: sb,
    }),
    ...gstFindings(inp.invoices, inp.gst, sb),
    ...inp.clients.flatMap((c) =>
      (inp.months ?? fullMonths(inp.now, 3)).flatMap((mo) =>
        postPaymentAudit(c, mo, {
          ships: inp.ships,
          invoices: inp.invoices,
          cards: inp.cards,
          taken,
          now: inp.now,
          sandbox: sb,
        }),
      ),
    ),
    ...(inp.extra ?? []),
  ];
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const f of all) {
    if (seen.has(f.id) || !(f.amount > 0)) continue;
    seen.add(f.id);
    const c = cases.get(caseIdOf(f));
    if (c && c.status !== 'rejected') continue;
    if (f.lines.some((l) => taken.has(`${l.invoiceId}:${l.n}`))) continue;
    out.push(f);
  }
  return out.sort((a, b) => b.amountInr - a.amountInr || a.id.localeCompare(b.id));
}

// ---------- practice data for the sandbox ----------
const PRACTICE_ACTOR = 'practice:findings';
const legRef = (s: ShipmentState, l: LegState) => String(l.details.container ?? s.plan.refs.MAWB ?? l.details.lr ?? s.plan.ref);
const plainCard = (c: CardState): RateCard => {
  const { publishedBy: _a, publishedAt: _b, history: _c, versions: _d, ...card } = c;
  return card;
};
export interface PracticeResult {
  events: import('./types').KernelEvent[];
  /** the types it could make practice data for, and the ones it could not, with why */
  made: string[];
  skipped: { type: string; why: string }[];
}
/**
 * Practice data that gives each detector something to find, built on the sandbox's own shipments, rate cards and
 * invoices: sample guarantee and volume terms on a card, a recorded late release, practice invoices with a weight above
 * ours and fuel a little above the clause, a re-sent invoice paid twice, a flagged invoice paid in full, and a GST
 * supplier statement with one invoice left off and one taxed short. Every event is written as simulated and marked a
 * sample where it can carry the mark. Deterministic for the same state. Refuses outside the sandbox.
 */
export function practiceFindings(opts: {
  canSimulate: boolean;
  now: number;
  ships: Map<string, ShipmentState>;
  invoices: InvoiceState[];
  cards: Map<string, CardState>;
  contractFor: (sid: string, seq: number) => LegContract;
  runs: PayRunState[];
}): PracticeResult {
  if (!opts.canSimulate) throw new Error('Practice findings are written only in the sandbox.');
  const { now, ships, invoices, cards, contractFor } = opts;
  const events: import('./types').KernelEvent[] = [];
  const made: string[] = [];
  const skipped: { type: string; why: string }[] = [];
  let tick = 0;
  const ev = (agg: string, sid: string, key: string, at: number, body: Record<string, unknown>) =>
    events.push({
      id: evtId('sim', 'findings', key, body.type as string),
      aggregateId: agg,
      shipmentId: sid,
      occurredAt: at,
      recordedAt: now - 60_000 + tick++,
      source: 'sim',
      actor: PRACTICE_ACTOR,
      ...body,
    } as unknown as import('./types').KernelEvent);
  const invoiced = new Set(invoices.flatMap((i) => i.matches.map((m) => `${m.shipmentId}|${i.partyId}`)));
  const delivered = [...ships.values()].filter((s) => s.actualDelivery != null).sort((a, b) => a.id.localeCompare(b.id));
  const patches = new Map<string, Partial<RateCard>>();

  // service failure: a guarantee on the card with the most legs late by more than a day of the carrier's own delay
  {
    const late = new Map<string, number>();
    for (const s of delivered)
      for (const l of s.legs) {
        const card = cardOf(cards, l);
        const e = legEnd(l),
          st = legStart(l);
        if (!card || card.serviceCredit || e?.act == null) continue;
        const own = (e.act - e.plannedAt) / H - Math.max(0, st?.act != null ? (st.act - st.plannedAt) / H : 0);
        if (own > 24 && contractFor(s.id, l.seq).expected.some((x) => x.code === 'BASE' && x.amount > 0)) late.set(card.id, (late.get(card.id) ?? 0) + 1);
      }
    const best = [...late].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (best) {
      patches.set(best[0], { serviceCredit: { lateH: 24, creditPct: 10 } });
      made.push('service-failure');
    } else
      skipped.push({
        type: 'service-failure',
        why: 'No delivered leg with a rate card ran more than a day late.',
      });
  }
  // volume tier: on the card and month with the most billed base freight lines, a tier the month reached
  {
    const vols = laneVolumes(ships.values());
    const cand = new Map<string, number>();
    for (const i of invoices)
      for (const m of i.matches) {
        if (m.code !== 'BASE' || !m.shipmentId || m.legSeq == null || !(m.expected! > 0) || m.status !== 'ok') continue;
        const s = ships.get(m.shipmentId);
        const l = s?.legs.find((x) => x.seq === m.legSeq);
        const t = l && legStart(l)?.act;
        const card = l && cardOf(cards, l);
        if (!s || !l || t == null || !card || card.volumeTiers || contractFor(s.id, l.seq).source !== 'ratecard') continue;
        const k = `${card.id}|${monthOf(t)}`;
        cand.set(k, (cand.get(k) ?? 0) + 1);
      }
    const best = [...cand].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (best) {
      const [cid] = best[0].split('|');
      const n = vols.get(best[0]) ?? 1;
      patches.set(cid, {
        ...patches.get(cid),
        volumeTiers: {
          unit: 'shipments',
          period: 'month',
          tiers: [{ from: Math.max(1, n), discountPct: 3 }],
        },
      });
      made.push('rebate');
    } else
      skipped.push({
        type: 'rebate',
        why: 'No invoice line for base freight on a rate card passed the audit.',
      });
  }
  for (const [cid, p] of patches) {
    const c = cards.get(cid)!;
    const card: RateCard = {
      ...plainCard(c),
      ...p,
      version: c.version + 1,
      source: `${SAMPLE_CARD_SOURCE}; practice guarantee and volume terms`,
    };
    ev(cid, cid, `card:${cid}:${card.version}`, now, {
      type: 'RATECARD_PUBLISHED',
      card,
    });
  }
  // practice invoices on legs not yet invoiced: an air leg billed above our weight, a road leg with fuel a little above the clause
  const newInv: { inv: import('./audit').Invoice; kind: string }[] = [];
  const pickLeg = (want: (s: ShipmentState, l: LegState, c: LegContract) => boolean) => {
    for (const s of delivered)
      for (const l of s.legs) {
        if (invoiced.has(`${s.id}|${l.partyId}`) || legEnd(l)?.act == null) continue;
        const c = contractFor(s.id, l.seq);
        if (c.source === 'ratecard' && want(s, l, c)) {
          invoiced.add(`${s.id}|${l.partyId}`);
          return { s, l, c };
        }
      }
    return null;
  };
  const invoiceFor = (s: ShipmentState, l: LegState, c: LegContract, kind: string, edit: (lines: import('./audit').InvoiceLine[]) => void) => {
    const ccy = c.expected[0]?.ccy ?? 'INR';
    const ref = legRef(s, l);
    const lines: import('./audit').InvoiceLine[] = c.expected
      .filter((e) => e.amount > 0)
      .map((e, k) => ({
        n: k + 1,
        code: e.code,
        description: CHARGE_LABEL[e.code],
        ref,
        amount: r2(conv(e.amount, e.ccy, ccy)),
      }));
    edit(lines);
    if (ccy === 'INR' && l.mode === 'road' && !PARTY[l.partyId]?.reverseCharge)
      lines.push({
        n: lines.length + 1,
        code: 'TAX',
        description: 'GST 18% (GTA)',
        ref,
        amount: r2(lines.reduce((a, x) => a + x.amount, 0) * 0.18),
      });
    const inv = {
      id: `IP${hash(`practice:${kind}:${s.id}:${l.seq}`).slice(0, 8).toUpperCase()}`,
      partyId: l.partyId,
      number: `PRC-${hash(`${kind}${s.id}${l.seq}`).slice(0, 6).toUpperCase()}`,
      date: Math.min(now - D, legEnd(l).act! + 2 * D),
      ccy,
      lines,
      total: r2(lines.reduce((a, x) => a + x.amount, 0)),
    };
    newInv.push({ inv, kind });
    return inv;
  };
  // demurrage: a late release recorded for a box that sat in the terminal past free time, on its billed demurrage line
  // (a practice invoice for the leg when none has been billed yet)
  {
    const release = (s: ShipmentState, l: LegState): boolean => {
      const disc = act(l, 'DISCHARGED'),
        cus = act(l, 'CUSTOMS_CLEARED'),
        avail = act(l, 'AVAILABLE');
      const ready = cus?.act ?? disc?.act;
      const out_ = gateOut(s, l.seq);
      if (disc?.act == null || ready == null || out_ == null || !avail) return false;
      const dm = cardOf(cards, l)?.demurrage ?? DEFAULT_DEMURRAGE;
      const chargeable = Math.ceil((out_ - disc.act) / D) - dm.freeDays;
      const gap = Math.max(0, avail.plannedAt - (cus ?? disc).plannedAt);
      const d = Math.min(2, chargeable);
      const at = ready + gap + d * D + 2 * H;
      if (d < 1 || at >= out_) return false;
      ev(s.id, s.id, `rel:${s.id}:${l.seq}`, at, {
        type: 'CONTAINER_RELEASED',
        legSeq: l.seq,
        at,
        ref: `PRACTICE-REL-${hash(s.id).slice(0, 5).toUpperCase()}`,
        sample: true,
      });
      return true;
    };
    let done = false;
    for (const inv of invoices) {
      for (const m of inv.matches) {
        if (m.code !== 'DEMURRAGE' || !m.shipmentId || m.legSeq == null || !(m.amount > 0)) continue;
        const s = ships.get(m.shipmentId);
        const l = s?.legs.find((x) => x.seq === m.legSeq);
        if (s && l && l.mode === 'ocean' && release(s, l)) {
          done = true;
          break;
        }
      }
      if (done) break;
    }
    if (!done) {
      const p = pickLeg((s, l, c) => l.mode === 'ocean' && c.expected.some((x) => x.code === 'DEMURRAGE' && x.amount > 0) && release(s, l));
      if (p) {
        invoiceFor(p.s, p.l, p.c, 'demurrage', () => {});
        done = true;
      }
    }
    if (done) made.push('demurrage');
    else
      skipped.push({
        type: 'demurrage',
        why: 'No delivered box sat in the terminal past its free time.',
      });
  }
  {
    const p = pickLeg((s, l, c) => l.mode === 'air' && cardOf(cards, l)?.basis === 'kg' && s.plan.weightKg > 50 && c.expected.some((x) => x.code === 'BASE' && x.amount > 0));
    if (p) {
      const billed = Math.round(p.s.plan.weightKg * 1.15);
      invoiceFor(p.s, p.l, p.c, 'reweigh', (lines) => {
        const b = lines.find((x) => x.code === 'BASE')!;
        b.amount = r2((b.amount / p.s.plan.weightKg) * billed);
        b.description = `Air freight, chargeable weight ${billed.toLocaleString('en-IN')} kg`;
      });
      made.push('reweigh');
    } else
      skipped.push({
        type: 'reweigh',
        why: 'No delivered air leg on a rate card by the kg without an invoice.',
      });
  }
  {
    const p = pickLeg((_s, l, c) => !!cardOf(cards, l)?.fuel && c.expected.some((x) => x.code === 'FUEL'));
    if (p) {
      invoiceFor(p.s, p.l, p.c, 'fuel', (lines) => {
        const ccy = p.c.expected[0]?.ccy ?? 'INR';
        let f = lines.find((x) => x.code === 'FUEL');
        if (!f)
          lines.push(
            (f = {
              n: lines.length + 1,
              code: 'FUEL',
              description: CHARGE_LABEL.FUEL,
              ref: lines[0]?.ref ?? legRef(p.s, p.l),
              amount: 0,
            }),
          );
        f.amount = r2(f.amount + Math.max(conv(80, 'INR', ccy), f.amount * 0.02));
      });
      made.push('index');
    } else
      skipped.push({
        type: 'index',
        why: 'No delivered leg on a card with a fuel clause and a diesel price for its week, without an invoice.',
      });
  }
  for (const { inv } of newInv)
    ev(inv.id, inv.id, `inv:${inv.id}`, inv.date, {
      type: 'INVOICE_RECEIVED',
      invoice: inv,
    });
  // overpayment: a clean invoice re-sent under a new number, both approved and paid in one past run
  const inRun = new Set(opts.runs.filter((r) => r.status !== 'void').flatMap((r) => r.items.map((x) => x.invoiceId)));
  const free = (i: InvoiceState) => !inRun.has(i.id) && i.status !== 'Approved' && i.status !== 'Exported' && i.status !== 'Disputed' && !i.duplicateOf;
  const runItems: { invoiceId: string; amountInr: number }[] = [];
  const approve = (id: string, amount: number, at: number) =>
    ev(id, id, `appr:${id}`, at, {
      type: 'INVOICE_APPROVED',
      invoiceId: id,
      amount,
      note: 'Practice: approved for the sandbox',
    });
  {
    const x = invoices.find((i) => free(i) && i.status === 'Clean' && i.ccy === 'INR');
    if (x) {
      const copy = {
        id: `IP${hash(`practice:resent:${x.id}`).slice(0, 8).toUpperCase()}`,
        partyId: x.partyId,
        number: `${x.number}-R`,
        date: Math.min(now - 3 * D, x.date + 9 * D),
        ccy: x.ccy,
        lines: x.lines.map((l) => ({ ...l })),
        total: x.total,
      };
      ev(copy.id, copy.id, `inv:${copy.id}`, copy.date, {
        type: 'INVOICE_RECEIVED',
        invoice: copy,
      });
      approve(x.id, x.total, now - 5 * D);
      approve(copy.id, copy.total, now - 5 * D);
      runItems.push(
        { invoiceId: x.id, amountInr: r2(conv(x.total, x.ccy, 'INR')) },
        {
          invoiceId: copy.id,
          amountInr: r2(conv(copy.total, copy.ccy, 'INR')),
        },
      );
      made.push('overpayment');
    } else
      skipped.push({
        type: 'overpayment',
        why: 'No clean rupee invoice that is not yet approved or in a run.',
      });
  }
  // post-payment: an invoice with a line above the contract, dated in the last three months, approved in full and paid
  {
    const months = new Set(fullMonths(now, 3));
    const y = invoices.find(
      (i) => free(i) && months.has(monthOf(i.date)) && i.matches.some((m) => m.status === 'over' && m.code === 'BASE' && m.shipmentId) && !runItems.some((r) => r.invoiceId === i.id),
    );
    if (y) {
      approve(y.id, y.total, now - 5 * D);
      runItems.push({
        invoiceId: y.id,
        amountInr: r2(conv(y.total, y.ccy, 'INR')),
      });
      made.push('post-payment');
    } else
      skipped.push({
        type: 'post-payment',
        why: 'No invoice from the last three months with base freight above the contract, not yet approved.',
      });
  }
  if (runItems.length) {
    const run = {
      id: `PRP${hash(runItems.map((r) => r.invoiceId).join(','))
        .slice(0, 8)
        .toUpperCase()}`,
      number: `PR-practice-${hash(runItems.map((r) => r.invoiceId).join())
        .slice(0, 4)
        .toUpperCase()}`,
      payOn: now - 2 * D,
      items: runItems,
    };
    ev(`_pay:${run.id}`, '_pay', `run:${run.id}`, now - 4 * D, {
      type: 'PAYRUN_DRAFTED',
      run,
    });
    ev(`_pay:${run.id}`, '_pay', `run:${run.id}:ok`, now - 4 * D, {
      type: 'PAYRUN_DECIDED',
      runId: run.id,
      decision: 'approved',
    });
  }
  // GST: the month with the most rupee invoices carrying GST from carriers not on reverse charge; one left off, one short
  {
    const all = [
      ...invoices.map((i) => ({
        id: i.id,
        number: i.number,
        partyId: i.partyId,
        date: i.date,
        ccy: i.ccy,
        lines: i.lines,
        dup: !!i.duplicateOf,
      })),
      ...newInv.map(({ inv }) => ({ ...inv, dup: false })),
    ].filter((i) => !i.dup && i.ccy === 'INR' && !PARTY[i.partyId]?.reverseCharge && i.lines.some((l) => l.code === 'TAX' && l.amount > 0));
    const byMonth = new Map<string, typeof all>();
    for (const i of all) byMonth.set(monthOf(i.date), [...(byMonth.get(monthOf(i.date)) ?? []), i]);
    const best = [...byMonth].filter(([, l]) => l.length >= 3).sort((a, b) => b[1].length - a[1].length || b[0].localeCompare(a[0]))[0];
    if (best) {
      const [period, list] = best;
      const sorted = [...list].sort((a, b) => a.id.localeCompare(b.id));
      const rows: GstStatementRow[] = sorted.slice(1).map((i, k) => {
        const tax = r2(i.lines.filter((l) => l.code === 'TAX').reduce((a, l) => a + l.amount, 0));
        const g = PARTY[i.partyId]?.gstin;
        return {
          ...(g ? { gstin: g } : {}),
          supplier: pname(i.partyId),
          invoiceNo: i.number,
          date: i.date,
          taxInr: k === 0 ? r2(tax * 0.9) : tax,
        };
      });
      ev(`_findings:gst:${period}`, '_findings', `gst:${period}`, now, {
        type: 'GST_STATEMENT_IMPORTED',
        period,
        rows: rows.slice(0, GST_ROWS_MAX),
        via: 'Practice supplier statement (simulated)',
        sample: true,
      });
      made.push('gst-input');
    } else
      skipped.push({
        type: 'gst-input',
        why: 'No month with three or more rupee carrier invoices carrying GST.',
      });
  }
  return { events, made, skipped };
}
