// Direct checks for the stable taxmarkets and surcharges exports the worked-example tests do not import (#1114):
// country and label helpers, rate/entity validation, withholding, invoice-tax heads/rows/effective rate, and
// fuel/extra validation, the fuel line, catalogue extras, place diesel prices and the week label.
import { ok, done } from './_ok';
import {
  COUNTRY_NAME,
  EMPTY_MARKETS,
  ENTITY_COUNTRIES,
  EU_COUNTRIES,
  TAX_LABEL,
  TAX_MARKET_EVENT_FAMILY,
  US_STATES,
  US_STORAGE_NOT_TAXED,
  countryName,
  effectiveTaxPct,
  entityErrors,
  isEu,
  marketHeads,
  marketTaxRows,
  rateErrors,
  taxLabelFor,
  withholdingOf,
  type BillingEntity,
  type InvoiceTax,
  type MarketTaxLine,
  type TaxMarketSettings,
} from '../../src/kernel/taxmarkets';
import {
  EXTRA_CODES,
  EXTRA_UNIT_LABEL,
  PASS_CODES,
  SURCHARGE_EVENT_FAMILY,
  extraErrors,
  extrasFor,
  fuelErrors,
  fuelLine,
  projectPlaceDiesel,
  weekLabel,
  type ExtraCharge,
} from '../../src/kernel/surcharges';

const H = 36e5;
const D = 864e5;
const IST = 5.5 * H;
const mon = Date.UTC(2026, 11, 14) - IST; // Monday 14 Dec 2026, 00:00 in India

// ---------- taxmarkets: countries and constants ----------
ok('the EU list is the 27 member countries, without the UK, India or the US', EU_COUNTRIES.length === 27 && new Set(EU_COUNTRIES).size === 27 && EU_COUNTRIES.includes('DE') && EU_COUNTRIES.includes('FR') && !EU_COUNTRIES.includes('GB') && !EU_COUNTRIES.includes('IN') && !EU_COUNTRIES.includes('US'));
ok('an entity can be added in the UK, the EU or the US, in that order', ENTITY_COUNTRIES.length === 29 && ENTITY_COUNTRIES[0] === 'GB' && ENTITY_COUNTRIES[ENTITY_COUNTRIES.length - 1] === 'US' && ENTITY_COUNTRIES.slice(1, -1).join() === EU_COUNTRIES.join());
ok('country names cover the home, entity and common trading countries', COUNTRY_NAME.IN === 'India' && COUNTRY_NAME.GB === 'United Kingdom' && COUNTRY_NAME.US === 'United States' && COUNTRY_NAME.DE === 'Germany' && COUNTRY_NAME.AE === 'United Arab Emirates' && COUNTRY_NAME.SG === 'Singapore');
ok('countryName names a known country, echoes an unknown code and says when none is recorded', countryName('DE') === 'Germany' && countryName('XX') === 'XX' && countryName(undefined) === 'not recorded' && countryName('') === 'not recorded');
ok('isEu is true only for an EU country', isEu('DE') && isEu('IE') && !isEu('GB') && !isEu('IN') && !isEu('US') && !isEu(undefined) && !isEu(''));
ok('each regime has its printed label', TAX_LABEL.GST === 'GST' && TAX_LABEL.VAT === 'VAT' && TAX_LABEL.SALES_TAX === 'Sales tax' && TAX_LABEL.NONE === 'Tax');
ok('the US state list is the 50 states plus DC, each once', US_STATES.length === 51 && new Set(US_STATES).size === 51 && US_STATES.includes('DC') && US_STATES.includes('NJ') && US_STATES.includes('TX') && !US_STATES.includes('XX'));
ok('empty markets mean no entities, rates, freight-taxed states or client overrides', EMPTY_MARKETS.entities.length === 0 && EMPTY_MARKETS.rates.length === 0 && EMPTY_MARKETS.freightTaxedStates.length === 0 && Object.keys(EMPTY_MARKETS.clientEntity).length === 0 && EMPTY_MARKETS.sample === undefined);
ok('the tax-markets event sits in the billing family', TAX_MARKET_EVENT_FAMILY.TAX_MARKETS_SET === 'billing');
ok('US storage has its own not-taxed wording', US_STORAGE_NOT_TAXED === 'Storage and handling services are not subject to sales tax in most states.');

