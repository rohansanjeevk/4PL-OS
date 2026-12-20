// Tax by country (#559): worked examples for a German and a US sandbox client, UK and EU reverse charge wording,
// zero-rated international transport, US freight not taxed unless a state is set, missing rates, credit notes,
// withholding only in India, India unchanged, and QuickBooks, Xero and SAP files that balance.
import { ok, done } from './_ok';
import {
  EU_OUTSIDE_WORDING,
  EU_RC_WORDING,
  SAMPLE_RATES,
  UK_RC_WORDING,
  US_NOT_TAXED,
  cleanMarkets,
  collectedTax,
  creditTax,
  entityForCarrier,
  entityForClient,
  marketNote,
  marketTax,
  practiceMarkets,
  projectTaxMarkets,
  rateFor,
  regimeOf,
  type BillingEntity,
  type MarketLine,
  type TaxMarketSettings,
} from '../../src/kernel/taxmarkets';
import { draftInvoice, type ClientInvoiceState, type InvoiceLineOut } from '../../src/kernel/billing';
import { DEFAULT_GST } from '../../src/kernel/gst';
import { JOURNAL_PRESETS, buildVouchers, cleanAcctSettings, DEFAULT_ACCT, layoutCsv, salesVoucher, balanced, journalPresetsOf } from '../../src/kernel/acctexport';
import { roleFor } from '../../src/kernel/roles';
import { projectTds, withholdingRule } from '../../src/kernel/tds';
import { PARTY } from '../../src/kernel/ref';
import { invoiceSheet } from '../../src/kernel/sheets';
import type { KernelEvent } from '../../src/kernel/types';

const DE: BillingEntity = { id: 'de-gmbh', name: 'Example GmbH', country: 'DE', taxId: 'DE123456789' };
const GB: BillingEntity = { id: 'gb-ltd', name: 'Example Ltd', country: 'GB', taxId: 'GB123456789' };
const US: BillingEntity = { id: 'us-inc', name: 'Example Inc', country: 'US', region: 'NJ' };
const rates = (extra: Partial<TaxMarketSettings> = {}): TaxMarketSettings =>
  cleanMarkets({
    entities: [DE, GB, US],
    rates: [
      { country: 'DE', pct: 19, source: 'Umsatzsteuergesetz section 12', asOf: '2026-11-01' },
      { country: 'GB', pct: 20, source: 'HMRC VAT rates page', asOf: '2026-11-01' },
      { country: 'US', region: 'NJ', pct: 6.625, source: 'NJ Division of Taxation', asOf: '2026-11-01' },
    ],
    freightTaxedStates: [],
    clientEntity: {},
    ...extra,
  });
const lines: MarketLine[] = [
  { amountInr: 100000, sac: '9965', intl: false },
  { amountInr: 250000, sac: '9965', intl: true },
  { amountInr: 40000, sac: '9967', intl: false },
];

// ---------- regimes ----------
ok('India is GST, the EU and the UK VAT, the US sales tax', regimeOf('IN') === 'GST' && regimeOf(undefined) === 'GST' && regimeOf('DE') === 'VAT' && regimeOf('GB') === 'VAT' && regimeOf('US') === 'SALES_TAX' && regimeOf('SG') === 'NONE');

// ---------- German client, German entity: domestic VAT, zero-rated international transport ----------
const s = rates();
const de = marketTax(lines, { entity: DE, recipient: { country: 'DE', taxId: 'DE999999999' }, settings: s, sampleOk: false });
const deStd = de.lines.filter((l) => l.treatment === 'standard');
ok('Germany: domestic road freight and warehousing at 19% (19,000 and 7,600)', deStd.length === 2 && deStd.find((l) => l.sac === '9965')?.taxInr === 19000 && deStd.find((l) => l.sac === '9967')?.taxInr === 7600, JSON.stringify(de.lines));
ok('Germany: international ocean freight is exempt with credit, no VAT', de.lines.some((l) => l.treatment === 'zero-rated' && l.taxableInr === 250000 && l.taxInr === 0) && de.wording.some((w) => w.includes('Articles 146 and 153')), JSON.stringify(de));
ok('Germany: 26,600 VAT collected, the rate and its source on the invoice', collectedTax(de) === 26600 && de.label === 'VAT' && marketNote(de).includes('Umsatzsteuergesetz section 12, checked 2026-11-01') && marketNote(de).includes('DE123456789'), marketNote(de));

