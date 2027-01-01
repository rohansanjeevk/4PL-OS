// The sell side: what each client is charged, what is left after carrier cost, and the client invoice.
//
// A 4PL usually charges in one of two ways, and a client's rates can mix them:
//   cost-plus  – the carrier cost of a leg plus a management percentage
//   fixed      – an agreed amount per kg, per TEU, per km, or per shipment
// Rates are events. Revenue is never stored: it is worked out from the rates in force when the shipment
// was delivered, and from the same contract cost freight audit uses. A client invoice is drafted from
// delivered shipments and becomes final only when a person approves it.
import type { KernelEvent, Mode, ShipmentState } from './types';
import { numberFormat } from './intl';
import type { Ccy } from './orders';
import { conv } from './audit';
import { distanceKm } from './sim';
import { CLIENT, LOC, MODE_LABEL, canonicalRef } from './ref';
import { mergedIds, type MergedIds } from './mergedids';
import { collectedTax, effectiveTaxPct, marketTax, type InvoiceTax, type MarketContext } from './taxmarkets';
import { canSplit, collected, effectivePct, splitLines, type GstContext, type InvoiceGst } from './gst';
import type { FamilyId } from './eventfamily';

export type RateBasis = 'markup' | 'perShipment' | 'perKg' | 'perTeu' | 'perKm';
export const BASIS_LABEL: Record<RateBasis, string> = {
  markup: 'Carrier cost plus %',
  perShipment: 'Fee per shipment',
  perKg: 'Per kg',
  perTeu: 'Per TEU',
  perKm: 'Per km',
};
export interface ClientRate {
  id: string;
  clientId: string;
  mode: Mode | 'any';
  /** a lane's own rate (#99): applies only to legs from → to, before the mode's rate and the general one */
  from?: string;
  to?: string;
  basis: RateBasis;
  value: number; // a percentage for markup, otherwise an amount in ccy
  ccy: Ccy;
  validFrom: number;
}
export interface InvoiceLineOut {
  shipmentId: string;
  ref: string;
  /** The client’s own PO numbers, when the shipment carries them. */
  orderRef?: string;
  deliveredAt: number;
  amountInr: number;
  how: string; // how the amount was arrived at, in words
  /** SAC code (#384): 9965 goods transport, 9967 supporting services, 996729 storage and warehousing (#516). Absent on invoices drafted before */
  sac?: string;
  /** the shipment moves only by road: reverse charge can apply (#384) */
  road?: boolean;
  /** the shipment starts and ends in different countries (#559): international transport, zero-rated under VAT. Set only on invoices billed by an entity outside India */
  intl?: boolean;
}
export interface ClientInvoice {
  id: string;
  number: string;
  clientId: string;
  from: number;
  to: number;
  lines: InvoiceLineOut[];
  subtotalInr: number;
  gstPct: number;
  /** GST collected: on a split invoice, the sum of its heads (reverse-charge lines collect none) */
  gstInr: number;
  totalInr: number;
  /** the GST split (#384), frozen when drafted; absent on invoices drafted before. Read it with gst.ts `gstSplit` */
  gst?: InvoiceGst;
  /** VAT or sales tax (#559) when an entity outside India bills the client, frozen when drafted; then `gst` is absent and `gstInr`/`gstPct` hold this tax. Read it with taxmarkets.ts */
  tax?: InvoiceTax;
}
/** A credit note against an approved client invoice (#99): an amount before GST, with a reason; final once a person approves it. */
export interface CreditNote {
  id: string;
  number: string;
  invoiceId: string;
  clientId: string;
  amountInr: number; // before GST
  gstInr: number;
  totalInr: number;
  reason: string;
  /** the original invoice's split applied to the credit (#384); absent when the invoice had none */
  gst?: InvoiceGst;
  /** the original invoice's VAT or sales tax applied to the credit (#559) */
  tax?: InvoiceTax;
}
export interface CreditNoteState extends CreditNote {
  status: 'draft' | 'approved' | 'void';
  draftedBy: string;
  draftedAt: number;
  decidedBy?: string;
  decidedAt?: number;
}
export type BillingEvent =
  | { type: 'CLIENT_CREDIT_DRAFTED'; note: CreditNote }
  | { type: 'CLIENT_CREDIT_DECIDED'; creditId: string; decision: 'approved' | 'void' }
  | { type: 'CLIENT_RATE_SET'; rate: ClientRate; removed?: boolean }
  | { type: 'CLIENT_INVOICE_DRAFTED'; invoice: ClientInvoice }
  | { type: 'CLIENT_INVOICE_DECIDED'; invoiceId: string; decision: 'approved' | 'void' };