// ---------- taxmarkets: rate and entity validation ----------
const goodRate = { country: 'DE', pct: 19, source: 'Umsatzsteuergesetz section 12', asOf: '2026-11-01' };
ok('a sourced, dated VAT rate and a US state rate both save, at 0% and 30% too', rateErrors(goodRate).length === 0 && rateErrors({ country: 'US', region: 'NJ', pct: 6.625, source: 'NJ Division of Taxation', asOf: '2026-11-01' }).length === 0 && rateErrors({ ...goodRate, pct: 0 }).length === 0 && rateErrors({ ...goodRate, pct: 30 }).length === 0);
ok('a rate needs an EU, UK or US country', rateErrors({ ...goodRate, country: 'IN' }).join() === 'Pick a country in the EU, the UK or the US.' && rateErrors({ ...goodRate, country: 'SG' }).length === 1 && rateErrors({ pct: 19, source: 'x', asOf: '2026-11-01' }).length === 1);
ok('only a US rate has a state, and a US rate needs a real one', rateErrors({ country: 'US', pct: 5, source: 'x', asOf: '2026-11-01' }).join() === 'A US rate needs its state.' && rateErrors({ country: 'US', region: 'XX', pct: 5, source: 'x', asOf: '2026-11-01' }).length === 1 && rateErrors({ ...goodRate, region: 'NJ' }).join() === 'Only a US rate has a state.');
ok('a rate outside 0 to 30%, or not a number, is refused', [-1, 30.01, Number.NaN, Number.POSITIVE_INFINITY].every((pct) => rateErrors({ ...goodRate, pct }).join() === 'The rate must be 0 to 30%.'));
ok('a rate needs its source and the date it was checked', rateErrors({ ...goodRate, source: '  ' }).join() === 'Say where the rate comes from.' && rateErrors({ ...goodRate, asOf: 'soon' }).join() === 'Give the date it was checked.' && rateErrors({}).length === 4, JSON.stringify(rateErrors({})));

const deEntity: BillingEntity = { id: 'de-gmbh', name: 'Example GmbH', country: 'DE', taxId: 'DE123456789' };
const usEntity: BillingEntity = { id: 'us-inc', name: 'Example Inc', country: 'US', region: 'NJ' };
ok('a German entity and a US entity with or without a state both save', entityErrors(deEntity).length === 0 && entityErrors(usEntity).length === 0 && entityErrors({ id: 'us-inc', name: 'Example Inc', country: 'US' }).length === 0);
ok('an entity id is 2 to 30 lower-case letters, digits or hyphens, and never home', ['home', 'x', 'De-GmbH', 'de_gmbh', 'a'.repeat(31), ''].every((id) => entityErrors({ ...deEntity, id }).length === 1) && entityErrors({ ...deEntity, id: 'a1' }).length === 0);
ok('an entity needs a name and an EU, UK or US country', entityErrors({ ...deEntity, name: ' ' }).join() === 'Give the entity’s name.' && entityErrors({ ...deEntity, country: 'IN' }).join() === 'Pick a country in the EU, the UK or the US.' && entityErrors({}).length === 3);
ok('a US entity region, when given, is a real state', entityErrors({ ...usEntity, region: 'XX' }).join() === 'Pick a US state.');

// ---------- taxmarkets: withholding and the label for a client ----------
ok('the home entity withholds TDS under section 194C', withholdingOf(undefined).applies === true && withholdingOf(undefined).note === 'TDS under section 194C (India)');
ok('another market entity does not withhold, and the note names it and its country', withholdingOf(deEntity).applies === false && withholdingOf(deEntity).note === 'No withholding on carrier payments by Example GmbH (Germany)' && withholdingOf(usEntity).note.endsWith('(United States)'));

const settings: TaxMarketSettings = { entities: [deEntity, usEntity], rates: [], freightTaxedStates: [], clientEntity: {} };
ok('a client label follows its entity: VAT, sales tax, else GST', taxLabelFor(settings, 'A', { country: 'DE' }) === 'VAT' && taxLabelFor(settings, 'B', { country: 'US', region: 'NJ' }) === 'Sales tax' && taxLabelFor(settings, 'C', { country: 'IN' }) === 'GST' && taxLabelFor(settings, 'D', undefined) === 'GST' && taxLabelFor(settings, 'E', {}) === 'GST');
ok('an admin override wins over the country match, including back home', taxLabelFor({ ...settings, clientEntity: { A: 'us-inc' } }, 'A', { country: 'DE' }) === 'Sales tax' && taxLabelFor({ ...settings, clientEntity: { A: 'home' } }, 'A', { country: 'DE' }) === 'GST');

