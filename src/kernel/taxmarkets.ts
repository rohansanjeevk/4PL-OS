// Tax by country (#559): VAT in the EU and the UK, US sales tax, and withholding only where a market has it.
//
// Who bills whom. India stays as it was: the team's home entity bills under GST (gst.ts, #384) and deducts TDS
// (tds.ts, #385). A team can add billing entities in other markets (a GmbH in Germany, an Inc in the US). A client
// is billed by the entity an admin assigned it to, else by the entity in its own country, else by the home entity
// under GST, exactly as before. With no entity added, nothing changes anywhere.
//
// VAT (an entity in the EU or the UK). Per invoice line:
//   - client in another country with a VAT number (business to business): reverse charge, no VAT charged, and the
//     invoice carries the wording the law asks for (EU: Article 196 of Council Directive 2006/112/EC; UK: the
//     customer accounts for the VAT, outside the scope of UK VAT). From the EU to a business outside it: outside
//     the scope (Article 44)
//   - otherwise (same country, or a client with no VAT number): the entity's own rate, except international
//     transport, which is zero-rated (UK: VAT Notice 744B; EU: exempt with the right to deduct, Articles 146 and
//     153). A line is international when the shipment starts and ends in different countries
// US sales tax (an entity in the US). Freight and storage are not taxed in most states: each line is recorded
// as not taxed, with the reason. An admin can mark a state as taxing freight; lines for a client in that state
// are then taxed at that state's rate.
//
// Rates are master data. Each rate an admin records carries its source and the date it was checked. The
// sandbox offers sample rates, labelled as samples, never presented as current law; a live workspace with no
// rate on record drafts the line as "no rate" and the invoice cannot be approved until an admin sets one.
//
// Frozen when drafted, like the GST split: the tax is worked out once and stored on the invoice (`tax`), so a
// later change of rates never rewrites an approved invoice. Amounts stay in rupees, the house currency.
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';

// ---------- countries ----------
export type TaxRegime = 'GST' | 'VAT' | 'SALES_TAX' | 'NONE';
export const EU_COUNTRIES = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
const EU = new Set(EU_COUNTRIES);
export const COUNTRY_NAME: Record<string, string> = {
  IN: 'India', GB: 'United Kingdom', US: 'United States', AT: 'Austria', BE: 'Belgium', BG: 'Bulgaria', HR: 'Croatia', CY: 'Cyprus', CZ: 'Czechia', DK: 'Denmark', EE: 'Estonia', FI: 'Finland', FR: 'France', DE: 'Germany', GR: 'Greece', HU: 'Hungary', IE: 'Ireland', IT: 'Italy', LV: 'Latvia', LT: 'Lithuania', LU: 'Luxembourg', MT: 'Malta', NL: 'Netherlands', PL: 'Poland', PT: 'Portugal', RO: 'Romania', SK: 'Slovakia', SI: 'Slovenia', ES: 'Spain', SE: 'Sweden', CN: 'China', SG: 'Singapore', AE: 'United Arab Emirates',
};
export const countryName = (c: string | undefined) => (c ? (COUNTRY_NAME[c] ?? c) : 'not recorded');
export const isEu = (c: string | undefined) => !!c && EU.has(c);
export function regimeOf(country: string | undefined): TaxRegime {
  if (!country || country === 'IN') return 'GST';
  if (EU.has(country) || country === 'GB') return 'VAT';
  if (country === 'US') return 'SALES_TAX';
  return 'NONE';
}
/** The countries an entity can be added in: those whose tax the OS works out. */
export const ENTITY_COUNTRIES = ['GB', ...EU_COUNTRIES, 'US'];
export const TAX_LABEL: Record<TaxRegime, string> = { GST: 'GST', VAT: 'VAT', SALES_TAX: 'Sales tax', NONE: 'Tax' };
export const US_STATES = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY'];