/** Security-pack family of each BillingEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const BILLING_EVENT_FAMILY: Record<BillingEvent['type'], FamilyId> = {
  CLIENT_CREDIT_DRAFTED: 'billing',
  CLIENT_CREDIT_DECIDED: 'billing',
  CLIENT_RATE_SET: 'billing',
  CLIENT_INVOICE_DRAFTED: 'billing',
  CLIENT_INVOICE_DECIDED: 'billing',
};

export interface ClientInvoiceState extends ClientInvoice {
  status: 'draft' | 'approved' | 'void';
  draftedBy: string;
  draftedAt: number;
  decidedBy?: string;
  decidedAt?: number;
  credits: CreditNoteState[];
  /** approved credit notes, before GST */
  creditedInr: number;
}
export type ClientInvoiceQueue = 'all' | 'draft' | 'approved' | 'void';
/** One queue at a time (#1860): needs approval is draft, the same status the page head counts. */
export function filterClientInvoices<T extends Pick<ClientInvoiceState, 'status'>>(invoices: readonly T[], queue: ClientInvoiceQueue): T[] {
  return queue === 'all' ? [...invoices] : invoices.filter((i) => i.status === queue);
}
/** Why a credit note cannot be raised: the invoice must be approved, and credits (not voided) may not exceed its subtotal. */
export function creditErrors(inv: Pick<ClientInvoiceState, 'status' | 'subtotalInr' | 'credits'> | undefined, amountInr: number, reason: string): string[] {
  const err: string[] = [];
  if (!inv) return ['No such invoice.'];
  if (inv.status !== 'approved') err.push('Credit notes are raised only against an approved invoice.');
  if (!(amountInr > 0)) err.push('The amount must be above 0.');
  if (!reason.trim()) err.push('Give a reason.');
  const used = inv.credits.filter((c) => c.status !== 'void').reduce((a, c) => a + c.amountInr, 0);
  if (amountInr > inv.subtotalInr - used + 0.005) err.push(`At most ₹${numberFormat('en-IN', { maximumFractionDigits: 2 }).format(Math.max(0, inv.subtotalInr - used))} can still be credited on this invoice.`);
  return err;
}
/**
 * Client rates with merged duplicates read under the record that stayed (#744): a rate names the client and places
 * that stayed, and a rate merged into another is left out. A merge into a rate for another client, mode, lane or kind
 * of charge is not followed, because it would leave shipments without a price or on someone else's.
 */