// ---------- reverse charge ----------
const ukToDe = marketTax(lines, { entity: GB, recipient: { country: 'DE', taxId: 'DE999999999' }, settings: s, sampleOk: false });
ok('UK entity to a German business: reverse charge on every line, the UK wording, no VAT', ukToDe.lines.every((l) => l.treatment === 'reverse-charge' && l.taxInr === 0) && ukToDe.wording[0] === UK_RC_WORDING && UK_RC_WORDING.includes('customer accounts for') && UK_RC_WORDING.includes('Outside the scope of UK VAT') && collectedTax(ukToDe) === 0, JSON.stringify(ukToDe));
const deToFr = marketTax(lines, { entity: DE, recipient: { country: 'FR', taxId: 'FR12345678901' }, settings: s, sampleOk: false });
ok('German entity to a French business: reverse charge, Article 196 wording, both VAT numbers shown', deToFr.lines.every((l) => l.treatment === 'reverse-charge') && deToFr.wording.includes(EU_RC_WORDING) && marketNote(deToFr).includes('FR12345678901') && marketNote(deToFr).includes('DE123456789'));
const deToUk = marketTax(lines, { entity: DE, recipient: { country: 'GB', taxId: 'GB999' }, settings: s, sampleOk: false });
ok('German entity to a UK business: outside the scope of EU VAT (Article 44)', deToUk.lines.every((l) => l.treatment === 'outside-scope' && l.taxInr === 0) && deToUk.wording.includes(EU_OUTSIDE_WORDING));
const deToFrConsumer = marketTax([{ amountInr: 1000, sac: '9965' }], { entity: DE, recipient: { country: 'FR' }, settings: s, sampleOk: false });
ok('no VAT number: charged at the German rate, and the invoice says why', deToFrConsumer.lines[0].treatment === 'standard' && deToFrConsumer.lines[0].taxInr === 190 && deToFrConsumer.wording.some((w) => w.includes('No VAT number')));
const ukDomestic = marketTax(lines, { entity: GB, recipient: { country: 'GB', taxId: 'GB1' }, settings: s, sampleOk: false });
ok('UK domestic: 20% on domestic lines, international freight zero-rated under Notice 744B', collectedTax(ukDomestic) === 28000 && ukDomestic.wording.some((w) => w.includes('744B')));

// ---------- US client, US entity: freight not taxed, unless the state is set to tax it ----------
const us = marketTax(lines, { entity: US, recipient: { country: 'US', region: 'NJ' }, settings: s, sampleOk: false });
ok('US: every line not taxed, with the reason, no tax collected', us.lines.every((l) => l.treatment === 'not-taxed' && l.taxInr === 0 && l.reason.startsWith('Not taxed in NJ')) && us.wording.includes(US_NOT_TAXED) && collectedTax(us) === 0 && us.label === 'Sales tax', JSON.stringify(us));
const usTaxed = marketTax(lines, { entity: US, recipient: { country: 'US', region: 'NJ' }, settings: rates({ freightTaxedStates: ['NJ'] }), sampleOk: false });
ok('US: NJ set to tax freight gives 6.625% on 390,000 = 25,837.50', usTaxed.lines.every((l) => l.treatment === 'standard' && l.ratePct === 6.625) && collectedTax(usTaxed) === 25837.5, JSON.stringify(usTaxed.lines));
const usNoRate = marketTax(lines, { entity: US, recipient: { country: 'US', region: 'TX' }, settings: rates({ freightTaxedStates: ['TX'] }), sampleOk: false });
ok('US live: a state set to tax freight with no rate on record cannot be approved', !!usNoRate.missingRate && usNoRate.lines.every((l) => l.treatment === 'no-rate'));
const usSample = marketTax(lines, { entity: US, recipient: { country: 'US', region: 'TX' }, settings: rates({ freightTaxedStates: ['TX'] }), sampleOk: true });
ok('US sandbox: the sample TX rate is used and labelled a sample, not current law', !usSample.missingRate && usSample.rate?.sample === true && marketNote(usSample).includes('sample rate for practice, not current law'));