// ---------- master data ----------
export interface TaxRate {
  country: string;
  /** a US state for sales tax; none for a country's VAT */
  region?: string;
  pct: number;
  /** where the figure comes from: the law, a tax authority's page, the adviser's letter */
  source: string;
  /** the date it was checked, YYYY-MM-DD */
  asOf: string;
  /** a sample figure for practice, never current law */
  sample?: boolean;
}
/** The queues the Rates on record list filters by (#2068): needs attention is a sample rate, which is not current
 *  law; VAT and US sales tax partition the list, as do sample and recorded. */
export type TaxRateQueue = 'attention' | 'vat' | 'sales' | 'recorded' | 'all';
export function filterTaxRates(rates: readonly TaxRate[], queue: TaxRateQueue): TaxRate[] {
  return rates.filter((r) => queue === 'all' || (queue === 'attention' ? !!r.sample : queue === 'vat' ? r.country !== 'US' : queue === 'sales' ? r.country === 'US' : !r.sample));
}
export interface BillingEntity {
  id: string;
  name: string;
  country: string;
  /** VAT number or EIN, printed on its invoices */
  taxId?: string;
  /** a US state, for the entity itself */
  region?: string;
}
export interface TaxMarketSettings {
  entities: BillingEntity[];
  rates: TaxRate[];
  /** US states set to tax freight; none until an admin sets one */
  freightTaxedStates: string[];
  /** client id to the entity that bills it ('home' for the Indian entity), overriding the country match */
  clientEntity: Record<string, string>;
  /** written by the practice button in the sandbox */
  sample?: boolean;
}
export type TaxMarketEvent = { type: 'TAX_MARKETS_SET'; settings: TaxMarketSettings };

/** Security-pack family of each TaxMarketEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const TAX_MARKET_EVENT_FAMILY: Record<TaxMarketEvent['type'], FamilyId> = {
  TAX_MARKETS_SET: 'billing',
};

export const EMPTY_MARKETS: TaxMarketSettings = { entities: [], rates: [], freightTaxedStates: [], clientEntity: {} };

/** Sample rates for the sandbox. Labelled samples: never shown as current law, and never used in a live workspace. */
const SAMPLE_SOURCE = 'Sample figure for practice, not checked against current law';
export const SAMPLE_RATES: TaxRate[] = [
  ...(
    [
      ['DE', 19],
      ['GB', 20],
      ['NL', 21],
      ['FR', 20],
      ['BE', 21],
      ['IE', 23],
      ['IT', 22],
      ['ES', 21],
      ['PL', 23],
    ] as const
  ).map(([country, pct]): TaxRate => ({ country, pct, source: SAMPLE_SOURCE, asOf: '2026-01-01', sample: true })),
  ...(
    [
      ['NJ', 6.625],
      ['NY', 4],
      ['TX', 6.25],
      ['CA', 7.25],
      ['IL', 6.25],
      ['GA', 4],
    ] as const
  ).map(([region, pct]): TaxRate => ({ country: 'US', region, pct, source: SAMPLE_SOURCE, asOf: '2026-01-01', sample: true })),
];

