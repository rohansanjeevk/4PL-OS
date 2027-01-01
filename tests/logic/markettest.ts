// Market rate benchmarks (#398): unit matching (mode, basis, box and truck type), per tonne as an estimate, trend
// indices applied to a contract rate, out-of-date figures, the above-market flag, tender and invoice gaps, the sheet
// reader, and that market figures never reach a client.
import { ok, done } from './_ok';
import { benchmark, cardMatch, projectIndex, sameTruck, truckTonnes, type IndexEntry } from '../../src/kernel/spend';
import { aboveMarket, bidGap, cardMarket, DEFAULT_MARKET, invoiceMarketNotes, isStale, logMarket, marketFigures, marketRef, marketSeries, projectMarketSettings, sampleMarketRows, trendFor, unitFromText } from '../../src/kernel/market';
import { guessMapping, toRecords } from '../../src/kernel/sheets';
import { PORTAL_EVENT_TYPES } from '../../src/kernel/portal';
import { ADMIN_ONLY } from '../../src/kernel/roles';
import { sources } from '../../src/kernel/sources';

const marketProviders = await sources.market.load(); // on demand, so the first screen does not carry it (#2123)
import { SOURCE_MAP } from '../../src/kernel/sourcemap';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { readMarket } from '../../src/kernel/sheetreads';

const D = 864e5;
const now = Date.UTC(2026, 11, 19);
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_s', shipmentId: '_s', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'ana', ...x }) as any;
const card = (party: string, x: any) => ({ id: `rc:${party}:${x.from ?? 'INNSA'}:${x.to ?? 'BHW'}`, version: 1, partyId: party, from: 'INNSA', to: 'BHW', mode: 'road', basis: 'trip', ccy: 'INR', charges: [], validFrom: now - 200 * D, validTo: now + 100 * D, publishedBy: 'u', publishedAt: 0, history: [], ...x }) as any;
const fig = (x: Partial<IndexEntry>): IndexEntry => {
  const e = { ref: '', source: 'Road index', indexLane: '', from: 'INNSA', to: 'BHW', value: 40000, ccy: 'INR', unit: 'trip', asOf: now - 3 * D, ...x } as IndexEntry;
  return { ...e, ref: x.ref ?? marketRef(e) };
};

// ---------- truck types and unit matching ----------
ok('truck names written differently are the same truck', sameTruck('32 ft MXL (15 t)', '32ft multi axle') && sameTruck("32' MXL closed", '32 ft MXL') && !sameTruck('32 ft SXL', '32 ft MXL') && !sameTruck('20 ft SXL', '32 ft SXL') && !sameTruck('32 ft MXL open', '32 ft MXL closed'));
ok('a truck’s payload comes from its name, else the usual one for its size', truckTonnes('32 ft MXL (15 t)') === 15 && truckTonnes('32ft MXL') === 15 && truckTonnes('Tata 407 (2.5 t)') === 2.5 && truckTonnes('van') === null);
const roadAny = card('VRL', { base: { '*': 42000 } });
const roadTyped = card('GATI', { base: { '32 ft MXL (15 t)': 45000, '20 ft SXL (7 t)': 24000 } });
const air = card('AI', { mode: 'air', basis: 'kg', ccy: 'USD', base: { '*': 3.2 } });
const ocean = card('MSK', { mode: 'ocean', basis: 'container', ccy: 'USD', base: { '20GP': 1200, '40HC': 2100 } });
ok('a per-kg figure never meets a per-trip road card (the #206 bug)', cardMatch({ unit: 'kg' }, roadAny) === null && cardMatch({ unit: 'kg' }, air)?.rate === 3.2);
ok('a container figure meets only container cards, by box size', cardMatch({ unit: '40ft container' }, ocean)?.key === '40HC' && cardMatch({ unit: '20ft container' }, ocean)?.rate === 1200 && cardMatch({ unit: '40ft container' }, roadAny) === null);
ok('a trip figure for a truck type meets the card’s rate for that truck', cardMatch({ unit: 'trip', truck: '32ft MXL' }, roadTyped)?.rate === 45000 && cardMatch({ unit: 'trip', truck: '20 ft single axle' }, roadTyped)?.rate === 24000);
ok('a card with one rate for any truck counts and says so', cardMatch({ unit: 'trip', truck: '32ft MXL' }, roadAny)?.anyTruck === true && cardMatch({ unit: 'trip' }, roadAny)?.anyTruck === false);
ok('a truck type the card has no rate for is not compared', cardMatch({ unit: 'trip', truck: '40 ft trailer' }, roadTyped) === null);
const perT = cardMatch({ unit: 'tonne', truck: '32ft MXL' }, roadTyped);
ok('a per-tonne figure meets a trip rate only as an estimate over a full load', perT?.rate === 3000 && /full 15 t load/.test(perT?.estimate ?? ''));
ok('a trend index has no rate to compare', cardMatch({ unit: 'index' }, roadAny) === null);