// ---------- rates ----------
const live = cleanMarkets({ entities: [DE], rates: [], freightTaxedStates: [], clientEntity: {} });
ok('a live workspace never falls back to a sample rate', rateFor(live, 'DE', undefined, false) === undefined && rateFor(live, 'DE', undefined, true)?.sample === true);
ok('a rate without a source or a date is dropped', cleanMarkets({ ...live, rates: [{ country: 'DE', pct: 19, source: '', asOf: '2026-01-01' }, { country: 'DE', pct: 19, source: 'x', asOf: 'soon' }] }).rates.length === 0);
ok('every sample rate is marked a sample', SAMPLE_RATES.every((r) => r.sample && r.source.includes('not checked')));
ok('tax settings are admin only', roleFor('TAX_MARKETS_SET') === 'admin');
const noRate = marketTax(lines, { entity: DE, recipient: { country: 'DE' }, settings: live, sampleOk: false });
ok('a missing VAT rate is flagged, not guessed', !!noRate.missingRate && collectedTax(noRate) === 0);

// ---------- which entity bills, which pays ----------
ok('a German client is billed by the German entity, an Indian one by the home entity', entityForClient(s, 'X', { country: 'DE' })?.id === 'de-gmbh' && entityForClient(s, 'Y', { country: 'IN' }) === undefined && entityForClient(s, 'Z', {}) === undefined);
ok('an admin can send a client to another entity, or home', entityForClient(rates({ clientEntity: { X: 'gb-ltd' } }), 'X', { country: 'DE' })?.id === 'gb-ltd' && entityForClient(rates({ clientEntity: { X: 'home' } }), 'X', { country: 'DE' }) === undefined);
ok('a German carrier is paid by the German entity', entityForCarrier(s, { country: 'DE' })?.id === 'de-gmbh' && entityForCarrier(s, { country: 'IN' }) === undefined);

// ---------- withholding ----------
const ev = (type: string, x: object, t = 1): KernelEvent => ({ id: `e${t}${type}`, aggregateId: '_t', shipmentId: '_t', type, occurredAt: t, recordedAt: t, source: 'manual', actor: 'admin', ...x }) as unknown as KernelEvent;
const carrierTax = ev('CARRIER_TAX_SET', { partyId: 'EUR', entity: 'other', panHeld: true }, 1);
const before = withholdingRule(projectTds([carrierTax]), 'EUR', Date.UTC(2026, 11, 1));
ok('India unchanged: with no entities, a carrier with PAN gets 2% TDS', before.pct === 2 && before.basis === 'other');
const prevCountry = PARTY.EUR.country;
PARTY.EUR.country = 'DE';
const after = withholdingRule(projectTds([carrierTax, ev('TAX_MARKETS_SET', { settings: rates() }, 2)]), 'EUR', Date.UTC(2026, 11, 1));
PARTY.EUR.country = prevCountry;
ok('a German carrier paid by the German entity has no withholding', after.pct === 0 && after.basis === 'none in market');