// ---------- taxmarkets: heads, rows and the effective rate ----------
const taxLine = (x: Partial<MarketTaxLine>): MarketTaxLine => ({ sac: '9965', treatment: 'standard', taxableInr: 10000, ratePct: 19, taxInr: 1900, reason: 'VAT at 19%', ...x });
const invoiceTax = (lines: MarketTaxLine[], label: InvoiceTax['label'] = 'VAT'): InvoiceTax => ({
  regime: label === 'VAT' ? 'VAT' : 'SALES_TAX',
  label,
  entityId: 'de-gmbh',
  entityName: 'Example GmbH',
  supplierCountry: 'DE',
  lines,
  wording: [],
});
const std = invoiceTax([taxLine({}), taxLine({ sac: '9967', taxableInr: 4000, taxInr: 760 })]);
ok('one standard rate is the effective rate, whatever subtotal is passed', effectiveTaxPct(std, 14000) === 19 && effectiveTaxPct(std, 999999) === 19);
const mixed = invoiceTax([taxLine({}), taxLine({ treatment: 'zero-rated', taxableInr: 10000, ratePct: 0, taxInr: 0, reason: 'Zero-rated: international transport' })]);
ok('a mixed invoice shows collected tax over the subtotal', effectiveTaxPct(mixed, 20000) === 9.5 && effectiveTaxPct(mixed, 0) === 0);
const twoRates = invoiceTax([taxLine({ ratePct: 10, taxInr: 1000 }), taxLine({ sac: '9967', ratePct: 20, taxInr: 2000 })]);
ok('two standard rates blend over the subtotal, and no standard line means no rate', effectiveTaxPct(twoRates, 20000) === 15 && effectiveTaxPct(invoiceTax([taxLine({ treatment: 'reverse-charge', ratePct: 0, taxInr: 0 })]), 10000) === 0);

ok('the head names a single standard rate', marketHeads(std) === 'VAT 19%');
ok('the head names a single other treatment in words', marketHeads(invoiceTax([taxLine({ treatment: 'reverse-charge', ratePct: 0, taxInr: 0 })])) === 'VAT: reverse charge' && marketHeads(invoiceTax([taxLine({ treatment: 'not-taxed', ratePct: 0, taxInr: 0 })], 'Sales tax')) === 'Sales tax: not taxed' && marketHeads(invoiceTax([taxLine({ treatment: 'zero-rated', ratePct: 0, taxInr: 0 })])) === 'VAT: zero rated');
ok('the head says mixed when treatments differ', marketHeads(mixed) === 'VAT, mixed');
const rows = marketTaxRows(mixed, (v) => `Rs ${v}`);
ok('each tax row reads code, taxable amount and reason, with its tax', rows.length === 2 && rows[0][0] === 'Code 9965 on Rs 10000: VAT at 19%' && rows[0][1] === 1900 && rows[1][1] === 0, JSON.stringify(rows));
ok('a row with no service code drops the code, and no lines give no rows', marketTaxRows(invoiceTax([taxLine({ sac: '', reason: 'VAT at 19%' })]), (v) => `${v}`)[0][0] === 'On 10000: VAT at 19%' && marketTaxRows(invoiceTax([]), (v) => `${v}`).length === 0);

// ---------- surcharges: constants and validation ----------
ok('the extra catalogue holds the road extras and the EU carbon surcharges (#1034), never base freight, fuel or tax', ['DETENTION', 'LOADING', 'UNLOADING', 'STOP', 'TOLL', 'DOC', 'OTHER', 'ETS', 'FUELEU'].every((c) => (EXTRA_CODES as string[]).includes(c)) && !EXTRA_CODES.includes('BASE') && !EXTRA_CODES.includes('FUEL') && !EXTRA_CODES.includes('TAX'));
ok('each extra unit reads in words', EXTRA_UNIT_LABEL.shipment === 'per shipment' && EXTRA_UNIT_LABEL.hour === 'per hour past free time' && EXTRA_UNIT_LABEL.stop === 'per extra stop' && EXTRA_UNIT_LABEL.tonne === 'per tonne');
ok('the pass-through codes are the carrier charges a client contract may pass on', PASS_CODES.join() === 'FUEL,DETENTION,LOADING,UNLOADING,STOP,TOLL');
ok('the diesel-price event sits in the audit family', SURCHARGE_EVENT_FAMILY.DIESEL_PRICE_SET === 'audit');

