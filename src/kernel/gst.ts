// GST on client and carrier invoices (#384): place of supply, SAC codes and reverse charge.
//
// Who is where. The team (supplier) and each client (recipient) have a GSTIN and a state. The state is the
// GSTIN's first two digits when a GSTIN is given, otherwise the state chosen on the record. Place of supply is
// the recipient's state. Same state as the team: CGST plus SGST (UTGST in a union territory without a
// legislature), half the rate each. Another state: IGST at the full rate.
//
// What is charged. Each invoice line carries a SAC code: 9965 goods transport for a shipment that moves,
// 9967 supporting services (returns handling) otherwise, and 996729 storage and warehousing for a warehouse
// customer’s approved monthly bill (#516). The rate per SAC is an admin's setting
// (GST_SETTINGS_SET); the defaults below are stated on the screen and are not tax advice.
//
// Reverse charge. A road freight client (a goods transport agency's recipient) may pay the tax itself. Lines for
// shipments that move only by road then carry no tax; the invoice says so and states the tax the recipient pays
// at the reverse-charge rate. It applies only when the client has a valid GSTIN.
//
// Frozen when drafted. The split is worked out once, when the invoice is drafted, and stored on the invoice
// event, so a later change of rates or of a client's GSTIN never rewrites an approved invoice (rule 1). Invoices
// drafted before #384 have no split: `gstSplit` reads them as one flat GST line, as they always were.
//
// Credit notes copy their invoice's split, pro rata over its SAC lines. Carrier invoices mirror it as input tax:
// the TAX lines they bill are split by the carrier's state against the team's (`inputTaxSplit`).
import type { KernelEvent } from './types';
import type { InvoiceLine } from './audit';
import type { Ccy } from './orders';
import type { FamilyId } from './eventfamily';

// ---------- states and GSTINs ----------
/** GST state codes, the first two digits of a GSTIN. */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other territory',
};
/** Union territories without a legislature: the state half is UTGST there. */
const UT_NO_LEGISLATURE = new Set(['04', '26', '31', '35', '38']);
export const stateName = (code: string | undefined) => (code ? (GST_STATES[code] ?? code) : '');

