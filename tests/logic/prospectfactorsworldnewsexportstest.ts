// Direct checks for the stable prospect, factors and worldnews exports the worked-example tests do not import
// (#1140): mode/place/reference keys, the shipment-export reader, finding labels, mode inference and the report
// headline; outcome definitions, size/lead bands and effect/range words; and the news event family, day/domain
// helpers, disruptive codes and words, signal ranking, impact labels and set-aside stories. No network.
import { ok, done } from './_ok';
import {
  FINDING_LABEL,
  PROSPECT_FIELDS,
  headline,
  inferMode,
  modeOf,
  placeKey,
  readProspectShipments,
  refKey,
  type Finding,
  type FindingKind,
  type ProspectFile,
  type ProspectLeg,
  type ProspectLine,
  type ProspectRate,
  type ProspectRead,
  type ProspectReport,
  type Query,
  type Unchecked,
} from '../../src/kernel/prospect';
import {
  LEAD_BANDS,
  OUTCOME,
  OUTCOMES,
  SIZE_BANDS,
  effectWords,
  leadBand,
  rangeWords,
  sizeBand,
  type FactorFit,
  type FactorResult,
  type FitOpts,
  type LeftOut,
  type LevelEffect,
  type OutcomeId,
} from '../../src/kernel/factors';
import {
  DISRUPTION_WORDS,
  DISRUPTIVE_CODES,
  IMPACT_LABEL,
  NEWS_AGG,
  NEWS_EVENT_FAMILY,
  dayOf,
  domainOf,
  rankSignals,
  setAside,
  type NewsEvent,
  type NewsImpact,
  type NewsKind,
  type NewsLead,
  type NewsSignal,
  type NewsState,
  type NewsTriage,
  type PartyTone,
  type ScanPlan,
  type ScanPolicy,
  type Spike,
  type Story,
  type TeamNetwork,
  type WatchName,
  type WatchPlace,
} from '../../src/kernel/worldnews';
import { guessMapping } from '../../src/kernel/sheets';

const D = 86_400_000;

// ---------- prospect: mode, place and reference keys ----------
ok('mode words read as ocean, air, road or warehouse', modeOf('Ocean FCL') === 'ocean' && modeOf('sea freight') === 'ocean' && modeOf('Air') === 'air' && modeOf('FTL truck') === 'road' && modeOf('surface') === 'road' && modeOf('warehouse storage') === 'warehouse');
ok('a blank or unknown mode is left undefined, not guessed', modeOf('') === undefined && modeOf('  ') === undefined && modeOf('rail') === undefined && modeOf('pipeline') === undefined);
ok('a known place keys to the OS place, however it is written', placeKey('Nhava Sheva') === 'INNSA' && placeKey('JNPT') === 'INNSA' && placeKey('Pune') === 'PNQ');
ok('an unknown place keys to its own cleaned name', placeKey('Zxqville Port!') === 'x:zxqvilleport' && placeKey('North  Yard-9') === 'x:northyard9');
ok('a shipment reference compares without spaces, dashes or case', refKey(' ab-12 cd ') === 'AB12CD' && refKey('kr100') === refKey('KR-100') && refKey('KR/1') === 'KR/1');

