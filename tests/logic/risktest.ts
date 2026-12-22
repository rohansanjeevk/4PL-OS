// Risk and resilience (#723): register scoring and flags, playbooks, and TTR/TTS stress tests
// flagging nodes that run out before they recover.
import { ok, done } from './_ok';
import {
  practiceRisk, projectRisk, registerFlags, resilienceNodes, resilienceStress, riskBand, riskEntryErrors, riskScore,
  type RiskEntry,
} from '../../src/kernel/risk';

const D = 864e5;
const now = 1000 * D;
const ev = (x: any, at = now) => ({ ...x, recordedAt: at, actor: 'admin-1' }) as any;
const entry = (over: Partial<RiskEntry>): RiskEntry => ({
  id: 'r1', scope: 'site', subject: 'INNSA', title: 'Port closed', likelihood: 3, impact: 5,
  owner: 'Ocean head', mitigation: 'Divert to Mundra', status: 'open', ...over,
});

ok('score is likelihood times impact, banded on the 5x5 matrix', riskScore(entry({})) === 15 && riskBand(15) === 'extreme' && riskBand(10) === 'high' && riskBand(5) === 'medium' && riskBand(4) === 'low');
ok('a risk needs scope, subject, owner, mitigation and 1-5 scales', riskEntryErrors(entry({})).length === 0 && riskEntryErrors(entry({ likelihood: 6 })).length === 1 && riskEntryErrors(entry({ owner: '' })).length === 1);

const state = projectRisk([
  ev({ type: 'RISK_ENTRY_SET', entry: entry({ reviewAt: now - D }) }),
  ev({ type: 'RISK_ENTRY_SET', entry: entry({ id: 'r2', scope: 'it', subject: 'EDI', title: 'Feeds down', likelihood: 2, impact: 2 }) }),
  ev({ type: 'RISK_ENTRY_SET', entry: entry({ id: 'bad', likelihood: 9 }) }),
  ev({ type: 'RISK_PLAYBOOK_SET', playbook: { id: 'p1', scenario: 'Lose a port for two weeks', title: 'Divert', trigger: 'Notice over 48 h', steps: ['List shipments', 'Divert'], owner: 'Ocean head', riskIds: [], nodes: ['site:INNSA'] } }),
]);
ok('the register folds valid entries only, worst score first', state.entries.length === 2 && state.entries[0].id === 'r1' && state.playbooks.length === 1);
const flags = registerFlags(state, now);
ok('overdue reviews and high risks without a playbook are flagged', flags.overdueReviews.length === 1 && flags.uncovered.length === 1 && flags.byBand.extreme === 1);
ok('removing an entry takes it off the register', projectRisk([ev({ type: 'RISK_ENTRY_SET', entry: entry({}) }), ev({ type: 'RISK_ENTRY_SET', entry: null, entryId: 'r1' })]).entries.length === 0);

const ship = (id: string, clientId: string) => ({
  id, plan: { ref: id, clientId, origin: 'INNSA', destination: 'NLRTM' },
  legs: [{ seq: 1, mode: 'ocean', from: 'INNSA', to: 'NLRTM', partyId: 'MAEU', milestones: [] }],
}) as any;
const nodes = resilienceNodes([ship('a', 'KES'), ship('b', 'AUR'), { ...ship('c', 'KES'), actualDelivery: now }], [
  { site: 'INNSA', coverD: 20 } as any, { site: 'INNSA', coverD: 9 } as any, { site: 'WH1', coverD: 30 } as any,
]);
const port = nodes.find((n) => n.key === 'site:INNSA')!;
ok('nodes are counted from shipments in flight; delivered ones do not count', port.shipments === 2 && port.clients === 2 && nodes.find((n) => n.key === 'carrier:MAEU')!.shipments === 2);
ok('a site with counted stock takes the lowest position cover as its TTS basis', port.coverDays === 9 && port.coverBasis === 'stock cover');
ok('a stocked site with no shipments still appears', nodes.some((n) => n.key === 'site:WH1' && n.shipments === 0));

const results = resilienceStress(nodes, state, { shockDays: 14, recoveryDays: 3, assumedCoverDays: 21 });
const portResult = results.find((r) => r.node.key === 'site:INNSA')!;
ok('TTR is shock plus recovery; TTS is cover', portResult.ttrDays === 17 && portResult.ttsDays === 9);
ok('a node where TTR exceeds TTS is flagged with its shortfall', portResult.atRisk && portResult.shortfallDays === 8);
ok('a node whose assumed cover outlasts recovery survives', results.find((r) => r.node.key === 'carrier:MAEU')!.atRisk === false);
ok('results link the node playbooks and register entries', portResult.playbooks.length === 1 && portResult.risks.length === 1);
ok('worst shortfall sorts first', results[0].shortfallDays >= results[results.length - 1].shortfallDays);

const practice = projectRisk(practiceRisk(now).map((x) => ev(x)));
ok('the sandbox practice set carries the lose-a-port playbook, marked simulated', practice.playbooks[0].scenario === 'Lose a port for two weeks' && practice.entries.every((r) => r.simulated));
done();