const text = (v: unknown, max = 120) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Why a rate cannot be saved; empty when it can. */
export function rateErrors(r: Partial<TaxRate>): string[] {
  const err: string[] = [];
  if (!r.country || regimeOf(r.country) === 'GST' || regimeOf(r.country) === 'NONE') err.push('Pick a country in the EU, the UK or the US.');
  if (r.country === 'US' && !US_STATES.includes(r.region ?? '')) err.push('A US rate needs its state.');
  if (r.country !== 'US' && r.region) err.push('Only a US rate has a state.');
  if (typeof r.pct !== 'number' || !Number.isFinite(r.pct) || r.pct < 0 || r.pct > 30) err.push('The rate must be 0 to 30%.');
  if (!text(r.source)) err.push('Say where the rate comes from.');
  if (!DATE_RE.test(r.asOf ?? '')) err.push('Give the date it was checked.');
  return err;
}
/** Why an entity cannot be saved. */
export function entityErrors(e: Partial<BillingEntity>): string[] {
  const err: string[] = [];
  if (!/^[a-z0-9-]{2,30}$/.test(e.id ?? '') || e.id === 'home') err.push('The id is 2 to 30 lower-case letters, digits or hyphens.');
  if (!text(e.name)) err.push('Give the entity’s name.');
  if (!ENTITY_COUNTRIES.includes(e.country ?? '')) err.push('Pick a country in the EU, the UK or the US.');
  if (e.country === 'US' && e.region && !US_STATES.includes(e.region)) err.push('Pick a US state.');
  return err;
}
/** Settings as stored: anything that fails its checks is dropped. */
export function cleanMarkets(s: Partial<TaxMarketSettings> | undefined): TaxMarketSettings {
  const entities: BillingEntity[] = [];
  for (const e of s?.entities ?? []) {
    if (!e || entityErrors(e).length || entities.some((x) => x.id === e.id)) continue;
    entities.push({ id: e.id, name: text(e.name), country: e.country, ...(text(e.taxId, 30) ? { taxId: text(e.taxId, 30).toUpperCase() } : {}), ...(e.country === 'US' && e.region ? { region: e.region } : {}) });
  }
  const rates: TaxRate[] = [];
  for (const r of s?.rates ?? []) {
    if (!r || rateErrors(r).length) continue;
    const i = rates.findIndex((x) => x.country === r.country && (x.region ?? '') === (r.region ?? ''));
    const clean: TaxRate = { country: r.country, ...(r.region ? { region: r.region } : {}), pct: Math.round(r.pct * 1000) / 1000, source: text(r.source), asOf: r.asOf, ...(r.sample ? { sample: true } : {}) };
    if (i >= 0) rates[i] = clean;
    else rates.push(clean);
  }
  const ids = new Set(['home', ...entities.map((e) => e.id)]);
  const clientEntity = Object.fromEntries(Object.entries(s?.clientEntity ?? {}).filter(([c, e]) => text(c, 60) && ids.has(e)));
  return { entities: entities.slice(0, 10), rates: rates.slice(0, 80), freightTaxedStates: [...new Set((s?.freightTaxedStates ?? []).filter((x) => US_STATES.includes(x)))], clientEntity, ...(s?.sample ? { sample: true } : {}) };
}
export interface MarketsState extends TaxMarketSettings {
  setBy?: string;
  setAt?: number;
}
/** The team's markets: the latest settings an admin recorded, or none (India only, as before). */
export function projectTaxMarkets(events: readonly KernelEvent[]): MarketsState {
  let out: MarketsState = cleanMarkets(EMPTY_MARKETS);
  for (const e of events) if (e.type === 'TAX_MARKETS_SET') out = { ...cleanMarkets(e.settings), setBy: e.actor, setAt: e.recordedAt };
  return out;
}

/** The rate on record for a country (VAT) or a US state; the sample rate only where samples are allowed. */
export function rateFor(s: TaxMarketSettings, country: string, region: string | undefined, sampleOk: boolean): TaxRate | undefined {
  const match = (r: TaxRate) => r.country === country && (r.region ?? '') === (country === 'US' ? (region ?? '') : '');
  return s.rates.find((r) => match(r) && (sampleOk || !r.sample)) ?? (sampleOk ? SAMPLE_RATES.find(match) : undefined);
}

// ---------- who bills a client, who pays a carrier ----------
/** A client's or carrier's tax details beyond GST. */
export interface MarketParty {
  /** ISO country code; India when not recorded */
  country?: string;
  /** VAT number or EIN */
  taxId?: string;
  /** a US state */
  region?: string;
}
/** The entity that bills a client: the admin's choice, else the entity in its country, else none (the home entity, GST). */
export function entityForClient(s: TaxMarketSettings, clientId: string, client: MarketParty | undefined): BillingEntity | undefined {
  const chosen = s.clientEntity[clientId];
  if (chosen === 'home') return undefined;
  if (chosen) return s.entities.find((e) => e.id === chosen);
  return client?.country ? s.entities.find((e) => e.country === client.country) : undefined;
}
/** The entity that pays a carrier: the entity in the carrier's country, else none (the home entity). */
export const entityForCarrier = (s: TaxMarketSettings, carrier: MarketParty | undefined) => (carrier?.country && carrier.country !== 'IN' ? s.entities.find((e) => e.country === carrier.country) : undefined);

