// TDS on carrier payments (#385): tax deducted at source when paying a transport contractor (section 194C of
// India's Income-tax Act). The rates are settings an admin can change, with today's usual figures as the
// defaults, never hard-coded law:
//
//   individual or HUF carrier, PAN held     1%
//   any other carrier, PAN held             2%
//   no PAN held                             20% (the higher rate where no PAN is furnished)
//   transporter declaration for the year    0%  (a carrier that owns ten goods carriages or fewer, has given a
//   and PAN held                                 declaration for that financial year and furnished its PAN)
//
// TDS is worked out on the invoice before GST: the approved amount less its share that is GST (TAX lines), in the
// proportion they were billed. It is rounded to the rupee. A run fixes the TDS of each invoice when it is drafted,
// so a later change of a carrier's details or of the rates never rewrites a past run. A carrier whose tax details
// were never recorded gets no deduction and is flagged: it may be a carrier outside section 194C (a shipping line
// based abroad, say), and guessing a rate would put a wrong figure in a payment run.
import type { KernelEvent } from './types';
import type { InvoiceState } from './audit';
import { conv } from './audit';
import { PARTY } from './ref';
import { entityForCarrier, projectTaxMarkets, type TaxMarketSettings } from './taxmarkets';
import type { FamilyId } from './eventfamily';

export interface TdsRates {
  /** percent, individual or HUF with PAN */
  individual: number;
  /** percent, any other carrier with PAN */
  other: number;
  /** percent, no PAN held */
  noPan: number;
}
export const DEFAULT_TDS_RATES: TdsRates = { individual: 1, other: 2, noPan: 20 };

export interface CarrierTax {
  partyId: string;
  entity: 'individual' | 'other';
  panHeld: boolean;
  /** the financial year of the transporter declaration held, as "2026-27", or none */
  declarationFy?: string;
  setBy: string;
  setAt: number;
}
export type TdsEvent =
  | { type: 'CARRIER_TAX_SET'; partyId: string; entity: 'individual' | 'other'; panHeld: boolean; declarationFy?: string | null }
  | { type: 'TDS_RATES_SET'; rates: TdsRates };

/** Security-pack family of each TdsEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const TDS_EVENT_FAMILY: Record<TdsEvent['type'], FamilyId> = {
  CARRIER_TAX_SET: 'billing',
  TDS_RATES_SET: 'billing',
};

export type TdsBasis = 'declaration' | 'no PAN' | 'individual' | 'other' | 'not recorded' | 'none in market';
export interface TdsRule {
  pct: number;
  basis: TdsBasis;
}

const FY_RE = /^(\d{4})-(\d{2})$/;
/** A financial year written "2026-27": four digits, a hyphen, the next year's last two. */
export const validFy = (s: string | null | undefined): s is string => {
  const m = FY_RE.exec(s ?? '');
  return !!m && (Number(m[1]) + 1) % 100 === Number(m[2]);
};
const IST = 5.5 * 36e5;
/** The Indian financial year (1 April to 31 March) a moment falls in, by the date in India. */
export function fyOf(t: number): string {
  const d = new Date(t + IST);
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}
/** The quarter of the financial year: Q1 April to June, Q2 July to September, Q3 October to December, Q4 January to March. */
export function fyQuarter(t: number): 1 | 2 | 3 | 4 {
  const m = new Date(t + IST).getUTCMonth();
  return (m >= 3 ? Math.floor((m - 3) / 3) + 1 : 4) as 1 | 2 | 3 | 4;
}
export const QUARTER_LABEL = { 1: 'Q1 (Apr to Jun)', 2: 'Q2 (Jul to Sep)', 3: 'Q3 (Oct to Dec)', 4: 'Q4 (Jan to Mar)' } as const;

const pct = (x: unknown, fallback: number) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 50 ? Math.round(x * 100) / 100 : fallback);
export function cleanRates(r: Partial<TdsRates> | undefined): TdsRates {
  return { individual: pct(r?.individual, DEFAULT_TDS_RATES.individual), other: pct(r?.other, DEFAULT_TDS_RATES.other), noPan: pct(r?.noPan, DEFAULT_TDS_RATES.noPan) };
}