ok('a fuel clause at its bounds saves', fuelErrors({ baseInrPerL: 1, stepInr: 0.01, pctPerStep: 0.01 }).length === 0 && fuelErrors({ baseInrPerL: 1000, stepInr: 100, pctPerStep: 50 }).length === 0);
ok('a fuel clause outside its bounds is refused field by field', fuelErrors({ baseInrPerL: 0, stepInr: 1, pctPerStep: 1 }).join() === 'The base diesel price is ₹ per litre, between 1 and 1,000.' && fuelErrors({ baseInrPerL: 90, stepInr: 0, pctPerStep: 1 }).join() === 'The step is ₹ per litre, more than 0 and at most 100.' && fuelErrors({ baseInrPerL: 90, stepInr: 1, pctPerStep: 51 }).join() === 'The percentage per step is more than 0 and at most 50.' && fuelErrors({ baseInrPerL: Number.NaN, stepInr: Number.POSITIVE_INFINITY, pctPerStep: -1 }).length === 3);

const extra = (x: Partial<ExtraCharge>): ExtraCharge => ({ code: 'TOLL', unit: 'shipment', rate: 3500, ccy: 'INR', ...x });
ok('catalogue extras save by shipment, tonne, stop and detention hour', extraErrors(extra({})).length === 0 && extraErrors(extra({ code: 'LOADING', unit: 'tonne', rate: 0 })).length === 0 && extraErrors(extra({ code: 'STOP', unit: 'stop' })).length === 0 && extraErrors(extra({ code: 'DETENTION', unit: 'hour', freeH: 0 })).length === 0 && extraErrors(extra({ code: 'DETENTION', unit: 'hour', freeH: 240 })).length === 0);
ok('base freight cannot be an extra, and a rate is 0 or more', extraErrors(extra({ code: 'BASE' })).join() === 'Base freight cannot be an extra charge.' && extraErrors(extra({ rate: -1 })).join() === 'Toll: the rate is a number of 0 or more.' && extraErrors(extra({ rate: Number.NaN })).length === 1);
ok('only detention is charged by the hour, and detention only by the hour', extraErrors(extra({ unit: 'hour' })).join() === 'Toll: only detention is charged by the hour.' && extraErrors(extra({ code: 'DETENTION', unit: 'shipment' })).join() === 'Detention is charged per hour past free time.');
ok('an unknown unit and free hours outside 0 to 240 are refused', extraErrors(extra({ unit: 'day' as ExtraCharge['unit'] })).join() === 'Toll: unknown unit.' && extraErrors(extra({ code: 'DETENTION', unit: 'hour', freeH: 241 })).join() === 'Detention: free hours are between 0 and 240.' && extraErrors(extra({ freeH: -1 })).length === 1);