const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** The GSTIN check character for its first 14 characters (the standard base-36 checksum). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = B36.indexOf(first14[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return B36[(36 - (sum % 36)) % 36];
}
export const cleanGstin = (g: string | undefined) => (g ?? '').toUpperCase().replace(/\s+/g, '');
const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
/** Why a GSTIN is not valid, in plain words; empty when it is. Checked offline: the shape, the state and the check character. */
export function gstinErrors(raw: string): string[] {
  const g = cleanGstin(raw);
  if (!g) return ['Enter the GSTIN.'];
  if (g.length !== 15) return [`A GSTIN has 15 characters; this one has ${g.length}.`];
  if (!GSTIN_SHAPE.test(g)) return ['That is not the shape of a GSTIN: two digits for the state, the 10-character PAN, an entity number, Z, then a check character.'];
  if (!GST_STATES[g.slice(0, 2)]) return [`${g.slice(0, 2)} is not a GST state code.`];
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return ['The last character does not match the rest of the GSTIN. Check it for a typing mistake.'];
  return [];
}
export const validGstin = (g: string | undefined) => !!g && !gstinErrors(g).length;

/** A record's tax details as stored on a client, carrier or the team. */
export interface GstParty {
  gstin?: string;
  /** a GST state code, used when there is no GSTIN */
  state?: string;
  /** client: pays the tax itself on road freight. Carrier: a goods transport agency that bills no GST, so the team pays it under reverse charge */
  reverseCharge?: boolean;
}
/** The state a record is in: from its valid GSTIN, else the state chosen. */
export function partyState(p: GstParty | undefined): string | undefined {
  if (!p) return undefined;
  if (validGstin(p.gstin)) return cleanGstin(p.gstin).slice(0, 2);
  return p.state && GST_STATES[p.state] ? p.state : undefined;
}
/** What is wrong with a record's tax details; empty when they can be saved. A GSTIN is optional, but must be valid and agree with the state. */
export function gstPartyErrors(p: GstParty): string[] {
  const g = cleanGstin(p.gstin);
  const err = g ? gstinErrors(g) : [];
  if (!err.length && g && p.state && g.slice(0, 2) !== p.state) err.push(`The GSTIN is registered in ${stateName(g.slice(0, 2))}, not ${stateName(p.state)}.`);
  if (p.state && !GST_STATES[p.state]) err.push('Pick a state from the list.');
  if (p.reverseCharge && !g) err.push('Reverse charge needs the GSTIN of the one who pays the tax.');
  return err;
}

// ---------- the team's settings ----------
export const SAC_LABEL: Record<string, string> = {
  '9965': 'Goods transport',
  '9967': 'Supporting services in transport (warehousing, handling)',
  '9968': 'Courier',
  '996729': 'Storage and warehousing',
};
export interface GstSettings extends GstParty {
  /** percent, per SAC code */
  sacRates: Record<string, number>;
  /** the rate the recipient pays on road freight under reverse charge, percent */
  rcmPct: number;
}
/** Starting rates, shown on the screen. A team sets the rates its tax adviser confirms. */
export const DEFAULT_GST: GstSettings = { sacRates: { '9965': 18, '9967': 18, '9968': 18, '996729': 18 }, rcmPct: 5 };
export type GstEvent = { type: 'GST_SETTINGS_SET'; settings: GstSettings };

/** Security-pack family of each GstEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const GST_EVENT_FAMILY: Record<GstEvent['type'], FamilyId> = {
  GST_SETTINGS_SET: 'billing',
};

const pctOk = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 40;
/** Settings with anything unusable dropped: rates from 0 to 40%, SAC codes of 4 to 6 digits, a valid GSTIN. */
export function cleanGstSettings(s: Partial<GstSettings> | undefined): GstSettings {
  const sacRates: Record<string, number> = { ...DEFAULT_GST.sacRates };
  for (const [k, v] of Object.entries(s?.sacRates ?? {})) if (/^\d{4,6}$/.test(k) && pctOk(v)) sacRates[k] = v;
  const gstin = validGstin(s?.gstin) ? cleanGstin(s!.gstin) : undefined;
  const state = gstin ? gstin.slice(0, 2) : s?.state && GST_STATES[s.state] ? s.state : undefined;
  return { ...(gstin ? { gstin } : {}), ...(state ? { state } : {}), sacRates, rcmPct: pctOk(s?.rcmPct) ? s!.rcmPct : DEFAULT_GST.rcmPct };
}
/** The team's GST settings: the latest one an admin recorded, or the defaults. */
export function projectGst(events: KernelEvent[]): GstSettings & { setBy?: string; setAt?: number } {
  let out: GstSettings & { setBy?: string; setAt?: number } = cleanGstSettings(undefined);
  for (const e of events) if (e.type === 'GST_SETTINGS_SET' && e.actor !== 'system') out = { ...cleanGstSettings(e.settings), setBy: e.actor, setAt: e.occurredAt };
  return out;
}

// ---------- the split ----------
const r2 = (v: number) => Math.round(v * 100) / 100;
export interface GstLine {
  sac: string;
  /** before tax, INR */
  taxableInr: number;
  ratePct: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  /** collected on this invoice: cgst + sgst + igst, or the flat GST of an invoice drafted before #384 */
  taxInr: number;
  /** the recipient pays the tax itself; nothing is collected */
  reverseCharge: boolean;
  /** the tax the recipient pays under reverse charge, at `ratePct`; not collected and not in the total */
  rcmInr: number;
}
/** The split stored on an invoice or credit note when it is drafted. */
export interface InvoiceGst {
  kind: 'intra' | 'inter';
  supplierGstin?: string;
  supplierState: string;
  recipientGstin?: string;
  recipientState: string;
  /** the recipient's state */
  placeOfSupply: string;
  /** what the state half is called: UTGST in a union territory without a legislature */
  stateHead: 'SGST' | 'UTGST';
  lines: GstLine[];
}
/** What `gstSplit` gives for any client invoice or credit note: the stored split, or one flat line for an older one. */
export interface GstSplit extends Omit<InvoiceGst, 'kind' | 'supplierState' | 'recipientState' | 'placeOfSupply'> {
  kind: 'intra' | 'inter' | 'flat';
  supplierState?: string;
  recipientState?: string;
  placeOfSupply?: string;
  taxableInr: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  /** collected: what is added to the invoice total */
  taxInr: number;
  /** owed by the recipient under reverse charge, not collected */
  rcmInr: number;
  reverseCharge: boolean;
  /** the words the invoice carries about the split */
  note: string;
}
/** A line to be taxed: its amount, its SAC and whether it is road freight (reverse charge can apply). */
export interface TaxableLine {
  amountInr: number;
  sac?: string;
  road?: boolean;
}
export interface GstContext {
  supplier: GstParty;
  recipient: GstParty;
  settings: GstSettings;
}
/** Can an invoice be split: both the team's and the client's states are known. Otherwise it stays one flat line. */
export const canSplit = (c: Omit<GstContext, 'settings'> | undefined) => !!c && !!partyState(c.supplier) && !!partyState(c.recipient);
const heads = (taxable: number, ratePct: number, kind: 'intra' | 'inter') => {
  // each head is rounded to paise on its own, so CGST and SGST are always equal and the heads add up exactly
  const half = kind === 'intra' ? r2((taxable * ratePct) / 200) : 0;
  const igst = kind === 'inter' ? r2((taxable * ratePct) / 100) : 0;
  return { cgstInr: half, sgstInr: half, igstInr: igst, taxInr: r2(half * 2 + igst) };
};
const line = (sac: string, taxableInr: number, ratePct: number, kind: 'intra' | 'inter', rc: boolean): GstLine =>
  rc ? { sac, taxableInr, ratePct, cgstInr: 0, sgstInr: 0, igstInr: 0, taxInr: 0, reverseCharge: true, rcmInr: r2((taxableInr * ratePct) / 100) } : { sac, taxableInr, ratePct, ...heads(taxableInr, ratePct, kind), reverseCharge: false, rcmInr: 0 };

/** Work out the split for lines, grouped by SAC and reverse charge. Null when a state is not known (the invoice then stays flat). */
export function splitLines(lines: TaxableLine[], c: GstContext): InvoiceGst | null {
  const sup = partyState(c.supplier),
    rec = partyState(c.recipient);
  if (!sup || !rec) return null;
  const kind = sup === rec ? 'intra' : 'inter';
  const rcOn = !!c.recipient.reverseCharge && validGstin(c.recipient.gstin);
  const groups = new Map<string, { sac: string; rc: boolean; taxable: number }>();
  for (const l of lines) {
    const sac = l.sac ?? '9965';
    const rc = rcOn && !!l.road && sac === '9965';
    const key = `${sac}|${rc}`;
    const g = groups.get(key) ?? { sac, rc, taxable: 0 };
    g.taxable += l.amountInr;
    groups.set(key, g);
  }
  const out = [...groups.values()]
    .sort((a, b) => a.sac.localeCompare(b.sac) || Number(a.rc) - Number(b.rc))
    .map((g) => line(g.sac, r2(g.taxable), g.rc ? c.settings.rcmPct : (c.settings.sacRates[g.sac] ?? DEFAULT_GST.sacRates[g.sac] ?? 18), kind, g.rc));
  return {
    kind,
    ...(validGstin(c.supplier.gstin) ? { supplierGstin: cleanGstin(c.supplier.gstin) } : {}),
    supplierState: sup,
    ...(validGstin(c.recipient.gstin) ? { recipientGstin: cleanGstin(c.recipient.gstin) } : {}),
    recipientState: rec,
    placeOfSupply: rec,
    stateHead: UT_NO_LEGISLATURE.has(sup) ? 'UTGST' : 'SGST',
    lines: out,
  };
}
/** Collected tax on a stored split. */
export const collected = (g: InvoiceGst) => r2(g.lines.reduce((a, l) => a + l.taxInr, 0));

/** The rate shown for an invoice drafted with a split: the one rate when there is one, else the collected tax over the subtotal. */
export const effectivePct = (g: InvoiceGst, subtotalInr: number) => {
  const rates = new Set(g.lines.filter((l) => !l.reverseCharge).map((l) => l.ratePct));
  if (rates.size === 1) return [...rates][0];
  return subtotalInr ? r2((collected(g) / subtotalInr) * 100) : 0;
};

/**
 * The GST split of a client invoice or credit note (#384). For one drafted with a split, the stored split with
 * its totals. For one drafted before, a single flat line at its old rate, nothing guessed about the heads.
 * #385 (TDS) and #386 (Tally and journal export) read every invoice through this.
 */
export function gstSplit(doc: { gst?: InvoiceGst; gstInr: number; gstPct?: number; subtotalInr?: number; amountInr?: number }): GstSplit {
  const sum = (k: 'taxableInr' | 'cgstInr' | 'sgstInr' | 'igstInr' | 'taxInr' | 'rcmInr', ls: GstLine[]) => r2(ls.reduce((a, l) => a + l[k], 0));
  if (doc.gst && Array.isArray(doc.gst.lines)) {
    const g = doc.gst;
    const rc = g.lines.some((l) => l.reverseCharge);
    const where = g.kind === 'intra' ? `Within ${stateName(g.placeOfSupply)}: CGST and ${g.stateHead}.` : `Place of supply ${stateName(g.placeOfSupply)}, from ${stateName(g.supplierState)}: IGST.`;
    return {
      ...g,
      taxableInr: sum('taxableInr', g.lines),
      cgstInr: sum('cgstInr', g.lines),
      sgstInr: sum('sgstInr', g.lines),
      igstInr: sum('igstInr', g.lines),
      taxInr: sum('taxInr', g.lines),
      rcmInr: sum('rcmInr', g.lines),
      reverseCharge: rc,
      note: rc ? `${where} Tax on road freight is payable by the recipient under reverse charge; none is collected on those lines.` : where,
    };
  }
  const taxable = doc.subtotalInr ?? doc.amountInr ?? 0;
  const ratePct = doc.gstPct ?? (taxable ? r2((doc.gstInr / taxable) * 100) : 0);
  const l: GstLine = { sac: '', taxableInr: taxable, ratePct, cgstInr: 0, sgstInr: 0, igstInr: 0, taxInr: doc.gstInr, reverseCharge: false, rcmInr: 0 };
  return { kind: 'flat', stateHead: 'SGST', lines: [l], taxableInr: taxable, cgstInr: 0, sgstInr: 0, igstInr: 0, taxInr: doc.gstInr, rcmInr: 0, reverseCharge: false, note: `GST at ${r2(ratePct)}%, one line, as drafted before the split by state.` };
}

/** A credit note's split: the original's, pro rata over its SAC lines by taxable value, at the same rates and heads. Undefined for an invoice with no split. */
export function creditSplit(inv: { gst?: InvoiceGst }, amountInr: number): InvoiceGst | undefined {
  const g = inv.gst;
  if (!g || !g.lines.length) return undefined;
  const total = g.lines.reduce((a, l) => a + l.taxableInr, 0);
  let left = r2(amountInr);
  const lines = g.lines.map((l, i) => {
    const part = i === g.lines.length - 1 ? left : r2(total ? (amountInr * l.taxableInr) / total : amountInr / g.lines.length);
    left = r2(left - part);
    return line(l.sac, part, l.ratePct, g.kind, l.reverseCharge);
  });
  return { ...g, lines: lines.filter((l) => l.taxableInr > 0) };
}

// ---------- input tax on carrier invoices ----------
export interface InputTax {
  kind: 'intra' | 'inter' | 'unknown';
  /** non-tax lines, INR */
  taxableInr: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  /** the TAX lines the carrier billed, INR */
  billedTaxInr: number;
  /** tax the team pays itself under reverse charge (a carrier that bills no GST), at the reverse-charge rate */
  rcmInr: number;
  reverseCharge: boolean;
}
/**
 * Input tax on a carrier invoice, as billed (#384). The TAX lines are split by the carrier's state against the
 * team's: the same state gives CGST and SGST in halves, another state IGST. A carrier marked reverse charge
 * bills no GST; the team owes it at the reverse-charge rate on the freight, and can claim it as input.
 * Unknown when either state is not known: the billed tax is shown, unsplit.
 */
export function inputTaxSplit(inv: { lines: Pick<InvoiceLine, 'code' | 'amount'>[]; ccy: Ccy }, carrier: GstParty | undefined, team: GstSettings, toInr: (v: number, ccy: Ccy) => number): InputTax {
  let taxable = 0,
    billed = 0;
  for (const l of inv.lines) {
    const v = toInr(l.amount, inv.ccy);
    if (l.code === 'TAX') billed += v;
    else taxable += v;
  }
  taxable = r2(taxable);
  billed = r2(billed);
  const sup = partyState(carrier),
    me = partyState(team);
  const rc = !!carrier?.reverseCharge;
  const kind = !sup || !me ? 'unknown' : sup === me ? 'intra' : 'inter';
  const half = kind === 'intra' ? r2(billed / 2) : 0;
  return {
    kind,
    taxableInr: taxable,
    cgstInr: half,
    sgstInr: kind === 'intra' ? r2(billed - half) : 0,
    igstInr: kind === 'inter' ? billed : 0,
    billedTaxInr: billed,
    rcmInr: rc ? r2((taxable * team.rcmPct) / 100) : 0,
    reverseCharge: rc,
  };
}

// ---------- the position both ways ----------
export interface GstHeads {
  /** invoices counted */
  n: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  /** tax not split by head: invoices drafted before #384, or a carrier or the team with no state */
  unsplitInr: number;
  /** owed under reverse charge, not collected or billed; never added to the heads */
  rcmInr: number;
}
/**
 * GST on approved invoices both ways (#384). Output: approved client invoices less their approved credit notes,
 * by head. Input: approved (or exported) carrier invoices as billed, by `inputTaxSplit`. Drafts and voided
 * documents are left out.
 */
export function gstPosition(
  clientInvoices: { status: string; tax?: unknown; gst?: InvoiceGst; gstInr: number; gstPct?: number; subtotalInr: number; credits: { status: string; gst?: InvoiceGst; gstInr: number; amountInr: number }[] }[],
  carrierInvoices: { status: string; partyId: string; ccy: Ccy; lines: Pick<InvoiceLine, 'code' | 'amount'>[] }[],
  partyOf: (id: string) => GstParty | undefined,
  team: GstSettings,
  toInr: (v: number, ccy: Ccy) => number,
): { output: GstHeads; input: GstHeads } {
  const z = (): GstHeads => ({ n: 0, cgstInr: 0, sgstInr: 0, igstInr: 0, unsplitInr: 0, rcmInr: 0 });
  const output = z(),
    input = z();
  const add = (a: GstHeads, g: { kind: string; cgstInr: number; sgstInr: number; igstInr: number; rcmInr: number }, unsplit: number, sign = 1) => {
    a.cgstInr = r2(a.cgstInr + sign * g.cgstInr);
    a.sgstInr = r2(a.sgstInr + sign * g.sgstInr);
    a.igstInr = r2(a.igstInr + sign * g.igstInr);
    if (g.kind === 'flat' || g.kind === 'unknown') a.unsplitInr = r2(a.unsplitInr + sign * unsplit);
    a.rcmInr = r2(a.rcmInr + sign * g.rcmInr);
  };
  for (const i of clientInvoices) {
    // an invoice billed by an entity outside India carries VAT or sales tax (#559), not GST
    if (i.status !== 'approved' || i.tax) continue;
    output.n++;
    const g = gstSplit(i);
    add(output, g, g.taxInr);
    for (const c of i.credits) {
      if (c.status !== 'approved') continue;
      const cg = gstSplit(c);
      add(output, cg, cg.taxInr, -1);
    }
  }
  for (const i of carrierInvoices) {
    if (i.status !== 'Approved' && i.status !== 'Exported') continue;
    input.n++;
    const t = inputTaxSplit(i, partyOf(i.partyId), team, toInr);
    add(input, t, t.billedTaxInr);
  }
  return { output, input };
}