export function mergedRates(rates: ClientRate[], ids: MergedIds): ClientRate[] {
  if (ids.none) return rates;
  const read = rates.map((r) => ({ ...r, clientId: ids.client(r.clientId), ...(r.from ? { from: ids.place(r.from) } : {}), ...(r.to ? { to: ids.place(r.to) } : {}) }));
  const byId = new Map(read.map((r) => [r.id, r]));
  const prices = (r: ClientRate) => [r.clientId, r.mode, r.from ?? '', r.to ?? '', r.basis === 'perShipment'].join('|');
  return read.filter((r) => {
    const kept = byId.get(ids.rate(r.id));
    return !kept || kept === r || prices(kept) !== prices(r);
  });
}
export function projectBilling(events: KernelEvent[]) {
  const rates = new Map<string, ClientRate>();
  const inv = new Map<string, ClientInvoiceState>();
  for (const e of events) {
    if (e.type === 'CLIENT_RATE_SET') {
      if (e.removed) rates.delete(e.rate.id);
      else rates.set(e.rate.id, e.rate);
    } else if (e.type === 'CLIENT_INVOICE_DRAFTED') inv.set(e.invoice.id, { ...e.invoice, status: 'draft', draftedBy: e.actor, draftedAt: e.occurredAt, credits: [], creditedInr: 0 });
    else if (e.type === 'CLIENT_CREDIT_DRAFTED') {
      const x = inv.get(e.note.invoiceId);
      // a note that fails the checks is ignored, whoever wrote it
      if (x && !x.credits.some((c) => c.id === e.note.id) && !creditErrors(x, e.note.amountInr, e.note.reason).length) x.credits.push({ ...e.note, status: 'draft', draftedBy: e.actor, draftedAt: e.occurredAt });
    } else if (e.type === 'CLIENT_CREDIT_DECIDED') {
      for (const x of inv.values()) {
        const c = x.credits.find((n) => n.id === e.creditId);
        if (!c) continue;
        if (c.status === 'draft' || (c.status === 'approved' && e.decision === 'void')) Object.assign(c, { status: e.decision, decidedBy: e.actor, decidedAt: e.occurredAt });
        x.creditedInr = x.credits.filter((n) => n.status === 'approved').reduce((a, n) => a + n.amountInr, 0);
      }
    }
    else if (e.type === 'CLIENT_INVOICE_DECIDED') {
      const x = inv.get(e.invoiceId);
      if (x && x.status === 'draft') Object.assign(x, { status: e.decision, decidedBy: e.actor, decidedAt: e.occurredAt });
      else if (x && x.status === 'approved' && e.decision === 'void') Object.assign(x, { status: 'void', decidedBy: e.actor, decidedAt: e.occurredAt });
    }
  }
  const invoices = [...inv.values()].sort((a, b) => b.draftedAt - a.draftedAt);
  // a shipment sits on at most one invoice that has not been voided
  const billed = new Map<string, string>();
  for (const i of invoices) if (i.status !== 'void') for (const l of i.lines) billed.set(l.shipmentId, i.id);
  return { rates: mergedRates([...rates.values()], mergedIds(events)).sort((a, b) => a.clientId.localeCompare(b.clientId) || a.mode.localeCompare(b.mode) || a.validFrom - b.validFrom), invoices, billed };
}

const TEU: Record<string, number> = { '20GP': 1, '40GP': 2, '40HC': 2 };
const money = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
export interface Revenue {
  inr: number;
  lines: { legSeq: number | null; inr: number; how: string }[];
  /** every leg is covered by a rate (and has a cost where the rate is cost-plus) */
  complete: boolean;
  missing: string[]; // what is not covered, in words
}
/**
 * The rate in force for a client, mode, lane and moment: the latest one already valid. A lane's own rate comes
 * before the mode's, and the mode's before a general one. For a fee per shipment the lane is origin → destination.
 */
export function pick(rates: ClientRate[], clientId: string, mode: Mode, at: number, fee: boolean, lane?: { from: string; to: string }): ClientRate | null {
  const ok = rates.filter((r) => r.clientId === clientId && r.validFrom <= at && (r.basis === 'perShipment') === fee);
  const latest = (xs: ClientRate[]) => xs.sort((a, b) => b.validFrom - a.validFrom)[0];
  const onLane = lane ? latest(ok.filter((r) => r.from === lane.from && r.to === lane.to && (r.mode === mode || r.mode === 'any'))) : undefined;
  const general = ok.filter((r) => r.from == null);
  return onLane ?? latest(general.filter((r) => r.mode === mode)) ?? latest(general.filter((r) => r.mode === 'any')) ?? null;
}
/**
 * What the client is charged for a shipment. `legCostInr` gives the contract cost of a leg (null when no
 * carrier rate applies), which cost-plus rates need.
 */