// ---------- history, settings, staleness ----------
const f1 = fig({ value: 38000, asOf: now - 60 * D, truck: '32 ft MXL' });
const f2 = fig({ value: 40000, asOf: now - 3 * D, truck: '32ft MXL' });
const f2again = fig({ value: 40500, asOf: now - 3 * D, truck: '32 ft multi axle' });
const old = fig({ source: 'Old index', value: 30000, asOf: now - 45 * D });
const evs = [f1, f2, f2again, old].map((entry) => E({ type: 'MARKET_INDEX_ENTERED', entry }));
const all = projectIndex(evs);
ok('every dated figure is kept; the same source, lane, truck and day replaces it', all.length === 3 && all.find((x) => x.asOf === now - 3 * D)!.value === 40500);
const imp = projectIndex([E({ type: 'MARKET_FIGURES_IMPORTED', label: 'x', entries: [fig({ asOf: now - D }), fig({ from: '*', to: 'BHW' }), fig({ value: 0, asOf: now - 2 * D })] })]);
ok('an import keeps its good figures and drops bad ones (a * lane only for a trend index)', imp.length === 1);
ok('settings default to 10% and 30 days, an admin changes them, nonsense is ignored', (() => {
  const d = projectMarketSettings([]);
  const s = projectMarketSettings([E({ type: 'MARKET_SETTINGS_SET', settings: { marginPct: 5, staleDays: 14 } }), E({ type: 'MARKET_SETTINGS_SET', settings: { marginPct: -1, staleDays: 0 } })]);
  return d.marginPct === 10 && d.staleDays === 30 && s.marginPct === 5 && s.staleDays === 14 && s.by === 'ana';
})());
ok('changing the settings needs an admin; entering figures does not', ADMIN_ONLY.has('MARKET_SETTINGS_SET') && !ADMIN_ONLY.has('MARKET_INDEX_ENTERED') && !ADMIN_ONLY.has('MARKET_FIGURES_IMPORTED'));
const figs = marketFigures(marketProviders, { events: evs, now });
const series = marketSeries(figs, now, DEFAULT_MARKET);
const s32 = series.find((s) => s.source === 'Road index')!;
ok('figures come through the sources seam, grouped per source and lane, oldest first', marketProviders.includes(logMarket) && series.length === 2 && s32.points.length === 2 && s32.latest.value === 40500 && s32.points[0].value === 38000);
ok('a figure older than the limit is out of date', isStale(old, now, DEFAULT_MARKET) && !isStale(f2, now, DEFAULT_MARKET) && series.find((s) => s.source === 'Old index')!.stale && !isStale(old, now, { marginPct: 10, staleDays: 60 }));

// ---------- the card beside the market, and the flag ----------
const cm = cardMarket(roadTyped, series, now, DEFAULT_MARKET);
ok('the rate card shows the latest figure for its truck and the gap', cm.length === 1 && Math.abs(cm[0].diffPct - (45000 / 40500 - 1)) < 1e-9 && !cm[0].stale);
const pricey = card('TCI', { base: { '*': 46000 } });
const cheap = card('SAFE', { base: { '*': 41000 } });
const expired = card('XPR', { base: { '*': 60000 }, validTo: now - D });
const fl = aboveMarket(series, [roadTyped, pricey, cheap, expired], now, DEFAULT_MARKET);
ok('a carrier more than the margin above an up-to-date figure is flagged, with the figure used', fl.flags.length === 2 && fl.flags.every((f) => f.figure.value === 40500) && fl.flags.some((f) => f.carrier === 'TCI') && fl.flags.some((f) => f.carrier === 'GATI'));
ok('a flag on a card with one rate for any truck says so', fl.flags.find((f) => f.carrier === 'TCI')!.anyTruck === true && !fl.flags.find((f) => f.carrier === 'GATI')!.anyTruck);
ok('a carrier within the margin, or on a card no longer valid, is not flagged', !fl.flags.some((f) => f.carrier === 'SAFE' || f.carrier === 'XPR'));
ok('an out-of-date figure is not used for the flag', fl.staleSkipped.length === 1 && fl.staleSkipped[0].source === 'Old index' && !fl.flags.some((f) => f.figure.source === 'Old index'));
ok('a wider margin clears the flag', aboveMarket(series, [roadTyped, pricey], now, { marginPct: 15, staleDays: 30 }).flags.length === 0);
const tonneSeries = marketSeries([{ ...fig({ unit: 'tonne', value: 2000, truck: '32ft MXL' }), by: 'a', at: 0 }], now, DEFAULT_MARKET);
ok('a per-tonne estimate is shown but never flagged', cardMarket(roadTyped, tonneSeries, now, DEFAULT_MARKET)[0]?.estimate != null && aboveMarket(tonneSeries, [roadTyped], now, DEFAULT_MARKET).flags.length === 0);
ok('benchmark stays the one comparison and converts currency', Math.abs(benchmark([{ ...fig({ unit: '40ft container', value: 2000, ccy: 'USD' }), by: 'a', at: 0 }], [ocean])[0].contracts[0].diffPct - 0.05) < 1e-9);