/** Withholding on carrier payments by the paying entity's market: India deducts TDS (tds.ts); the others here have none. */
export function withholdingOf(entity: BillingEntity | undefined): { applies: boolean; note: string } {
  if (!entity) return { applies: true, note: 'TDS under section 194C (India)' };
  return { applies: false, note: `No withholding on carrier payments by ${entity.name} (${countryName(entity.country)})` };
}

// ---------- the tax on an invoice ----------
export type Treatment = 'standard' | 'zero-rated' | 'reverse-charge' | 'outside-scope' | 'not-taxed' | 'no-rate';
export interface MarketTaxLine {
  /** SAC-style service code of the lines grouped here: 9965 transport, 9967 storage and handling */
  sac: string;
  treatment: Treatment;
  taxableInr: number;
  ratePct: number;
  taxInr: number;
  /** why, in words: printed on the invoice */
  reason: string;
}
export interface InvoiceTax {
  regime: 'VAT' | 'SALES_TAX';
  label: 'VAT' | 'Sales tax';
  entityId: string;
  entityName: string;
  supplierCountry: string;
  supplierTaxId?: string;
  recipientCountry?: string;
  recipientTaxId?: string;
  /** the client's US state */
  region?: string;
  lines: MarketTaxLine[];
  /** sentences the invoice must carry: reverse charge wording, zero rating, not taxed */
  wording: string[];
  /** the rate used, with its source and date */
  rate?: TaxRate;
  /** a line needs a rate that is not on record: the invoice cannot be approved */
  missingRate?: boolean;
}
export interface MarketContext {
  entity: BillingEntity;
  recipient: MarketParty;
  settings: TaxMarketSettings;
  sampleOk: boolean;
}
/** A line to tax: amount, service code, and whether the shipment crosses a border. */
export interface MarketLine {
  amountInr: number;
  sac?: string;
  intl?: boolean;
}
const r2 = (v: number) => Math.round(v * 100) / 100;

export const EU_RC_WORDING = 'Reverse charge: VAT to be accounted for by the recipient (Article 196, Council Directive 2006/112/EC).';
export const UK_RC_WORDING = 'Reverse charge: the customer accounts for any VAT due in its own country. Outside the scope of UK VAT (place of supply is the customer’s country).';
export const EU_OUTSIDE_WORDING = 'Not subject to VAT here: place of supply outside the EU (Article 44, Council Directive 2006/112/EC). Any tax due is accounted for by the recipient.';
const zeroWording = (country: string) => (country === 'GB' ? 'International freight transport: zero-rated (HMRC VAT Notice 744B).' : 'International transport of goods linked to export or import: exempt with the right to deduct (Articles 146 and 153, Council Directive 2006/112/EC).');
export const US_NOT_TAXED = 'Freight and transport charges stated separately are not subject to sales tax in most states.';
export const US_STORAGE_NOT_TAXED = 'Storage and handling services are not subject to sales tax in most states.';