// ---------- prospect: the shipment export reader ----------
const shipHead = ['Reference', 'Carrier', 'Origin', 'Destination', 'Mode', 'Equipment', 'Containers', 'Weight kg', 'Picked up', 'Discharged', 'Gate out', 'Delivered', 'Proof of delivery'];
const shipMap = guessMapping(shipHead, PROSPECT_FIELDS.shipments.fields);
const legs: ProspectRead<ProspectLeg> = readProspectShipments(
  [
    shipHead,
    ['CONT-1', 'Sea Line', 'Shanghai', 'Nhava Sheva', 'ocean', '40HC', '2', '12,500', '01-12-2026', '05-12-2026', '07-12-2026', '09-12-2026', 'yes'],
    ['LR-2', 'Road Co', 'Pune', 'Chakan', 'road', '32 ft MXL', '1', '8000', '02-12-2026 10:30', '', '', '', 'no'],
    ['', '', 'Pune', 'Chakan', 'road', '', '', '', '', '', '', '', ''],
    ['LR-4', 'Road Co', 'Pune', 'Chakan', 'road', '', '-1', 'heavy', 'not a date', '', '', '', ''],
  ],
  shipMap,
);
ok('a shipment row reads its reference, carrier, lane, mode, count and weight', legs.items.length === 2 && legs.items[0].ref === 'CONT-1' && legs.items[0].carrier === 'Sea Line' && legs.items[0].mode === 'ocean' && legs.items[0].count === 2 && legs.items[0].weightKg === 12500, JSON.stringify(legs.errors));
ok('a date-only stay end is the end of that day, so a stay is never overstated', legs.items[0].gateOut! - legs.items[0].discharged! === 3 * D - 60_000 && legs.items[0].delivered! - legs.items[0].discharged! === 5 * D - 60_000);
ok('proof of delivery reads yes and no, and a timed pickup keeps its time', legs.items[0].pod === true && legs.items[1].pod === false && new Date(legs.items[1].pickup! + 5.5 * 36e5).getUTCHours() === 10 && new Date(legs.items[1].pickup! + 5.5 * 36e5).getUTCMinutes() === 30);
ok('a row with no reference or carrier is refused with both reasons', legs.errors.some((e) => e.row === 4 && /no shipment reference/.test(e.msg)) && legs.errors.some((e) => e.row === 4 && /no carrier/.test(e.msg)), JSON.stringify(legs.errors));
ok('a negative count, a non-number weight and an unreadable date are refused', legs.errors.filter((e) => e.row === 5).length === 3 && legs.rows === 4, JSON.stringify(legs.errors));
const noCols = readProspectShipments([shipHead, ['CONT-1', 'Sea Line']], {});
ok('missing required columns refuse the whole shipment file', noCols.items.length === 0 && noCols.errors.length === 1 && /Missing columns:/.test(noCols.errors[0].msg) && noCols.rows === 1);

// ---------- prospect: finding labels, inferred mode, headline ----------
const kinds: FindingKind[] = ['duplicate', 'rate', 'surcharge', 'nobasis', 'time', 'gst', 'arithmetic'];
ok('every finding kind has its own plain label', kinds.every((k) => FINDING_LABEL[k].length > 0) && new Set(kinds.map((k) => FINDING_LABEL[k])).size === kinds.length && FINDING_LABEL.duplicate === 'Billed twice' && FINDING_LABEL.gst === 'GST errors');
ok('a stated mode always wins over equipment and unit', inferMode('air', '40HC', 'pallet-day') === 'air' && inferMode('road', undefined, 'kg') === 'road');
ok('container equipment and LCL infer ocean', inferMode(undefined, "40' HC") === 'ocean' && inferMode(undefined, '20GP') === 'ocean' && inferMode(undefined, 'LCL') === 'ocean');
ok('a per-kg unit infers air and a pallet-day infers warehouse', inferMode(undefined, undefined, 'kg') === 'air' && inferMode(undefined, undefined, 'pallet-day') === 'warehouse');
ok('anything else infers road', inferMode(undefined) === 'road' && inferMode(undefined, '32 ft MXL', 'trip') === 'road' && inferMode(undefined, undefined, 'container') === 'road');

const file: ProspectFile = 'shipments';
const line: ProspectLine = { row: 2, invoice: 'S1', carrier: 'Sea Line', date: 0, ref: 'CONT-1', origin: 'Shanghai', destination: 'Nhava Sheva', charge: 'Ocean freight', code: 'BASE', amount: 1700, ccy: 'USD' };
const rate: ProspectRate = { row: 2, carrier: 'Sea Line', origin: 'Shanghai', destination: 'Nhava Sheva', code: 'BASE', per: 'container', rate: 1700, equipment: '40HC', ccy: 'USD' };
const finding: Finding = { id: 'f1', kind: 'duplicate', basis: 'contract', carrier: 'Sea Line', invoice: 'S1', date: 0, ref: 'CONT-1', row: 2, charge: 'Ocean freight', ccy: 'USD', billed: 1700, recoverable: 1700, recoverableInr: 12345, evidence: 'billed twice' };
const query: Query = { id: 'q1', kind: 'near-duplicate', carrier: 'Sea Line', invoice: 'S2', date: 0, ref: 'CONT-1', row: 3, ccy: 'USD', amount: 1700, amountInr: 12345, why: 'looks like S1' };
const unchecked: Unchecked = { row: 4, carrier: 'Sea Line', invoice: 'S3', ref: 'CONT-2', charge: 'Loading', ccy: 'INR', amount: 100, amountInr: 100, reason: 'no rate' };
const report: ProspectReport = {
  simulated: true, files: ['invoices.csv'], generatedAt: 0, period: null,
  counts: { invoices: 1, lines: 1, carriers: 1, shipments: 1, cards: 1 },
  billedInr: 100000, checkedInr: 99900, uncheckedInr: unchecked.amountInr,
  recoverableInr: 12345, recoverableRateSheetInr: 0,
  byKind: [{ kind: finding.kind, label: FINDING_LABEL[finding.kind], n: 1, inr: finding.recoverableInr }],
  findings: [finding], queries: [query], queriesInr: query.amountInr, unchecked: [unchecked], uncheckedByReason: [],
  lineErrors: { k: 1, n: 1, range: [0, 1], text: '1 of 1' }, byCarrier: [], assumptions: [], coverage: [],
};
ok('the headline states recoverable against billed, in rupees', headline(report) === '₹12,345 recoverable on ₹1,00,000 billed' && file === 'shipments' && line.amount === rate.rate, headline(report));

