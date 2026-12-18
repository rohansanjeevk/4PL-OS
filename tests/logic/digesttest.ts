// Weekly digests per role (#211): built by rules from what changed, targets at risk, data quality and the KPI
// tree; each role sees its own slice; nothing internal outside leadership; every line links to its screen.
import { ok, done } from './_ok';
import { buildDigest, digestByRules, digestFacts, type DigestRole } from '../../src/kernel/digest';
import { newNumbers } from '../../src/kernel/briefing';

const f = (measure: string, dim: string | null, key: string, label: string, verdict: string, impact: number, explainedBy?: string) => ({ measure, dim, key, label, now: { value: measure === 'onTime' ? 0.7 : 12, n: 40 }, before: { value: measure === 'onTime' ? 0.9 : 6, n: 160 }, delta: -0.2, verdict, p: 0.001, impact, effect: '', explainedBy, sids: [], all: [] }) as any;
const findings = [
  f('onTime', 'carrier', 'HLCU', 'Hapag-Lloyd', 'worse', 9),
  f('onTime', 'client', 'KES', 'Kestrel', 'worse', 7),
  f('costPerKg', 'lane', 'A>B', 'A → B', 'worse', 8),
  f('onTime', null, '', 'All shipments', 'worse', 5),
  f('delay', 'carrier', 'MAEU', 'Maersk', 'better', 3),
  f('onTime', 'lane', 'X>Y', 'X → Y', 'worse', 4, 'Hapag-Lloyd'),
  f('exceptions', 'mode', 'air', 'Air', 'unclear', 10),
];
const t = (measure: string, dim: string, key: string, label: string, standing: string) => ({ measure, dim, key, label, value: 0.9, standing, ahead: { mid: 0.8, lo: 0.75, hi: 0.86 }, source: 'set here', fc: null }) as any;
const targets = [t('onTime', 'carrier', 'HLCU', 'Hapag-Lloyd', 'unlikely'), t('onTime', 'client', 'KES', 'Kestrel', 'uncertain'), t('costPerKg', 'all', '', 'All shipments', 'unlikely'), t('onTime', 'lane', 'A>B', 'A → B', 'likely')];
const sc = (key: string, score: number, shipments = 50) => ({ key, score, shipments, parts: {}, weeks: [] }) as any;
const node = (measure: string, value: number, verdict = 'unclear') => ({ id: measure, label: measure, measure, cell: { value, n: 200, lo: value - 0.05, hi: value + 0.05 }, verdict, delta: null, sids: [], children: [] }) as any;
const tree = [node('onTime', 0.82, 'worse'), node('exceptions', 0.3), node('costPerKg', 12.5), node('intensity', 40)];
const input = (role: DigestRole) => ({ role, now: 1, simulated: true, findings, targets, carriers: [sc('HLCU', 62), sc('MAEU', 95)], clients: [sc('KES', 70), sc('AUR', 99)], tree, label: { client: (k: string) => `client ${k}`, carrier: (k: string) => `carrier ${k}` } });
const d = (role: DigestRole) => buildDigest(input(role));
const sec = (role: DigestRole, title: string) => d(role).sections.find((s) => s.title === title)!;
const text = (role: DigestRole) => d(role).sections.flatMap((s) => s.items.map((x) => x.text)).join('\n');

ok('every role gets the four sections, each linked to its screen', (['ops', 'account', 'leadership'] as DigestRole[]).every((r) => d(r).sections.map((s) => s.tab).join() === 'tree,changes,targets,dq' && d(r).sections.every((s) => s.items.every((x) => x.tab === s.tab))));
ok('operations: changes for carriers, lanes and modes; carrier and lane targets; poor carriers', sec('ops', 'What changed this week').items.every((x) => !/Kestrel|All shipments/.test(x.text)) && /Hapag-Lloyd/.test(sec('ops', 'What changed this week').items[0].text) && sec('ops', 'Targets at risk').items.length === 1 && /carrier HLCU: data quality 62/.test(sec('ops', 'Can the figures be trusted').items[0].text));
ok('account managers: client and book changes and targets, data quality by client', sec('account', 'What changed this week').items.map((x) => x.text.split(':')[0]).join() === 'Kestrel,All shipments' && /Kestrel/.test(sec('account', 'Targets at risk').items[0].text) && /client KES/.test(sec('account', 'Can the figures be trusted').items[0].text));
ok('nothing internal outside leadership', !/cost per kg/i.test(text('ops')) && !/cost per kg/i.test(text('account')) && /cost per kg/i.test(text('leadership')));
ok('leadership gets the largest changes anywhere and the overall data score', sec('leadership', 'What changed this week').items[0].text.startsWith('Hapag-Lloyd') && /Data quality \d+ out of 100 across 2 carriers, 1 of them below 80/.test(sec('leadership', 'Can the figures be trusted').items[0].text));
ok('a change explained by a narrower one, or not clear, is left out', !/X → Y|Air:/.test(text('leadership')));
ok('a likely target is not at risk', !/A → B: on-time/.test(sec('ops', 'Targets at risk').items.map((x) => x.text).join()));
ok('figures carry their ranges and verdicts', /On-time rate 82\.0% \(77\.0% to 87\.0%\) over 200 shipments, a real decline/.test(text('ops')));
ok('an estimate says so', /Emission intensity .* \(an estimate\)/.test(text('account')));
const facts = digestFacts(d('leadership'));
ok('the rule-written text says the data is simulated', /simulated/.test(digestByRules(d('ops'))));
ok('Claude’s wording is checked against the facts: a new number is caught', newNumbers(facts, 'On time fell to 82.0%.').length === 0 && newNumbers(facts, 'On time fell to 55%.').includes('55'));
ok('an empty week says so', digestByRules(buildDigest({ ...input('ops'), findings: [], targets: [], carriers: [], tree: [] })).includes('Nothing changed by more than chance this week.'));
done();