// ---------- surcharges: week label and place diesel ----------
ok('the week label is the Monday in India, in words', weekLabel(mon) === '14 Dec 2026' && weekLabel(mon + 7 * D) === '21 Dec 2026');
const dieselEv = (prices: object[], actor = 'admin', recordedAt = 5, source?: string) => ({ type: 'DIESEL_PRICE_SET', actor, recordedAt, prices, ...(source === undefined ? {} : { source }) });
const place = projectPlaceDiesel([
  dieselEv([{ weekStart: mon, inrPerL: 92.5, place: 'GGN' }, { weekStart: mon, inrPerL: 93, place: 'BHW' }, { weekStart: mon, inrPerL: 91 }], 'admin', 5, 'sheet'),
  dieselEv([{ weekStart: mon, inrPerL: 94, place: 'GGN' }], 'ops', 9),
  dieselEv([{ weekStart: mon + H, inrPerL: 99, place: 'GGN' }, { weekStart: mon, inrPerL: 5000, place: 'GGN' }, { weekStart: mon, inrPerL: 90, place: '' }], 'admin', 10, 'hand'),
  { type: 'SOMETHING_ELSE', actor: 'admin', recordedAt: 11, prices: [{ weekStart: mon, inrPerL: 80, place: 'GGN' }] },
] as never);
ok('a place price is keyed by place and week, the latest entry winning', place.size === 2 && place.get(`GGN|${mon}`)?.inrPerL === 94 && place.get(`BHW|${mon}`)?.inrPerL === 93, JSON.stringify([...place]));
ok('a place entry keeps who set it and when, defaulting its source to hand', place.get(`GGN|${mon}`)?.by === 'ops' && place.get(`GGN|${mon}`)?.at === 9 && place.get(`GGN|${mon}`)?.source === 'hand' && place.get(`BHW|${mon}`)?.source === 'sheet' && place.get(`BHW|${mon}`)?.place === 'BHW');
ok('the weekly price, a bad week, a wild price and other events stay out of place prices', !place.has(`|${mon}`) && place.get(`GGN|${mon}`)?.inrPerL !== 99 && place.get(`GGN|${mon}`)?.inrPerL !== 80);
const longSource = projectPlaceDiesel([dieselEv([{ weekStart: mon, inrPerL: 92, place: 'GGN' }], 'admin', 1, 'x'.repeat(200))] as never);
ok('a place price source is kept to 120 characters', longSource.get(`GGN|${mon}`)?.source.length === 120);

// ---------- surcharges: the fuel line ----------
const clause = { baseInrPerL: 90, stepInr: 1, pctPerStep: 0.5 };
const fuelCard = { version: 3, ccy: 'INR', fuel: clause } as never;
const legAt = (t: number | undefined, planned?: number) => ({ to: 'BHW', details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: planned ?? t, act: t }] }) as never;
const prices = new Map([[mon, { weekStart: mon, inrPerL: 92.5 }]]);
const fuel = fuelLine(fuelCard, legAt(mon + 30 * H), 100000, prices);
ok('the fuel line is whole steps over the base on the pickup week price', fuel?.code === 'FUEL' && fuel.amount === 1000 && fuel.ccy === 'INR', JSON.stringify(fuel));
ok('the fuel line says its working: clause version, week, steps and base freight', !!fuel && fuel.why.includes('Fuel clause v3') && fuel.why.includes('diesel ₹92.5/L in the week of 14 Dec 2026') && fuel.why.includes('2 whole steps of ₹1 × 0.5% = 1% of base freight') && fuel.why.includes('1,00,000'), fuel?.why);
ok('one step reads in the singular, and at or below the base the line is nil with the reason', fuelLine(fuelCard, legAt(mon + H), 100000, new Map([[mon, { weekStart: mon, inrPerL: 91 }]]))?.why.includes('1 whole step of') === true && fuelLine(fuelCard, legAt(mon + H), 100000, new Map([[mon, { weekStart: mon, inrPerL: 90 }]]))?.amount === 0 && fuelLine(fuelCard, legAt(mon + H), 100000, new Map([[mon, { weekStart: mon, inrPerL: 85 }]]))?.why.includes('(no surcharge at or below the base; no credit)') === true);
ok('the planned pickup stands in when there is no actual time yet', fuelLine(fuelCard, legAt(undefined, mon + 2 * H), 100000, prices)?.amount === 1000);
ok('no clause, no pickup time or no price for the week means no fuel line yet', fuelLine({ version: 3, ccy: 'INR' } as never, legAt(mon), 100000, prices) === null && fuelLine(fuelCard, { to: 'BHW', details: {}, milestones: [] } as never, 100000, prices) === null && fuelLine(fuelCard, legAt(mon + 7 * D), 100000, prices) === null);

