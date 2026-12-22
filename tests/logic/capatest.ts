import { ok, done } from './_ok';
import { observationProblem, projectCapa } from '../../src/kernel/capa';
import { capaEffectiveness } from '../../src/kernel/metrics';

const ev = (type: string, extra: Record<string, unknown>, at = 1) => ({ type, actor: 'person', recordedAt: at, ...extra });
const before = { total: 40, affected: 18, evidence: 'Practice record before' };
const after = { total: 40, affected: 4, evidence: 'Practice record after' };
const events = [
  ev('CAPA_OPENED', { caseId: 'case', title: 'Repeated status delay', sourceKind: 'exception', sourceRef: 'Practice exception', simulated: true }),
  ev('CAPA_CAUSE_SET', { caseId: 'case', whys: ['Updates late', 'No handover check'], fishbone: 'Process: no check' }),
  ev('CAPA_ACTION_ADDED', { caseId: 'case', action: { id: 'a', text: 'Check handover', owner: 'Owner', dueAt: 100, kind: 'corrective' } }),
  ev('CAPA_REVIEWED', { caseId: 'case', before, after }, 2),
  ev('CAPA_ACTION_CLOSED', { caseId: 'case', actionId: 'a' }, 3),
  ev('CAPA_REVIEWED', { caseId: 'case', before, after }, 4),
];
const result = projectCapa(events).get('case')!;
ok('case keeps its source, simulated marker and causes', result.simulated && result.sourceRef === 'Practice exception' && result.whys.length === 2);
const tied = projectCapa([events[2], events[1], events[0]]).get('case');
ok('same-millisecond dependent events survive when the log sorts them before opening', tied?.actions.length === 1 && tied.whys.length === 2);
ok('an action truly recorded before its case is not invented', projectCapa([{ ...events[2], recordedAt: 0 }, events[0]]).get('case')?.actions.length === 0);
ok('a check cannot be recorded before an action is closed', !projectCapa(events.slice(0, 4)).get('case')?.review);
ok('a closed action and its later check are projected', result.actions[0].closedAt === 3 && result.review?.at === 4);
ok('reviews timestamped before action closure are ignored', !projectCapa([...events.slice(0, 3), events[4], ev('CAPA_REVIEWED', { caseId: 'case', before, after }, 2)]).get('case')?.review);
ok('unknown cases and duplicate action IDs do not create extra actions', projectCapa([...events, events[2], ev('CAPA_ACTION_CLOSED', { caseId: 'missing', actionId: 'a' })]).get('case')?.actions.length === 1);
ok('invalid counts and missing evidence are refused', !!observationProblem({ total: 5, affected: 6, evidence: 'x' }) && !!observationProblem({ total: 5, affected: 1, evidence: '' }));
const metric = capaEffectiveness(before, after)!;
ok('effectiveness uses the supplied affected share and ranges', metric.before.value === 18 / 40 && metric.after.value === 4 / 40 && metric.before.lo! < metric.before.value! && metric.after.hi! > metric.after.value!);
ok('change uses the common significance rule and the correct direction', metric.change.verdict === 'better');
ok('small groups are not reported as a real change', capaEffectiveness({ total: 4, affected: 3 }, { total: 4, affected: 0 })?.change.verdict === 'few');
ok('impossible counts have no comparison', capaEffectiveness({ total: 4, affected: 5 }, { total: 4, affected: 0 }) === null);
done();