// ---------- invoices: drafting, credits, India unchanged ----------
const extra: InvoiceLineOut[] = lines.map((l, i) => ({ shipmentId: `p:${i}`, ref: `P${i}`, deliveredAt: 1000 + i, amountInr: l.amountInr, how: 'practice', sac: l.sac, intl: l.intl }));
const deInv = draftInvoice([], 'PRX-DE', 0, 5000, 18, 1, 'CIDE', extra, { supplier: DEFAULT_GST, recipient: {}, settings: DEFAULT_GST }, { entity: DE, recipient: { country: 'DE', taxId: 'DE9' }, settings: s, sampleOk: false })!;
ok('a German client invoice: subtotal 390,000, VAT 26,600, total 416,600, no GST split', deInv.subtotalInr === 390000 && deInv.gstInr === 26600 && deInv.totalInr === 416600 && !deInv.gst && deInv.tax?.label === 'VAT', JSON.stringify({ g: deInv.gstInr, t: deInv.totalInr }));
const usInv = draftInvoice([], 'PRX-US', 0, 5000, 18, 1, 'CIUS', extra, undefined, { entity: US, recipient: { country: 'US', region: 'NJ' }, settings: s, sampleOk: false })!;
ok('a US client invoice: freight not taxed, total equals the subtotal', usInv.gstInr === 0 && usInv.totalInr === 390000 && !!usInv.tax?.lines.every((l) => l.treatment === 'not-taxed'));
const inInv = draftInvoice([], 'KES', 0, 5000, 18, 1, 'CIIN', extra.map(({ intl: _i, ...l }) => l), { supplier: { ...DEFAULT_GST, state: '27' }, recipient: { state: '27' }, settings: DEFAULT_GST })!;
ok('India unchanged: no market, the GST split as before (CGST and SGST at 9%)', !inInv.tax && !!inInv.gst && inInv.gstInr === 70200 && inInv.lines.every((l) => !('intl' in l)), JSON.stringify(inInv.gst));
const cn = creditTax(deInv.tax!, 39000);
ok('a credit note of 39,000 on the German invoice carries 2,660 VAT, pro rata', collectedTax(cn) === 2660, JSON.stringify(cn.lines));
const sheet = invoiceSheet(deInv, true);
ok('the invoice workbook shows VAT columns and the wording, for the client', sheet.columns.some((c) => c.label === 'VAT') && !sheet.columns.some((c) => c.label === 'CGST') && !!sheet.note?.includes('Articles 146 and 153') && sheet.audience === 'client');