// ---------- factors: outcomes ----------
const ids: OutcomeId[] = ['onTime', 'transit', 'cost'];
ok('the three outcomes come in on-time, transit, cost order', OUTCOMES.map((o) => o.id).join() === ids.join() && ids.every((id) => OUTCOME[id].id === id));
ok('only cost is internal, and each outcome says which way is good', OUTCOME.cost.internal === true && OUTCOME.onTime.internal === undefined && OUTCOME.transit.internal === undefined && OUTCOME.onTime.better === 'high' && OUTCOME.transit.better === 'low' && OUTCOME.cost.better === 'low');
ok('a missing outcome value says what is missing', OUTCOME.onTime.missing === '' && OUTCOME.transit.missing === 'no actual time on the first leg' && OUTCOME.cost.missing === 'no rate applies');
ok('on-time differences read in points, transit in hours or days, cost in rupees', OUTCOME.onTime.amount(0.042) === '4.2 points' && OUTCOME.onTime.amount(-0.18) === '18 points' && OUTCOME.transit.amount(5.26) === '5.3 h' && OUTCOME.transit.amount(72) === '3.0 days' && OUTCOME.cost.amount(-123456) === '₹1,23,456');
ok('outcome values read the row, leaving a missing cost out', OUTCOME.onTime.value({ onTime: true } as never) === 1 && OUTCOME.onTime.value({ onTime: false } as never) === 0 && OUTCOME.cost.value({ costInr: 2400 } as never) === 2400 && OUTCOME.cost.value({ costInr: null } as never) === null);
ok('transit is delivery minus the first actual step, or null without either', OUTCOME.transit.value({ s: { actualDelivery: 50 * 36e5, legs: [{ milestones: [{ act: 2 * 36e5 }, { act: 9 * 36e5 }] }] } } as never) === 48 && OUTCOME.transit.value({ s: { legs: [] } } as never) === null);

// ---------- factors: bands ----------
ok('size bands break at 1, 5 and 15 tonnes', [0, 999, 1000, 4999, 5000, 14999, 15000, 40000].map(sizeBand).join() === '0,0,1,1,2,2,3,3');
ok('lead bands break at 2, 7 and 14 days', [0, 1.99, 2, 6.9, 7, 13.9, 14, 30].map(leadBand).join() === '0,0,1,1,2,2,3,3');
ok('each band index has its label', SIZE_BANDS.length === 4 && LEAD_BANDS.length === 4 && SIZE_BANDS[sizeBand(5000)] === '5 to 15 t' && LEAD_BANDS[leadBand(7)] === '7 to 14 days');