/** Work out the tax for an invoice's lines under the billing entity's market. Lines are grouped by code and treatment. */
export function marketTax(lines: MarketLine[], c: MarketContext): InvoiceTax {
  const e = c.entity;
  const regime = regimeOf(e.country) === 'SALES_TAX' ? 'SALES_TAX' : 'VAT';
  const rec = c.recipient;
  const wording: string[] = [];
  const groups = new Map<string, MarketTaxLine>();
  let rate: TaxRate | undefined;
  let missing = false;
  const add = (sac: string, treatment: Treatment, amt: number, pct: number, reason: string) => {
    const key = `${sac}|${treatment}`;
    const g = groups.get(key) ?? { sac, treatment, taxableInr: 0, ratePct: pct, taxInr: 0, reason };
    g.taxableInr += amt;
    groups.set(key, g);
  };
  const say = (w: string) => {
    if (!wording.includes(w)) wording.push(w);
  };
  if (regime === 'VAT') {
    const cross = !!rec.country && rec.country !== e.country;
    const b2b = !!text(rec.taxId);
    const recEu = isEu(rec.country);
    for (const l of lines) {
      const sac = l.sac ?? '9965';
      if (cross && b2b) {
        if (e.country === 'GB') {
          add(sac, 'reverse-charge', l.amountInr, 0, 'Reverse charge: customer to account for the VAT');
          say(UK_RC_WORDING);
        } else if (recEu) {
          add(sac, 'reverse-charge', l.amountInr, 0, 'Reverse charge: customer to account for the VAT');
          say(EU_RC_WORDING);
        } else {
          add(sac, 'outside-scope', l.amountInr, 0, 'Outside the scope of EU VAT');
          say(EU_OUTSIDE_WORDING);
        }
        continue;
      }
      if (l.intl && sac === '9965') {
        add(sac, 'zero-rated', l.amountInr, 0, e.country === 'GB' ? 'Zero-rated: international transport' : 'Exempt with credit: international transport');
        say(zeroWording(e.country));
        continue;
      }
      rate = rateFor(c.settings, e.country, undefined, c.sampleOk);
      if (!rate) {
        missing = true;
        add(sac, 'no-rate', l.amountInr, 0, `No VAT rate on record for ${countryName(e.country)}`);
        continue;
      }
      add(sac, 'standard', l.amountInr, rate.pct, `VAT at ${rate.pct}%`);
    }
    if (cross && !b2b) say(`No VAT number on record for the client: charged at the ${countryName(e.country)} rate, as a sale to a non-business customer.`);
  } else {
    const state = rec.region;
    const inUs = !rec.country || rec.country === 'US';
    for (const l of lines) {
      const sac = l.sac ?? '9965';
      if (!inUs) {
        add(sac, 'outside-scope', l.amountInr, 0, 'Client outside the United States: no US sales tax');
        continue;
      }
      if (state && c.settings.freightTaxedStates.includes(state)) {
        rate = rateFor(c.settings, 'US', state, c.sampleOk);
        if (!rate) {
          missing = true;
          add(sac, 'no-rate', l.amountInr, 0, `${state} is set to tax freight, but no rate is on record`);
          continue;
        }
        add(sac, 'standard', l.amountInr, rate.pct, `${state} sales tax at ${rate.pct}% (the team set ${state} to tax freight)`);
        continue;
      }
      const why = sac === '9967' ? US_STORAGE_NOT_TAXED : US_NOT_TAXED;
      add(sac, 'not-taxed', l.amountInr, 0, state ? `Not taxed in ${state}: ${why.toLowerCase().replace(/\.$/, '')}` : `Not taxed: the client’s state is not recorded; ${why.toLowerCase().replace(/\.$/, '')}`);
      say(why);
    }
  }
  const out = [...groups.values()]
    .sort((a, b) => a.sac.localeCompare(b.sac) || a.treatment.localeCompare(b.treatment))
    .map((g) => ({ ...g, taxableInr: r2(g.taxableInr), taxInr: g.treatment === 'standard' ? r2((g.taxableInr * g.ratePct) / 100) : 0 }));
  if (missing) say('A rate is missing: an admin sets it under Tax by country before this invoice can be approved.');
  return {
    regime,
    label: regime === 'VAT' ? 'VAT' : 'Sales tax',
    entityId: e.id,
    entityName: e.name,
    supplierCountry: e.country,
    ...(e.taxId ? { supplierTaxId: e.taxId } : {}),
    ...(rec.country ? { recipientCountry: rec.country } : {}),
    ...(text(rec.taxId) ? { recipientTaxId: text(rec.taxId, 30).toUpperCase() } : {}),
    ...(rec.region ? { region: rec.region } : {}),
    lines: out,
    wording,
    ...(rate ? { rate } : {}),
    ...(missing ? { missingRate: true } : {}),
  };
}
/** Tax collected on a market invoice. */
export const collectedTax = (t: InvoiceTax) => r2(t.lines.reduce((a, l) => a + l.taxInr, 0));
/** The rate shown: the one standard rate when there is one, else the collected tax over the subtotal. */
export function effectiveTaxPct(t: InvoiceTax, subtotalInr: number): number {
  const rates = new Set(t.lines.filter((l) => l.treatment === 'standard').map((l) => l.ratePct));
  if (rates.size === 1 && t.lines.every((l) => l.treatment === 'standard')) return [...rates][0];
  return subtotalInr ? r2((collectedTax(t) / subtotalInr) * 100) : 0;
}
/** A credit note's tax: the invoice's, pro rata over its lines by taxable value, at the same treatment and rates. */
export function creditTax(t: InvoiceTax, amountInr: number): InvoiceTax {
  const total = t.lines.reduce((a, l) => a + l.taxableInr, 0);
  let left = r2(amountInr);
  const lines = t.lines.map((l, i) => {
    const part = i === t.lines.length - 1 ? left : r2(total ? (amountInr * l.taxableInr) / total : amountInr / t.lines.length);
    left = r2(left - part);
    return { ...l, taxableInr: part, taxInr: l.treatment === 'standard' ? r2((part * l.ratePct) / 100) : 0 };
  });
  return { ...t, lines: lines.filter((l) => l.taxableInr > 0) };
}
/** One row per line of tax, for an invoice or a document: label and amount. */
export function marketTaxRows(t: InvoiceTax, money: (v: number) => string): [string, number][] {
  return t.lines.map((l) => [`${l.sac ? `Code ${l.sac} on ` : 'On '}${money(l.taxableInr)}: ${l.reason}`, l.taxInr]);
}
/** A short label for the invoice list: "VAT 19%", "VAT reverse charge", "Sales tax: not taxed". */
export function marketHeads(t: InvoiceTax): string {
  const kinds = new Set(t.lines.map((l) => l.treatment));
  if (kinds.size === 1) {
    const k = [...kinds][0];
    if (k === 'standard') return `${t.label} ${t.lines[0].ratePct}%`;
    return `${t.label}: ${k.replace('-', ' ')}`;
  }
  return `${t.label}, mixed`;
}
/** The note under the tax rows: who bills, the numbers, the wording and where the rate came from. */
export function marketNote(t: InvoiceTax): string {
  const who = `Billed by ${t.entityName} (${countryName(t.supplierCountry)}${t.supplierTaxId ? `, ${t.regime === 'VAT' ? 'VAT number' : 'tax id'} ${t.supplierTaxId}` : ''}) to a client in ${countryName(t.recipientCountry)}${t.region ? ` (${t.region})` : ''}${t.recipientTaxId ? `, ${t.regime === 'VAT' ? 'VAT number' : 'tax id'} ${t.recipientTaxId}` : ''}.`;
  const src = t.rate ? ` Rate ${t.rate.pct}%: ${t.rate.sample ? 'sample rate for practice, not current law' : `${t.rate.source}, checked ${t.rate.asOf}`}.` : '';
  return [who, ...t.wording].join(' ') + src;
}
/** The tax label for a client: GST for the home entity, VAT or sales tax for another market. */
export function taxLabelFor(s: TaxMarketSettings, clientId: string, client: MarketParty | undefined): string {
  const e = entityForClient(s, clientId, client);
  return e ? TAX_LABEL[regimeOf(e.country)] : 'GST';
}

// ---------- practice ----------
/** Sample markets for the sandbox: a German and a US entity with sample rates, and two practice clients. */
export function practiceMarkets(): { settings: TaxMarketSettings; clients: { id: string; name: string; short: string; sla: string; country: string; taxId?: string; region?: string }[] } {
  return {
    settings: cleanMarkets({
      entities: [
        { id: 'de-gmbh', name: 'Practice Logistics GmbH', country: 'DE', taxId: 'DE000000000' },
        { id: 'us-inc', name: 'Practice Logistics Inc', country: 'US', region: 'NJ', taxId: '00-0000000' },
      ],
      rates: SAMPLE_RATES,
      freightTaxedStates: [],
      clientEntity: {},
      sample: true,
    }),
    clients: [
      { id: 'PRX-DE', name: 'Hanse Maschinenbau GmbH (practice)', short: 'Hanse', sla: 'standard', country: 'DE', taxId: 'DE999999999' },
      { id: 'PRX-US', name: 'Lakeside Tools Inc (practice)', short: 'Lakeside', sla: 'standard', country: 'US', region: 'NJ' },
    ],
  };
}