export function revenueFor(s: ShipmentState, rates: ClientRate[], legCostInr: (legSeq: number) => number | null): Revenue | null {
  const at = s.actualDelivery ?? s.plannedEta;
  // rates name canonical clients and places (mergedRates); a shipment keeps the ids it was written with
  const client = canonicalRef('client', s.plan.clientId);
  const place = (id: string) => canonicalRef('location', id);
  const mine = rates.filter((r) => r.clientId === client);
  if (!mine.length) return null;
  const out: Revenue = { inr: 0, lines: [], complete: true, missing: [] };
  const mainMode: Mode = s.legs.some((l) => l.mode === 'ocean') ? 'ocean' : s.legs.some((l) => l.mode === 'air') ? 'air' : (s.legs[0]?.mode ?? 'road');
  const fee = pick(mine, client, mainMode, at, true, { from: place(s.plan.origin), to: place(s.plan.destination) });
  if (fee) {
    const v = conv(fee.value, fee.ccy, 'INR');
    out.inr += v;
    out.lines.push({ legSeq: null, inr: v, how: `Fee per shipment, ${money(v)}` });
  }
  for (const l of s.legs) {
    const r = pick(mine, client, l.mode, at, false, { from: place(l.from), to: place(l.to) });
    const name = `Leg ${l.seq} (${MODE_LABEL[l.mode].toLowerCase()})`;
    if (!r) {
      // a flat fee per shipment can be the whole arrangement; without one, the leg is simply not covered
      if (!fee) {
        out.complete = false;
        out.missing.push(`${name}: no client rate`);
      }
      continue;
    }
    let v: number | null = null;
    let how = '';
    if (r.basis === 'markup') {
      const c = legCostInr(l.seq);
      if (c == null) {
        out.complete = false;
        out.missing.push(`${name}: cost-plus, but no carrier rate gives a cost`);
        continue;
      }
      v = c * (1 + r.value / 100);
      how = `${name}: carrier cost ${money(c)} plus ${r.value}%`;
    } else if (r.basis === 'perKg') {
      v = conv(r.value, r.ccy, 'INR') * s.plan.weightKg;
      how = `${name}: ${s.plan.weightKg.toLocaleString('en-IN')} kg at ${money(conv(r.value, r.ccy, 'INR'))}`;
    } else if (r.basis === 'perTeu') {
      const teu = TEU[String(l.details.equipment ?? '40HC')] ?? 2;
      v = conv(r.value, r.ccy, 'INR') * teu;
      how = `${name}: ${teu} TEU at ${money(conv(r.value, r.ccy, 'INR'))}`;
    } else if (r.basis === 'perKm') {
      const km = distanceKm(l.from, l.to);
      v = conv(r.value, r.ccy, 'INR') * km;
      how = `${name}: ${Math.round(km).toLocaleString('en-IN')} km at ${money(conv(r.value, r.ccy, 'INR'))}`;
    }
    if (v != null) {
      if (r.from) how += ' (lane rate)';
      out.inr += v;
      out.lines.push({ legSeq: l.seq, inr: v, how });
    }
  }
  return out;
}

/** A shared load's client charge (#1469): its exact share of the one carrier bill, worded by `clientShare` so
 *  the invoice names only its own orders. Cost and revenue are the share, so no margin is invented. */
export function sharedRevenue(shareInr: number, how: string): Revenue {
  return { inr: shareInr, lines: [{ legSeq: null, inr: shareInr, how }], complete: true, missing: [] };
}

export interface BillRow {
  s: ShipmentState;
  revenueInr: number | null; // null when a leg is not covered
  costInr: number | null; // null when no carrier rate applies to any leg
  marginInr: number | null; // revenue minus contract cost, plus anything recovered from carriers on claims
  recoveredInr?: number; // settled claims on this shipment
  revenue: Revenue | null;
  invoiceId?: string;
}
/** The SAC code of a shipment's line (#384): goods transport when it moves, supporting services for warehousing alone; and whether it moves only by road. */
export function sacFor(s: Pick<ShipmentState, 'legs'>): { sac: string; road: boolean } {
  const moves = s.legs.filter((l) => l.mode !== 'warehouse');
  return { sac: moves.length ? '9965' : '9967', road: moves.length > 0 && moves.every((l) => l.mode === 'road') };
}
/**
 * A draft invoice for one client's delivered, fully priced, not yet billed shipments in a period. `extra` adds lines
 * that are not shipments (return charges, #131); their ids must not clash with a shipment's. With `gst` (#384), when
 * both the team's and the client's states are known, the tax is split by SAC and place of supply and frozen on the
 * invoice; otherwise it is the flat `gstPct`, as before.
 */