// ---------- factors: effect and range words ----------
const level = (over: Partial<LevelEffect>): LevelEffect => ({ key: 'x', label: 'X', n: 10, effect: 0, ...over });
ok('an on-time effect reads more or less often than its comparison', effectWords(OUTCOME.onTime, level({ effect: 0.18, vs: 'Nhava Sheva' })) === 'on time 18 points more often than Nhava Sheva' && effectWords(OUTCOME.onTime, level({ effect: -0.042, vs: 'Nhava Sheva' })) === 'on time 4.2 points less often than Nhava Sheva');
ok('a transit effect reads longer or shorter, a cost effect more or less per shipment', effectWords(OUTCOME.transit, level({ effect: 72, vs: 'Pune' })) === '3.0 days longer in transit than Pune' && effectWords(OUTCOME.cost, level({ effect: -2400, vs: 'Pune' })) === '₹2,400 less per shipment than Pune');
ok('an effect with no comparison named falls back to the most common value', effectWords(OUTCOME.onTime, level({ effect: 0.1 })) === 'on time 10 points more often than the most common value');
ok('an unestimable effect says why, never a number', effectWords(OUTCOME.cost, level({ effect: null, apartFrom: 'Carrier' })) === 'cannot be told apart from carrier' && effectWords(OUTCOME.cost, level({ effect: null })) === 'no comparison possible');
ok('ranges read in the outcome unit, and no range reads as nothing', rangeWords(OUTCOME.onTime, level({ lo: -0.042, hi: 0.18 })) === '-4.2 to 18.0 points' && rangeWords(OUTCOME.transit, level({ lo: 1.26, hi: 5.24 })) === '1.3 to 5.2 h' && rangeWords(OUTCOME.cost, level({ lo: -2400, hi: 123456 })) === '₹-2,400 to ₹1,23,456' && rangeWords(OUTCOME.cost, level({ lo: 1 })) === '' && rangeWords(OUTCOME.cost, level({})) === '');

const leftOut: LeftOut = { name: 'Mode', reason: 'cannot be told apart from carrier' };
const result: FactorResult = { id: 'carrier', name: 'Carrier', share: 0.2, levels: [level({ effect: 0.1 })], strongest: level({ effect: 0.1 }), clear: false };
const fit: FactorFit = { outcome: OUTCOME.onTime, n: 100, missing: 2, mean: 0.8, r2: 0.3, p: 5, factors: [result], leftOut: [leftOut] };
const opts: FitOpts = { minN: 5 };
ok('a fit carries its outcome, counts and left-out factors', fit.outcome.id === 'onTime' && fit.factors[0].id === 'carrier' && fit.leftOut[0].name === 'Mode' && opts.minN === 5);

// ---------- worldnews: family, day and domain ----------
const eventTypes: NewsEvent['type'][] = ['NEWS_SCAN', 'NEWS_SIGNAL', 'NEWS_ATTENTION', 'NEWS_STORY_REVIEWED', 'NEWS_TRIAGED'];
ok('every news event sits in the radar family', eventTypes.every((t) => NEWS_EVENT_FAMILY[t] === 'radar') && Object.keys(NEWS_EVENT_FAMILY).length === eventTypes.length && NEWS_AGG === '_news');
ok('dayOf is the UTC calendar day', dayOf(Date.UTC(2026, 11, 19, 23, 59)) === '2026-12-19' && dayOf(Date.UTC(2026, 11, 20, 0, 1)) === '2026-12-20');
ok('domainOf drops www, keeps a subdomain and refuses a non-address', domainOf('https://www.example.com/news/port-strike') === 'example.com' && domainOf('https://news.example.co.in/x') === 'news.example.co.in' && domainOf('not a url') === '' && domainOf('') === '');

// ---------- worldnews: disruptive codes and words ----------
ok('the disruptive codes are the protest, strike, blockade, riot, curfew and restriction families', Object.keys(DISRUPTIVE_CODES).length === 18 && DISRUPTIVE_CODES['14'] === 'Protest' && DISRUPTIVE_CODES['143'] === 'Strike or boycott' && DISRUPTIVE_CODES['144'] === 'Blockade or obstruction' && DISRUPTIVE_CODES['145'] === 'Violent protest or riot' && DISRUPTIVE_CODES['1724'] === 'State of emergency or curfew' && DISRUPTIVE_CODES['191'] === 'Movement restricted or blockade');
ok('a code outside the list has no disruptive meaning', DISRUPTIVE_CODES['010'] === undefined && DISRUPTIVE_CODES[''] === undefined && Object.values(DISRUPTIVE_CODES).every((v) => v.length > 0));
ok('disruption words cover strikes, closures, weather and freight places, each once', ['strike', 'bandh', 'blockade', 'shutdown', 'curfew', 'flood', 'cyclone', 'congestion', 'port', 'customs', 'highway', 'cargo', 'fog'].every((w) => DISRUPTION_WORDS.includes(w)) && new Set(DISRUPTION_WORDS).size === DISRUPTION_WORDS.length && DISRUPTION_WORDS.every((w) => w === w.toLowerCase() && !w.includes(' ')));

