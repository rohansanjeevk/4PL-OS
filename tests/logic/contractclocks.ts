import { applySla } from '../../src/kernel/sla';
import { deriveExceptions, isBreached } from '../../src/kernel/rules';
import { type ClientTerms } from '../../src/kernel/clientcontract';
import { readClientContract, verifyClient, termsFrom, termValue, fromClaudeClient } from '../../src/kernel/clientcontractread';
import { dueAt } from '../../src/kernel/work';
import { H } from '../../src/kernel/ids';
import type { ShipmentState } from '../../src/kernel/types';
import { ok, done } from './_ok';

const agreement = 'Critical exceptions must be acknowledged within 15 minutes and resolved within 3 hours. High incidents require resolution within 1 day.';
const reading = verifyClient(agreement, readClientContract(agreement));
const { terms, evidence } = termsFrom(reading.terms);
ok('reads both deadlines and keeps the quote', termValue(terms, 'ackH.critical') === 0.25 && terms.resolveH?.critical === 3 && !!evidence['ackH.critical']);
ok('review displays the exact short deadline', reading.terms.some(t => t.label.includes('15 minutes')));
ok('partial clause converts days without adding an acknowledgement', terms.resolveH?.high === 24 && terms.ackH?.high == null);
const wrong = fromClaudeClient({ terms: [{ key: 'ackH.high', value: 3, evidence: agreement.split('.')[0] }] });
ok('a matching number for another action and severity is insufficient', !verifyClient(agreement, wrong).terms.length);
ok('no inference from conditional or ambiguous language', !readClientContract('High or low incidents resolved within 3 hours. Critical issues may be resolved within 6 hours.').terms.length);

const clientId = 'test-client';
const ship = { id: 'shipment', events: [], plan: { clientId }, actualDelivery: H, legs: [{ seq: 1, details: {}, milestones: [] }], modes: ['road'], createdAt: 0 } as unknown as ShipmentState;
const set = (terms: ClientTerms | null) => ({ type: 'CLIENT_CONTRACT_SET', recordedAt: H, actor: 'test', clientId, terms });
const get = () => deriveExceptions(new Map([[ship.id, ship]]), [], 100 * H, Infinity, [
  { shipmentId: ship.id, rule: 'RADAR', hit: { title: 'Test', detail: '', severity: 'critical', openedAt: H, legSeq: 1 } },
]);
const radar = () => get().find(x => x.rule === 'RADAR')!;
applySla([]);
const tier = radar();
ok('standard tier allows an hour', !isBreached(tier, 1.5 * H) && tier.ackDueAt === 2 * H);
applySla([set({ ...terms, ackH: { ...terms.ackH, low: 1 } })]);
const own = radar();
ok('contract breaches before tier on the shared work clock', isBreached(own, 1.5 * H) && dueAt(own) === 1.25 * H && own.clockSource?.ack === 'contract');
ok('resolution is timed from opening', dueAt({ ...own, state: 'acknowledged' }) === 4 * H);
const pod = get().find(x => x.rule === 'POD_MISSING')!;
ok('built-in rule falls back independently', pod.ackDueAt === pod.openedAt + H && pod.resolveDueAt === pod.openedAt + 72 * H && pod.clockSource?.resolve === 'tier');
applySla([set(terms), set({ ackH: { critical: -1 } })]);
ok('replacement drops invalid and absent clocks', radar().ackDueAt === tier.ackDueAt && radar().resolveDueAt === tier.resolveDueAt);
applySla([set(terms), set(null)]);
ok('removal restores tier', radar().ackDueAt === tier.ackDueAt);
applySla([]);
done();