export interface DraftInvoiceOptions { requireProof?: boolean; includeWithoutProof?: boolean }
export function draftInvoice(rows: BillRow[], clientId: string, from: number, to: number, gstPct: number, seq: number, id: string, extra: InvoiceLineOut[] = [], gst?: GstContext, market?: MarketContext, options?: DraftInvoiceOptions): ClientInvoice | null {
  const requireProof = !!options?.requireProof && !options.includeWithoutProof;
  const withoutProof = requireProof ? rows.filter(r => !r.s.podUploaded).map(r => r.s.id) : [];
  let lines: InvoiceLineOut[] = rows
    .filter((r) => canonicalRef('client', r.s.plan.clientId) === clientId && r.s.actualDelivery != null && r.s.actualDelivery >= from && r.s.actualDelivery < to && r.revenueInr != null && !r.invoiceId && (!options?.requireProof || options.includeWithoutProof || r.s.podUploaded))
    .map((r): InvoiceLineOut => ({ shipmentId: r.s.id, ref: r.s.plan.ref, ...(r.s.plan.refs.PO?.trim() ? { orderRef: r.s.plan.refs.PO.trim() } : {}), deliveredAt: r.s.actualDelivery!, amountInr: Math.round(r.revenueInr! * 100) / 100, how: r.revenue!.lines.map((l) => l.how).join('; '), ...sacFor(r.s) }))
    .concat(extra.filter(l => !withoutProof.some(sid => l.shipmentId === sid || l.shipmentId.startsWith(`${sid}:pass:`)) && (!requireProof || !l.shipmentId.includes(':pass:') || rows.some(r => r.s.podUploaded && l.shipmentId.startsWith(`${r.s.id}:pass:`)))).map((l) => {
      const shipment = rows.find(r => l.shipmentId.startsWith(`${r.s.id}:pass:`))?.s;
      const orderRef = shipment?.plan.refs.PO?.trim();
      return { sac: '9967', ...l, ...(l.orderRef || !orderRef ? {} : { orderRef }) };
    }))
    .sort((a, b) => a.deliveredAt - b.deliveredAt);
  if (!lines.length) return null;
  const subtotalInr = Math.round(lines.reduce((a, l) => a + l.amountInr, 0) * 100) / 100;
  // an entity outside India bills under its own market's tax (#559); otherwise GST, exactly as before
  let tax: InvoiceTax | undefined;
  if (market) {
    const intl = new Map(rows.map((r) => [r.s.id, (LOC[r.s.plan.origin]?.country ?? 'IN') !== (LOC[r.s.plan.destination]?.country ?? 'IN')]));
    lines = lines.map((l) => ({ ...l, intl: l.intl ?? intl.get(l.shipmentId) ?? false }));
    tax = marketTax(lines, market);
  }
  const split = !tax && gst && canSplit(gst) ? splitLines(lines, gst) : null;
  const gstInr = tax ? collectedTax(tax) : split ? collected(split) : Math.round(subtotalInr * gstPct) / 100;
  if (tax) gstPct = effectiveTaxPct(tax, subtotalInr);
  else if (split) gstPct = effectivePct(split, subtotalInr);
  const d = new Date(to - 1);
  const short = (CLIENT[clientId]?.short ?? clientId).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return {
    id,
    number: `INV-${short}-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}-${String(seq).padStart(3, '0')}`,
    clientId,
    from,
    to,
    lines,
    subtotalInr,
    gstPct,
    gstInr,
    totalInr: Math.round((subtotalInr + gstInr) * 100) / 100,
    ...(split ? { gst: split } : {}),
    ...(tax ? { tax } : {}),
  };
}

/** Sample client rates for the sandbox: a different commercial arrangement for each sample shipper. */
export function sampleClientRates(clientIds: string[], now: number): ClientRate[] {
  const from = now - 400 * 864e5;
  const shapes: Omit<ClientRate, 'id' | 'clientId' | 'validFrom'>[][] = [
    [{ mode: 'any', basis: 'markup', value: 11, ccy: 'INR' }],
    [
      { mode: 'any', basis: 'markup', value: 8, ccy: 'INR' },
      { mode: 'any', basis: 'perShipment', value: 3500, ccy: 'INR' },
    ],
    [
      { mode: 'any', basis: 'markup', value: 13, ccy: 'INR' },
      { mode: 'air', basis: 'markup', value: 9, ccy: 'INR' },
    ],
    [
      { mode: 'any', basis: 'markup', value: 10, ccy: 'INR' },
      { mode: 'road', basis: 'perKm', value: 78, ccy: 'INR' },
    ],
  ];
  return clientIds.flatMap((c, i) => shapes[i % shapes.length].map((r, j) => ({ ...r, id: `CR-${c}-${j + 1}`, clientId: c, validFrom: from })));
}
