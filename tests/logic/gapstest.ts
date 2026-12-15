// Smaller gaps: team SLA changes replay over the defaults (and reset), saved views belong to one person,
// and playbook ticks are recorded per exception.
import { ok, done } from './_ok';
import { applySla, CLIENT_PROFILES, MODE_SLA, defaultModeSla } from '../../src/kernel/sla';
import { projectViews, sameFilter } from '../../src/kernel/views';
import { playbookFor, projectPlaybooks, GENERIC } from '../../src/kernel/playbooks';

const ev = (o: Record<string, unknown>, t: number, actor = 'u1') => ({ id: `e${t}`, recordedAt: t, actor, ...o }) as unknown as { type: string; recordedAt: number; actor: string };
ok('defaults to start', MODE_SLA.ocean.etaDriftH === 24 && CLIENT_PROFILES.standard.podH === 24);
let log = applySla([ev({ type: 'SLA_SET', scope: 'mode', key: 'ocean', values: { etaDriftH: 36 } }, 1), ev({ type: 'SLA_SET', scope: 'tier', key: 'premium', values: { podH: 6, ackH: { critical: 0.25, high: 1, medium: 2, low: 4 } } }, 2)]);
ok('a mode change applies and keeps the other values', MODE_SLA.ocean.etaDriftH === 36 && MODE_SLA.ocean.customsH === 48 && log.length === 2);
ok('a tier change applies', CLIENT_PROFILES.premium.podH === 6 && CLIENT_PROFILES.premium.ackH.critical === 0.25 && CLIENT_PROFILES.premium.resolveH.high === 12);
applySla([ev({ type: 'SLA_SET', scope: 'mode', key: 'ocean', values: { etaDriftH: 36 } }, 1), ev({ type: 'SLA_SET', scope: 'mode', key: 'ocean', values: null }, 3)]);
ok('a reset puts the default back', MODE_SLA.ocean.etaDriftH === defaultModeSla('ocean').etaDriftH);
ok('replaying with no changes undoes earlier applications', (applySla([]), MODE_SLA.ocean.etaDriftH === 24 && CLIENT_PROFILES.premium.podH === 12));
log = applySla([ev({ type: 'SLA_SET', scope: 'mode', key: 'air', values: { etaDriftH: -5, milestoneGraceH: 'x', customsH: 99999 } }, 4), ev({ type: 'SLA_SET', scope: 'mode', key: 'rail', values: { etaDriftH: 5 } }, 5)]);
ok('negative, non-numeric and huge values are ignored, and unknown rows too', MODE_SLA.air.etaDriftH === 6 && MODE_SLA.air.milestoneGraceH === 3 && MODE_SLA.air.customsH === 24 && log.length === 1);
ok('half a tier clock set is ignored', (applySla([ev({ type: 'SLA_SET', scope: 'tier', key: 'standard', values: { ackH: { critical: 3 } } }, 6)]), CLIENT_PROFILES.standard.ackH.critical === 1));
applySla([]);

// views
const v = (owner: string, name: string, filter: Record<string, string>, t: number, removed?: boolean) => ev({ type: 'VIEW_SAVED', owner, page: 'shipments', name, filter, removed }, t, owner);
const evs = [v('u1', 'Late air', { mode: 'air', risk: 'late', ids: 'a,b' }, 1), v('u2', 'Theirs', { client: 'KES' }, 2), v('u1', 'Kestrel', { client: 'KES' }, 3), v('u1', 'late AIR ', { mode: 'air', risk: 'late', client: 'AUR' }, 4)];
const mine = projectViews(evs, 'u1');
ok('a person sees only their own views', mine.length === 2 && !mine.some((x) => x.name === 'Theirs'));
ok('saving the same name again replaces it, and ids are never saved', mine.find((x) => x.name === 'late AIR')?.filter.client === 'AUR' && !('ids' in mine[0].filter));
ok('removing a view is another event', projectViews([...evs, v('u1', 'Kestrel', {}, 5, true)], 'u1').length === 1);
ok('filters compare without empty values or order', sameFilter({ a: '1', b: '' }, { a: '1' }) && sameFilter({ a: '1', c: '2' }, { c: '2', a: '1' }) && !sameFilter({ a: '1' }, { a: '2' }));

// playbooks
ok('each derived rule has steps, others get general ones', playbookFor('ETA_DRIFT').length >= 3 && playbookFor('DOC_MISMATCH').length >= 3 && playbookFor('NOPE') === GENERIC);
const pb = projectPlaybooks([ev({ type: 'PLAYBOOK_STEP', exceptionId: 'x1', step: 0, done: true }, 1), ev({ type: 'PLAYBOOK_STEP', exceptionId: 'x1', step: 1, done: true }, 2, 'u2'), ev({ type: 'PLAYBOOK_STEP', exceptionId: 'x1', step: 0, done: false }, 3)]);
ok('ticks and unticks are replayed, with who ticked', pb.get('x1')!.size === 1 && pb.get('x1')!.get(1)!.by === 'u2');
done();
