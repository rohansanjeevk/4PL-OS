// Suggested risk register entries (#751): from radar incidents, single sources in the supplier map and
// carriers clearly under the on-time floor. Suggestions write nothing; a subject already on the register
// is not suggested again, and the same evidence gives the same id.
import { ok, done } from './_ok';
import { projectRisk, suggestRisks, ON_TIME_FLOOR, type RiskEntry, type ResilienceNode } from '../../src/kernel/risk';

const empty = projectRisk([]);
const incident = (over: any = {}) => ({
  id: 'i1', kind: 'port', loc: 'INNSA', title: 'Port congestion at Nhava Sheva', place: 'Nhava Sheva',
  excessH: 30.4, n: 12, severity: 'high',
  affected: Array.from({ length: 11 }, (_, i) => ({ sid: `s${i}`, premium: i === 0 })), ...over,
});
const radar = { incidents: [incident(), incident({ id: 'i2', kind: 'carrier', loc: undefined, party: 'MAEU', title: 'Maersk is running behind its peers', severity: 'medium', affected: [{ sid: 'a', premium: false }] })] } as any;
const supply = {
  nodes: new Map([['n1', { id: 'n1', name: 'Steel mill' }], ['n2', { id: 'n2', name: 'Cable maker' }], ['n3', { id: 'n3', name: 'Spare mill' }]]),
  links: new Map([
    ['a', { clientId: 'C1', from: 'n1', to: 'C1|CNSHA', skus: [] }],
    ['b', { clientId: 'C1', from: 'n2', to: 'n1', skus: [] }],
    ['c', { clientId: 'C1', from: 'n3', to: 'n1', skus: [] }],
  ]),
} as any;
const score = (partyId: string, value: number, lo: number, hi: number, n: number) => ({ partyId, mode: 'road', score: null, restsOn: [], parts: { onTime: { value, lo, hi, n, k: 0, shipments: [], invoices: [], note: '' } } }) as any;
const scores = [score('BADTRUCK', 40, 25, 55, 20), score('MEHTRUCK', 70, 58, 79, 30), score('OKTRUCK', 92, 85, 97, 40), score('FEWTRUCK', 0, 0, 60, 3)];
const nodes: ResilienceNode[] = [{ key: 'carrier:BADTRUCK', scope: 'carrier', subject: 'BADTRUCK', shipments: 12, clients: 3, coverDays: null, coverBasis: 'assumption' }];

const s = suggestRisks({ state: empty, radar, supply, scores, nodes });
const port = s.find((x) => x.scope === 'site' && x.subject === 'INNSA');
ok('a radar incident at a port is suggested as a site risk, likelihood 4 when high', !!port && port.source === 'radar' && port.likelihood === 4, JSON.stringify(port));
ok('impact counts the shipments heading into it, one more for a premium client', port?.impact === 5, JSON.stringify(port));
ok('the reason states the delay and the shipments it rests on', !!port && /30 hours/.test(port.reason) && /11 tracked shipments/.test(port.reason) && /premium/.test(port.reason));
const carrierInc = s.find((x) => x.source === 'radar' && x.scope === 'carrier');
ok('a carrier incident is suggested as a carrier risk', carrierInc?.subject === 'MAEU' && carrierInc.likelihood === 3 && carrierInc.impact === 2, JSON.stringify(carrierInc));

const single = s.filter((x) => x.source === 'supplier');
ok('a supplier fed by one sub-supplier is a single source; two feeders are not', single.length === 1 && single[0].subject === 'Steel mill' && /only supplier feeding/.test(single[0].title), JSON.stringify(single));

const late = s.filter((x) => x.source === 'carrier');
ok(`carriers whose on-time range tops out under ${ON_TIME_FLOOR}% are suggested; fewer than five legs are not`, late.map((x) => x.subject).sort().join() === 'BADTRUCK,MEHTRUCK', JSON.stringify(late));
const bad = late.find((x) => x.subject === 'BADTRUCK');
ok('likelihood 4 under 60%, impact from shipments carried in flight', bad?.likelihood === 4 && bad.impact === 4 && /range 25 to 55%/.test(bad.reason), JSON.stringify(bad));

ok('worst score first', s.every((x, i) => i === 0 || x.likelihood * x.impact <= s[i - 1].likelihood * s[i - 1].impact));
ok('the same evidence gives the same ids', JSON.stringify(suggestRisks({ state: empty, radar, supply, scores, nodes }).map((x) => x.id)) === JSON.stringify(s.map((x) => x.id)));

const entry: RiskEntry = { id: 'r1', scope: 'site', subject: 'INNSA', title: 'Port closed', likelihood: 3, impact: 5, owner: 'Ocean head', mitigation: 'Divert', status: 'open' };
const withEntry = projectRisk([{ type: 'RISK_ENTRY_SET', entry, recordedAt: 1, actor: 'admin' } as any]);
ok('a subject already on the register is not suggested again', !suggestRisks({ state: withEntry, radar }).some((x) => x.subject === 'INNSA'));
const closed = projectRisk([{ type: 'RISK_ENTRY_SET', entry: { ...entry, status: 'closed' }, recordedAt: 1, actor: 'admin' } as any]);
ok('a closed entry does not hide a fresh suggestion', suggestRisks({ state: closed, radar }).some((x) => x.subject === 'INNSA'));
ok('with nothing to go on there is nothing to suggest', suggestRisks({ state: empty }).length === 0);

done();
