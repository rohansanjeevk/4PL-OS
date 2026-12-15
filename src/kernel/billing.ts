// The sell side: what each client is charged, what is left after carrier cost, and the client invoice.
//
// A 4PL usually charges in one of two ways, and a client's rates can mix them:
//   cost-plus  – the carrier cost of a leg plus a management percentage
//   fixed      – an agreed amount per kg, per TEU, per km, or per shipment
// Rates are events. Revenue is never stored: it is worked out from the rates in force when the shipment
// was delivered, and from the same contract cost freight audit uses. A client invoice is drafted from
// delivered shipments and becomes final only when a person approves it.
import type { KernelEvent, Mode, ShipmentState } from './types';
import type { Ccy } from './orders';
import { conv } from './audit';
import { distanceKm } from './sim';
import { CLIENT, MODE_LABEL } from './ref';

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
  basis: RateBasis;
  value: number; // a percentage for markup, otherwise an amount in ccy
  ccy: Ccy;
  validFrom: number;
}
export interface InvoiceLineOut {
  shipmentId: string;
  ref: string;
  deliveredAt: number;
  amountInr: number;
  how: string; // how the amount was arrived at, in words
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
  gstInr: number;
  totalInr: number;
}
export type BillingEvent =
  | { type: 'CLIENT_RATE_SET'; rate: ClientRate; removed?: boolean }
  | { type: 'CLIENT_INVOICE_DRAFTED'; invoice: ClientInvoice }
  | { type: 'CLIENT_INVOICE_DECIDED'; invoiceId: string; decision: 'approved' | 'void' };

export interface ClientInvoiceState extends ClientInvoice {
  status: 'draft' | 'approved' | 'void';
  draftedBy: string;
  draftedAt: number;
  decidedBy?: string;
  decidedAt?: number;
}
export function projectBilling(events: KernelEvent[]) {
  const rates = new Map<string, ClientRate>();
  const inv = new Map<string, ClientInvoiceState>();
  for (const e of events) {
    if (e.type === 'CLIENT_RATE_SET') {
      if (e.removed) rates.delete(e.rate.id);
      else rates.set(e.rate.id, e.rate);
    } else if (e.type === 'CLIENT_INVOICE_DRAFTED') inv.set(e.invoice.id, { ...e.invoice, status: 'draft', draftedBy: e.actor, draftedAt: e.occurredAt });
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
  return { rates: [...rates.values()].sort((a, b) => a.clientId.localeCompare(b.clientId) || a.mode.localeCompare(b.mode) || a.validFrom - b.validFrom), invoices, billed };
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
/** The rate in force for a client, mode and moment: the latest one already valid, a mode's own rate before a general one. */
function pick(rates: ClientRate[], clientId: string, mode: Mode, at: number, fee: boolean): ClientRate | null {
  const ok = rates.filter((r) => r.clientId === clientId && r.validFrom <= at && (r.basis === 'perShipment') === fee);
  const own = ok.filter((r) => r.mode === mode).sort((a, b) => b.validFrom - a.validFrom)[0];
  return own ?? ok.filter((r) => r.mode === 'any').sort((a, b) => b.validFrom - a.validFrom)[0] ?? null;
}
/**
 * What the client is charged for a shipment. `legCostInr` gives the contract cost of a leg (null when no
 * carrier rate applies), which cost-plus rates need.
 */
export function revenueFor(s: ShipmentState, rates: ClientRate[], legCostInr: (legSeq: number) => number | null): Revenue | null {
  const at = s.actualDelivery ?? s.plannedEta;
  const mine = rates.filter((r) => r.clientId === s.plan.clientId);
  if (!mine.length) return null;
  const out: Revenue = { inr: 0, lines: [], complete: true, missing: [] };
  const mainMode: Mode = s.legs.some((l) => l.mode === 'ocean') ? 'ocean' : s.legs.some((l) => l.mode === 'air') ? 'air' : (s.legs[0]?.mode ?? 'road');
  const fee = pick(mine, s.plan.clientId, mainMode, at, true);
  if (fee) {
    const v = conv(fee.value, fee.ccy, 'INR');
    out.inr += v;
    out.lines.push({ legSeq: null, inr: v, how: `Fee per shipment, ${money(v)}` });
  }
  for (const l of s.legs) {
    const r = pick(mine, s.plan.clientId, l.mode, at, false);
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
      out.inr += v;
      out.lines.push({ legSeq: l.seq, inr: v, how });
    }
  }
  return out;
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
/** A draft invoice for one client's delivered, fully priced, not yet billed shipments in a period. */
export function draftInvoice(rows: BillRow[], clientId: string, from: number, to: number, gstPct: number, seq: number, id: string): ClientInvoice | null {
  const lines: InvoiceLineOut[] = rows
    .filter((r) => r.s.plan.clientId === clientId && r.s.actualDelivery != null && r.s.actualDelivery >= from && r.s.actualDelivery < to && r.revenueInr != null && !r.invoiceId)
    .sort((a, b) => a.s.actualDelivery! - b.s.actualDelivery!)
    .map((r) => ({ shipmentId: r.s.id, ref: r.s.plan.ref, deliveredAt: r.s.actualDelivery!, amountInr: Math.round(r.revenueInr! * 100) / 100, how: r.revenue!.lines.map((l) => l.how).join('; ') }));
  if (!lines.length) return null;
  const subtotalInr = Math.round(lines.reduce((a, l) => a + l.amountInr, 0) * 100) / 100;
  const gstInr = Math.round(subtotalInr * gstPct) / 100;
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