// ---------- trend indices ----------
const ix = (v: number, at: number) => ({ ...fig({ source: 'Road freight index', unit: 'index', value: v, from: '*', to: '*', mode: 'road', asOf: at, basePeriod: 'Apr 2023 = 100' }), by: 'a', at: 0 });
const tseries = marketSeries([ix(100, now - 210 * D), ix(104, now - 120 * D), ix(110, now - 5 * D)], now, DEFAULT_MARKET);
const tr = trendFor(roadAny, tseries, now, DEFAULT_MARKET);
ok('a trend index is applied from the card’s start to now, with its assumption', tr.length === 1 && Math.abs(tr[0].factor! - 1.1) < 1e-9 && Math.abs(tr[0].rates[0].atMarket - 46200) < 1e-6 && /Assumes the rate moves with Road freight index/.test(tr[0].assumption));
ok('a trend index for road does not touch an air card', trendFor(air, tseries, now, DEFAULT_MARKET).length === 0);
const late = card('NEW', { base: { '*': 40000 }, validFrom: now - 300 * D });
ok('no estimate when the index has no figure on or before the card started', trendFor(late, tseries, now, DEFAULT_MARKET)[0].missing != null && trendFor(late, tseries, now, DEFAULT_MARKET)[0].rates.length === 0);
ok('a trend estimate is never used for the flag', aboveMarket(tseries, [roadAny], now, DEFAULT_MARKET).flags.length === 0);
ok('a trend with an out-of-date latest figure is marked', trendFor(roadAny, marketSeries([ix(100, now - 210 * D), ix(120, now - 40 * D)], now, DEFAULT_MARKET), now, DEFAULT_MARKET)[0].stale);

// ---------- tenders and freight audit ----------
const g = bidGap({ from: 'INNSA', to: 'BHW', basis: 'trip', equipment: '*' }, { rate: 44550, ccy: 'INR' }, series, now, DEFAULT_MARKET);
ok('each bid shows its gap to the latest market figure', !!g && Math.abs(g.diffPct - 0.1) < 1e-9 && !g.stale);
ok('a bid on a lane with no figure has no gap', bidGap({ from: 'INNSA', to: 'NLRTM', basis: 'container', equipment: '40HC' }, { rate: 1, ccy: 'USD' }, series, now, DEFAULT_MARKET) === null);
const ship = { id: 'S1', plan: { weightKg: 9000 }, legs: [{ seq: 1, mode: 'road', from: 'INNSA', to: 'BHW', details: { equipment: '32 ft MXL (15 t)' } }] } as any;
const load = { shipmentId: 'S1', equipment: { mode: 'road', type: '32 ft MXL (15 t)', count: 1 } } as any;
const inv = (amount: number, date = now - D) => ({ id: 'I', ccy: 'INR', date, matches: [{ n: 1, code: 'BASE', amount, shipmentId: 'S1', legSeq: 1, status: 'ok' }, { n: 2, code: 'FUEL', amount: 99999, shipmentId: 'S1', legSeq: 1, status: 'ok' }] }) as any;
const notes = invoiceMarketNotes(inv(50000), new Map([['S1', ship]]), new Map([['S1', load]]), series, DEFAULT_MARKET);
ok('base freight billed well above the market is noted, other charges are not', notes.length === 1 && notes[0].n === 1 && Math.abs(notes[0].marketTotal - 40500) < 1e-9);
ok('within the margin there is no note', invoiceMarketNotes(inv(42000), new Map([['S1', ship]]), new Map([['S1', load]]), series, DEFAULT_MARKET).length === 0);
ok('the figure on the invoice date is used, and not when out of date by then', invoiceMarketNotes(inv(50000, now - 40 * D), new Map([['S1', ship]]), new Map([['S1', load]]), series, DEFAULT_MARKET)[0]?.figure.asOf === now - 45 * D && invoiceMarketNotes(inv(50000, now - 100 * D), new Map([['S1', ship]]), new Map([['S1', load]]), series, DEFAULT_MARKET).length === 0);