export interface TdsState {
  rates: TdsRates;
  ratesSetBy?: string;
  ratesSetAt?: number;
  carriers: Map<string, CarrierTax>;
  /** billing entities outside India (#559): a carrier paid by one of them has no withholding */
  markets?: TaxMarketSettings;
}
export function projectTds(events: KernelEvent[]): TdsState {
  const st: TdsState = { rates: { ...DEFAULT_TDS_RATES }, carriers: new Map(), markets: projectTaxMarkets(events) };
  for (const e of events) {
    if (e.type === 'TDS_RATES_SET') {
      st.rates = cleanRates(e.rates);
      st.ratesSetBy = e.actor;
      st.ratesSetAt = e.recordedAt;
    } else if (e.type === 'CARRIER_TAX_SET') {
      if (!e.partyId || (e.entity !== 'individual' && e.entity !== 'other')) continue;
      st.carriers.set(e.partyId, { partyId: e.partyId, entity: e.entity, panHeld: !!e.panHeld, ...(validFy(e.declarationFy) ? { declarationFy: e.declarationFy } : {}), setBy: e.actor, setAt: e.recordedAt });
    }
  }
  return st;
}

/** The queues the TDS carrier list can be filtered to (#1938): needs attention is a
 *  carrier with no tax details recorded or no PAN held, using the basis each row
 *  already states; standard rate is an individual or other carrier with a PAN and
 *  no declaration for the year. Filtering changes only what is shown. */
export type TdsQueue = 'attention' | 'not recorded' | 'no PAN' | 'declaration' | 'standard' | 'all';
export function filterTdsCarriers<T extends { basis: TdsBasis }>(rows: readonly T[], queue: TdsQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'attention') return rows.filter((x) => x.basis === 'not recorded' || x.basis === 'no PAN');
  if (queue === 'standard') return rows.filter((x) => x.basis === 'individual' || x.basis === 'other');
  return rows.filter((x) => x.basis === queue);
}

/** The rate that applies to a payment to this carrier on this date, and why. */
export function tdsRule(tax: CarrierTax | undefined, rates: TdsRates, payOn: number): TdsRule {
  if (!tax) return { pct: 0, basis: 'not recorded' };
  if (!tax.panHeld) return { pct: rates.noPan, basis: 'no PAN' };
  if (tax.declarationFy && tax.declarationFy === fyOf(payOn)) return { pct: 0, basis: 'declaration' };
  return tax.entity === 'individual' ? { pct: rates.individual, basis: 'individual' } : { pct: rates.other, basis: 'other' };
}

/**
 * Withholding generalised by market (#559): a carrier paid by an entity outside India (the entity in the carrier's
 * country, when the team has one) has none, since the markets the OS knows besides India withhold nothing on
 * freight. Every other carrier gets `tdsRule`, unchanged.
 */
export function withholdingRule(st: Pick<TdsState, 'carriers' | 'rates' | 'markets'>, partyId: string, payOn: number): TdsRule {
  if (st.markets && entityForCarrier(st.markets, PARTY[partyId])) return { pct: 0, basis: 'none in market' };
  return tdsRule(st.carriers.get(partyId), st.rates, payOn);
}

/** The part of an approved invoice TDS is worked on: the approved amount in INR less its GST share. */
export function taxableInr(inv: Pick<InvoiceState, 'lines' | 'total' | 'ccy' | 'approvedAmount'>, approvedInr = conv(inv.approvedAmount ?? inv.total, inv.ccy, 'INR')): number {
  const billed = inv.lines.reduce((a, l) => a + l.amount, 0);
  const gst = inv.lines.filter((l) => l.code === 'TAX').reduce((a, l) => a + l.amount, 0);
  const share = billed > 0 ? Math.min(1, Math.max(0, (billed - gst) / billed)) : 1;
  return Math.round(approvedInr * share * 100) / 100;
}

/** TDS in rupees on a taxable amount at a rate, rounded to the rupee. */
export const tdsAmount = (taxable: number, rule: TdsRule) => Math.round((taxable * rule.pct) / 100);

export const BASIS_LABEL: Record<TdsBasis, string> = {
  declaration: 'Transporter declaration held: no deduction',
  'no PAN': 'No PAN held: higher rate',
  individual: 'Individual or HUF with PAN',
  other: 'Company, firm or other, with PAN',
  'not recorded': 'Tax details not recorded: no TDS worked out',
  'none in market': 'Paid by an entity outside India: no withholding in that market',
};