// ---------- worldnews: ranking, impact labels, set-aside ----------
const sig = (over: Partial<NewsSignal>): NewsSignal => ({ key: 'k', kind: 'article' as NewsKind, at: 0, url: 'https://example.com/x', domain: 'example.com', title: 'port strike', places: ['INNSA'], parties: [], tone: 0, ...over });
const plain = sig({ key: 'plain', at: 100 });
const bigEvent = sig({ key: 'big', kind: 'event', articles: 15, at: 50 });
const partyBad = sig({ key: 'party', parties: ['MAEU'], tone: -4, at: 10 });
const tiedLater = sig({ key: 'tied', kind: 'event', articles: 1, parties: ['MAEU'], tone: -2, at: 20 });
const ranked = rankSignals([plain, partyBad, bigEvent, tiedLater], 10);
ok('signals rank by reported events, named parties and negative tone, later first on a tie', ranked.map((s) => s.key).join() === 'big,tied,party,plain', ranked.map((s) => s.key).join());
ok('ranking keeps at most the asked-for number and does not reorder its input', rankSignals([plain, partyBad, bigEvent], 2).map((s) => s.key).join() === 'big,party' && rankSignals([plain], 0).length === 0);
const input = [plain, bigEvent];
rankSignals(input, 10);
ok('the input list is left as it was', input[0] === plain && input[1] === bigEvent);

const impacts: NewsImpact[] = ['strike', 'blockade', 'weather', 'closure', 'other'];
ok('every impact kind has its plain label', impacts.map((i) => IMPACT_LABEL[i]).join('|') === 'Strike or shutdown|Road blockade or protest|Weather|Closure or outage|Something else');

const story = (signals: NewsSignal[]): Story => ({ id: 's1', title: 'port strike', places: ['INNSA'], parties: [], first: 0, last: 1, signals, domains: ['example.com'], tone: -2, by: 'rules' });
const triage = (signal: string, freight: boolean): NewsTriage => ({ signal, freight, impact: 'strike', line: 'sorted', model: 'test' });
const sorted = new Map<string, NewsTriage>([['article:a', triage('article:a', false)], ['event:b', triage('event:b', false)], ['article:c', triage('article:c', true)]]);
ok('a story is set aside only when every match was sorted as not freight', setAside(story([sig({ key: 'a' }), sig({ key: 'b', kind: 'event' })]), sorted) === true);
ok('one freight match, one unsorted match or no matches keeps the story a lead', setAside(story([sig({ key: 'a' }), sig({ key: 'c' })]), sorted) === false && setAside(story([sig({ key: 'a' }), sig({ key: 'unsorted' })]), sorted) === false && setAside(story([]), sorted) === false);

// the remaining exported shapes, held to their fields at compile time
const watchPlace: WatchPlace = { id: 'INNSA', name: 'Nhava Sheva', lat: 18.95, lon: 72.95, km: 30 };
const watchName: WatchName = { id: 'MAEU', name: 'Maersk', pattern: '\\bmaersk\\b' };
const network: TeamNetwork = { locations: [], parties: [], lanes: [], legs: [], loc: () => undefined, party: () => undefined };
const policy: ScanPolicy = { everyH: 6, maxWindowH: 48, lagH: 1, maxBytesPerScan: 2e9, maxBytesPerMonth: 200e9, retryH: 2 };
const plan: ScanPlan = { due: false, reason: 'not due', monthBilled: 0 };
const state: NewsState = { scans: [], signals: [], attention: new Map(), triage: sorted };
const spike: Spike = { placeId: 'INNSA', day: '2026-12-19', n: 40, total: 1000, share: 0.04, lo: 0.03, hi: 0.05, baseline: 0.01, baseDays: 28, ratio: 4 };
const tone: PartyTone = { partyId: 'MAEU', n: 3, tone: -2, days: [{ day: '2026-12-19', n: 3, tone: -2 }] };
const lead: NewsLead = { story: story([plain]), placeId: 'INNSA', impact: 'strike' };
ok('watch, scan and news-state shapes carry their fields', watchPlace.km === 30 && watchName.pattern.includes('maersk') && network.locations.length === 0 && policy.everyH === 6 && plan.due === false && state.triage.size === 3 && spike.ratio === 4 && tone.days[0].n === 3 && lead.impact === 'strike');

done();