// ---------- from a sheet ----------
ok('units read the way people write them', unitFromText('per FEU') === '40ft container' && unitFromText('20ft') === '20ft container' && unitFromText('Truck') === 'trip' && unitFromText('MT') === 'tonne' && unitFromText('per kg') === 'kg' && unitFromText('Index') === 'index' && unitFromText('pallet') === undefined);
const rows = [
  ['Index name', 'From', 'To', 'Per', 'Vehicle type', 'Rate', 'Currency', 'As of', 'Base period', 'Mode'],
  ['Road index', 'INNSA', 'BHW', 'trip', '32 ft MXL', '40,000', 'INR', '2026-12-15', ''],
  ['Road index', 'INNSA', 'BHW', 'trip', '32ft MXL', '41000', 'INR', '2026-12-15', ''],
  ['TCI road index', '*', '*', 'index', '', '112.4', '', '2026-12-01', 'Apr 2023 = 100', 'road'],
  ['Bad', 'Nowhere', 'BHW', 'trip', '', '-3', 'GBP', 'soon', ''],
  ['Air', 'INNSA', 'BHW', 'kg', '32 ft MXL', '3', 'USD', '2026-12-15', ''],
  ['No mode', '*', '*', 'index', '', '100', '', '2026-12-01', ''],
];
const m = guessMapping(toRecords(rows).headers, 'market');
const r = readMarket(rows, m);
ok('the columns are guessed from common names', m.source === 'Index name' && m.unit === 'Per' && m.truck === 'Vehicle type' && m.value === 'Rate' && m.date === 'As of' && m.basePeriod === 'Base period');
ok('a sheet gives road trip figures by truck type and a trend index for every lane', r.entries.length === 2 && r.entries.some((e) => e.unit === 'trip' && e.truck === '32 ft MXL' && e.value === 40000 && e.via === 'sheet') && r.entries.some((e) => e.unit === 'index' && e.from === '*' && e.basePeriod === 'Apr 2023 = 100'));
ok('problems are listed by row: a repeated figure, unknown place, bad value, currency and date, a truck on a per-kg figure', r.errors.some((e) => e.row === 3 && /second figure/.test(e.msg)) && ['unknown place', 'not a number above zero', 'GBP', 'unreadable date'].every((w) => r.errors.some((e) => e.row === 5 && e.msg.includes(w))) && r.errors.some((e) => e.row === 6 && /truck type goes with/.test(e.msg)) && r.errors.some((e) => e.row === 7 && /needs its mode/.test(e.msg)));
const sheetFig = r.entries.find((e) => e.unit === 'trip')!;
ok('a sheet date is the day as written, the same ref as typing it in', sheetFig.asOf === Date.UTC(2026, 11, 15) && sheetFig.ref === marketRef({ ...sheetFig, asOf: Date.parse('2026-12-15T00:00:00Z'), truck: '32ft MXL' }));
const sample = readMarket(sampleMarketRows([roadAny, ocean, air], now, 3), guessMapping(sampleMarketRows([], now)[0], 'market'));
ok('practice rows read back cleanly and say they are simulated', sample.errors.length === 0 && sample.entries.length > 10 && sample.entries.every((e) => /simulated/.test(e.source)));

// ---------- internal only ----------
ok('market figures never reach the client portal', !PORTAL_EVENT_TYPES.some((x) => x.startsWith('MARKET_')));
ok('the source map and the definitions name it', SOURCE_MAP.some((x) => x.area === 'Market rates' && x.seam.includes('sources.market.load')) && ['marketIndex', 'marketGap', 'marketTrend', 'aboveMarket'].every((x) => x in OTHER_DEFINITIONS));
done();