// ---------- accounting: vouchers and the three files ----------
const A = cleanAcctSettings(DEFAULT_ACCT);
const state = (inv: typeof deInv): ClientInvoiceState => ({ ...inv, status: 'approved', draftedBy: 'u', draftedAt: 2000, decidedBy: 'admin', decidedAt: 3000, credits: [], creditedInr: 0 });
const sv = salesVoucher(state(deInv), A, 'Hanse');
ok('sales voucher: client debited 416,600, income credited per code, output VAT 26,600', balanced(sv) && sv.lines[0].debit === 416600 && sv.lines.filter((l) => l.ledger === 'Output VAT').reduce((a, l) => a + l.credit, 0) === 26600, JSON.stringify(sv.lines));
const vouchers = buildVouchers({ from: 0, to: 10000, clientInvoices: [state(deInv), state(usInv), state(inInv)], carrierInvoices: [], runs: [], settings: A, team: DEFAULT_GST, carrierOf: () => undefined, clientName: (id) => id, toInr: (v) => v, markets: s });
ok('all three invoices become vouchers, each balanced', vouchers.length === 3 && vouchers.every(balanced));
const onlyDe = buildVouchers({ from: 0, to: 10000, clientInvoices: [state(deInv), state(usInv), state(inInv)], carrierInvoices: [], runs: [], settings: A, team: DEFAULT_GST, carrierOf: () => undefined, clientName: (id) => id, toInr: (v) => v, markets: s, entity: 'de-gmbh' });
ok('the German entity’s books hold only its invoice', onlyDe.length === 1 && onlyDe[0].number === deInv.number);
const meta = { from: 0, to: 10000, simulated: false, generatedAt: 0 };
const parse = (csv: string) => {
  const rows = csv.trim().split('\n').filter((r) => !r.startsWith('#'));
  const cells = (r: string) => r.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, ''));
  const h = cells(rows[0]);
  return rows.slice(1).map((r) => Object.fromEntries(cells(r).map((c, i) => [h[i], c])));
};
const sum = (xs: Record<string, string>[], k: string) => Math.round(xs.reduce((a, x) => a + (Number(x[k]) || 0), 0) * 100) / 100;
const [qbo, xero, sap] = ['quickbooks', 'xero', 'sap'].map((id) => layoutCsv(vouchers, JOURNAL_PRESETS.find((p) => p.id === id)!, A, meta));
const q = parse(qbo.csv);
ok('QuickBooks: journal entry headers, debits equal credits', qbo.csv.startsWith('Journal No,Journal Date,Account Name,Debits,Credits') && qbo.balanced && sum(q, 'Debits') === sum(q, 'Credits') && sum(q, 'Debits') > 0, qbo.csv.slice(0, 300));
ok('QuickBooks: the client line goes to Accounts Receivable with the client as name, dated MM/DD/YYYY', q.some((r) => r['Account Name'] === 'Accounts Receivable' && r.Name === 'PRX-DE') && /^\d{2}\/\d{2}\/\d{4}$/.test(q[0]['Journal Date']));
const x = parse(xero.csv);
const byJournal = new Map<string, number>();
for (const r of x) byJournal.set(r['*Narration'], (byJournal.get(r['*Narration']) ?? 0) + Number(r['*Amount']));
ok('Xero: signed amounts sum to zero in every journal', xero.balanced && [...byJournal.values()].every((v) => Math.abs(v) < 0.005) && byJournal.size === 3, JSON.stringify([...byJournal]));
const sp = parse(sap.csv);
ok('SAP: S equals H, posting keys 01 for the customer and 50 for credits', sap.balanced && sum(sp.filter((r) => r['Debit/Credit'] === 'S'), 'Amount') === sum(sp.filter((r) => r['Debit/Credit'] === 'H'), 'Amount') && sp.some((r) => r['Posting Key'] === '01' && r['Document Type'] === 'DR') && sp.some((r) => r['Posting Key'] === '50'));
const simQbo = layoutCsv(vouchers, JOURNAL_PRESETS[0], A, { ...meta, simulated: true });
ok('a simulated file says so on its first line and in each description', simQbo.csv.startsWith('# SIMULATED') && parse(simQbo.csv).every((r) => r.Description.startsWith('SIMULATED')));
const withCodes = cleanAcctSettings({ ...A, codes: { 'Output VAT': '2200' }, sapCompanyCode: 'DE01', journalPresets: [{ id: 'team_ours', name: 'Ours', base: 'xero', dateStyle: 'YYYY-MM-DD', columns: [{ header: 'Code', field: 'account' }, { header: 'Amt', field: 'amount' }] }] });
const ours = layoutCsv(vouchers, journalPresetsOf(withCodes).find((p) => p.id === 'team_ours')!, withCodes, meta);
ok('a team layout and account codes are kept and used', ours.csv.startsWith('Code,Amt') && ours.csv.includes('2200,') && withCodes.sapCompanyCode === 'DE01' && ours.balanced);

// ---------- practice ----------
const p = practiceMarkets();
ok('practice markets: a German and a US entity, sample rates only, two practice clients named as practice', p.settings.sample === true && p.settings.entities.map((e) => e.country).join() === 'DE,US' && p.settings.rates.every((r) => r.sample) && p.clients.every((c) => c.name.includes('(practice)')));
ok('projection takes the latest settings', projectTaxMarkets([ev('TAX_MARKETS_SET', { settings: p.settings }, 1), ev('TAX_MARKETS_SET', { settings: rates() }, 2)]).entities.length === 3);

done();