// ---------- surcharges: catalogue extras for one leg ----------
const card = {
  version: 2,
  ccy: 'INR',
  extras: [
    { code: 'DETENTION', unit: 'hour', rate: 500, ccy: 'INR', freeH: 4 },
    { code: 'STOP', unit: 'stop', rate: 2000, ccy: 'INR' },
    { code: 'TOLL', unit: 'shipment', rate: 3500, ccy: 'INR' },
    { code: 'LOADING', unit: 'tonne', rate: 1000, ccy: 'INR' },
  ],
} as never;
const shipment = { id: 's1', plan: { weightKg: 2500 } } as never;
const leg = { to: 'BHW', details: { stops: 3.9 }, milestones: [] } as never;
const gates = new Map([['s1', { site: 'BHW', arrivedAt: 0, releasedAt: 6.5 * H, siteFreeH: 2 }]]);
const extras = extrasFor(card, shipment, leg, gates);
const byCode = (code: string) => extras.expected.find((x) => x.code === code);
ok('extras come out in catalogue order, nothing missing when the evidence is in', extras.expected.map((x) => x.code).join() === 'DETENTION,STOP,TOLL,LOADING' && extras.missing.length === 0, JSON.stringify(extras));
ok('detention is started hours past the card free time', byCode('DETENTION')?.amount === 1500 && !!byCode('DETENTION')?.why.includes('on site 6.5 h') && !!byCode('DETENTION')?.why.includes('4 h free → 3 chargeable h'), byCode('DETENTION')?.why);
ok('extra stops are whole stops after the first', byCode('STOP')?.amount === 4000 && !!byCode('STOP')?.why.includes('3 stops on the leg, 2 after the first'), byCode('STOP')?.why);
ok('a per-shipment extra is its rate, and a per-tonne extra scales with weight', byCode('TOLL')?.amount === 3500 && byCode('LOADING')?.amount === 2500 && !!byCode('LOADING')?.why.includes('× 2.5 t'), byCode('LOADING')?.why);
ok('every extra names the contract version, charge and unit', extras.expected.every((x) => x.why.startsWith('Contract extra v2:')) && !!byCode('TOLL')?.why.includes('per shipment'));

const noEvidence = extrasFor(card, shipment, { to: 'BHW', details: {}, milestones: [] } as never, undefined);
ok('stops and detention without evidence are missing, the rest still expected', noEvidence.missing.join() === 'DETENTION,STOP' && noEvidence.expected.map((x) => x.code).join() === 'TOLL,LOADING');
ok('a stop count under one, a gate at another site and no release are all missing evidence', extrasFor(card, shipment, { to: 'BHW', details: { stops: 0 }, milestones: [] } as never, gates).missing.includes('STOP') && extrasFor(card, shipment, leg, new Map([['s1', { site: 'GGN', arrivedAt: 0, releasedAt: 9 * H }]])).missing.includes('DETENTION') && extrasFor(card, shipment, leg, new Map([['s1', { site: 'BHW', arrivedAt: 0 }]])).missing.includes('DETENTION'));
const oneStop = extrasFor(card, shipment, { to: 'BHW', details: { stops: 1 }, milestones: [] } as never, gates);
ok('a single stop and detention inside free time are expected at nil, not missing', oneStop.expected.find((x) => x.code === 'STOP')?.amount === 0 && extrasFor(card, shipment, leg, new Map([['s1', { site: 'BHW', arrivedAt: 0, releasedAt: 3 * H }]])).expected.find((x) => x.code === 'DETENTION')?.amount === 0);
const siteFree = extrasFor({ version: 2, ccy: 'INR', extras: [{ code: 'DETENTION', unit: 'hour', rate: 500, ccy: 'INR' }] } as never, shipment, leg, new Map([['s1', { site: 'BHW', arrivedAt: 0, releasedAt: 3.2 * H, siteFreeH: 2 }]]));
ok('with no card free time the site free time applies, in started hours', siteFree.expected[0].amount === 1000 && siteFree.expected[0].why.includes('2 h free (the site’s free time) → 2 chargeable h'), siteFree.expected[0].why);
const tonne = extrasFor({ version: 2, ccy: 'INR', extras: [{ code: 'LOADING', unit: 'tonne', rate: 333, ccy: 'INR' }] } as never, { id: 's1', plan: { weightKg: 1234 } } as never, leg, undefined);
ok('a per-tonne extra rounds to paise', tonne.expected[0].amount === 410.92, JSON.stringify(tonne));
ok('a card with no catalogue expects and misses nothing', extrasFor({ version: 2, ccy: 'INR' } as never, shipment, leg, gates).expected.length === 0 && extrasFor({ version: 2, ccy: 'INR', extras: [] } as never, shipment, leg, gates).missing.length === 0);

done();
