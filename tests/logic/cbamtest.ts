// CBAM data pack (#513): the accuracy guards are the point. Embedded production emissions are never mixed
// with transport, defaults stay marked and apart from actuals, nothing is verified without a verifier and
// date, and a line with no covering answer is a named gap, not a zero.
import { ok, done } from './_ok';
import {
  answerErrors, answerEvent, buildCbamPack, cbamPackCsv, cbamPackMarkdown, lineErrors, lineEvent,
  projectCbam, quarterPeriod, yearPeriod, type CbamAnswer, type CbamLine,
} from '../../src/kernel/cbam';
import type { KernelEvent } from '../../src/kernel/types';

const line = (over: Partial<CbamLine> = {}): CbamLine => ({
  id: 'l1', shipmentRef: 'EXP-1', importer: 'Acme Steel BV', cnCode: '7208 39 00', quantity: 100, unit: 'tonnes',
  originCountry: 'in', installationId: 'plant-1', installationName: 'Plant One, Pune', exportDate: '2026-02-10',
  source: 'Shipping bill 1234', ...over,
});
const answer = (over: Partial<CbamAnswer> = {}): CbamAnswer => ({
  id: 'a1', installationId: 'plant-1', periodFrom: '2026-01-01', periodTo: '2026-12-31',
  directTco2ePerUnit: 1.8, indirectTco2ePerUnit: 0.2, unit: 'tonnes', basis: 'actual',
  method: 'Metered fuel and electricity, per the producer statement', source: 'Producer statement 2026-03-15',
  verification: { status: 'not-verified' }, ...over,
});
const ev = (body: object, at: number): KernelEvent =>
  ({ id: `e${at}`, aggregateId: '_cbam:x', shipmentId: '_cbam', occurredAt: at, recordedAt: at, source: 'manual', actor: 'tester', ...body } as KernelEvent);

// validation
ok('a sound line passes, CN spaces and country case cleaned', lineEvent(line()).line!.cnCode === '72083900' && lineEvent(line()).line!.originCountry === 'IN');
ok('a line without a source is refused', lineErrors(line({ source: ' ' })).some((e) => e.includes('came from')));
ok('a bad CN code is refused', lineErrors(line({ cnCode: '72083' })).length > 0);
ok('a zero quantity is refused', lineErrors(line({ quantity: 0 })).length > 0);
ok('an impossible export date is refused', lineErrors(line({ exportDate: '2026-02-30' })).length > 0);
ok('an answer without method or source is refused', answerErrors(answer({ method: '', source: '' })).length >= 2);
ok('a default value cannot be verified', answerErrors(answer({ basis: 'default', verification: { status: 'verified', verifier: 'Veritas', verifiedOn: '2026-04-01' } })).some((e) => e.includes('default')));
ok('verified needs a verifier and a date', answerErrors(answer({ verification: { status: 'verified', verifier: '', verifiedOn: 'soon' } })).length >= 2);
ok('a period ending before it starts is refused', answerErrors(answer({ periodFrom: '2026-06-01', periodTo: '2026-01-01' })).length > 0);

// projection: latest wins, null removes, invalid dropped
const state = projectCbam([
  ev(lineEvent(line()), 1),
  ev(lineEvent(line({ quantity: 120 })), 2),
  ev({ type: 'CBAM_LINE_SET', lineId: 'l2', line: line({ id: 'l2', shipmentRef: 'EXP-2' }) }, 3),
  ev({ type: 'CBAM_LINE_SET', lineId: 'l2', line: null }, 4),
  ev({ type: 'CBAM_ANSWER_SET', answerId: 'bad', answer: answer({ id: 'bad', source: '' }) }, 5),
  ev(answerEvent(answer()), 6),
]);
ok('projection keeps the latest line and drops removed and invalid records',
  state.lines.length === 1 && state.lines[0].quantity === 120 && state.answers.length === 1);
ok('projection keeps who wrote it and when', state.lineTrail.get('l1')?.by === 'tester' && state.lineTrail.get('l1')?.at === 2);

// periods
ok('calendar quarter bounds', quarterPeriod(2026, 1).from === '2026-01-01' && quarterPeriod(2026, 1).to === '2026-03-31' && quarterPeriod(2026, 4).to === '2026-12-31');
ok('calendar year bounds', yearPeriod(2026).label === '2026' && yearPeriod(2026).to === '2026-12-31');

// pack assembly
const packState = {
  lines: [
    line(),
    line({ id: 'l2', shipmentRef: 'EXP-2', quantity: 50, exportDate: '2026-03-05', installationId: 'plant-2', installationName: 'Plant Two' }),
    line({ id: 'l3', shipmentRef: 'EXP-3', quantity: 10, exportDate: '2026-05-01' }),
    line({ id: 'l4', shipmentRef: 'EXP-4', importer: 'Other Importer GmbH' }),
  ],
  answers: [
    answer(),
    answer({ id: 'a2', installationId: 'plant-2', basis: 'default', directTco2ePerUnit: 2.5, indirectTco2ePerUnit: undefined, method: 'Default value as given by the producer', source: 'Producer email 2026-03-20' }),
  ],
};
const q1 = buildCbamPack(packState, 'Acme Steel BV', quarterPeriod(2026, 1), Date.UTC(2026, 3, 1));
ok('pack holds only this importer in this quarter', q1.rows.length === 2 && q1.totals.lines === 2);
ok('embedded is quantity times the producer figure', q1.rows[0].directTco2e === 180 && q1.rows[0].indirectTco2e === 20 && q1.rows[0].embeddedTco2e === 200);
ok('actual and default subtotals stay apart', q1.totals.embeddedActualTco2e === 200 && q1.totals.embeddedDefaultTco2e === 125);
ok('a default row is marked default and not verified', q1.rows[1].basis === 'default' && q1.rows[1].verification === 'Not verified');
ok('missing indirect is a named gap, embedded direct only', q1.rows[1].gaps.some((g) => g.includes('direct only')) && q1.totals.indirectMissingLines === 1);
ok('an incomplete pack says so', !q1.complete && q1.notes.some((n) => n.includes('not include transporting')));

const year = buildCbamPack(packState, 'Acme Steel BV', yearPeriod(2026), Date.UTC(2027, 0, 15));
ok('year pack counts every quarter', year.rows.length === 3);

// gaps, never zeros
const noAnswer = buildCbamPack({ lines: [line()], answers: [] }, 'Acme Steel BV', yearPeriod(2026), 0);
ok('no answer means no figure and a named gap', noAnswer.rows[0].embeddedTco2e === null && noAnswer.rows[0].gaps[0].includes('No emissions answer') && noAnswer.totals.missingLines === 1);
const wrongPeriod = buildCbamPack({ lines: [line()], answers: [answer({ periodFrom: '2025-01-01', periodTo: '2025-12-31' })] }, 'Acme Steel BV', yearPeriod(2026), 0);
ok('an answer for another period does not cover the export date', wrongPeriod.rows[0].answer === null && wrongPeriod.rows[0].gaps[0].includes('2025-01-01'));
const wrongUnit = buildCbamPack({ lines: [line()], answers: [answer({ unit: 'kg' })] }, 'Acme Steel BV', yearPeriod(2026), 0);
ok('an answer per kg does not cover a line in tonnes', wrongUnit.rows[0].answer === null && wrongUnit.rows[0].gaps[0].includes('per kg'));
const wrongCn = buildCbamPack({ lines: [line()], answers: [answer({ cnCode: '76011000' })] }, 'Acme Steel BV', yearPeriod(2026), 0);
ok('an answer for other goods does not cover the line', wrongCn.rows[0].answer === null && wrongCn.rows[0].gaps[0].includes('CN code'));
const shortCn = buildCbamPack({ lines: [line({ cnCode: '720839' })], answers: [answer()] }, 'Acme Steel BV', yearPeriod(2026), 0);
ok('a short CN code is kept but flagged, so the pack is not complete', shortCn.rows[0].gaps.some((g) => g.includes('not the full 8')) && !shortCn.complete);

// the most specific covering answer wins
const specific = buildCbamPack(
  { lines: [line()], answers: [answer({ directTco2ePerUnit: 9 }), answer({ id: 'a9', cnCode: '72083900', directTco2ePerUnit: 1.5 })] },
  'Acme Steel BV', yearPeriod(2026), 0);
ok('a CN-specific answer beats an installation-wide one', specific.rows[0].answer?.id === 'a9' && specific.rows[0].directTco2e === 150);

// verification is shown only as recorded
const verified = buildCbamPack(
  { lines: [line()], answers: [answer({ verification: { status: 'verified', verifier: 'Veritas', verifiedOn: '2026-04-01' } })] },
  'Acme Steel BV', yearPeriod(2026), 0);
ok('verified shows who and when, and a clean pack is complete',
  verified.rows[0].verification === 'Verified by Veritas on 2026-04-01' && verified.complete && verified.totals.verifiedLines === 1);

// simulated says so
const sim = buildCbamPack({ lines: [line({ simulated: true })], answers: [answer()] }, 'Acme Steel BV', yearPeriod(2026), 0);
ok('simulated rows mark the pack', sim.simulated && sim.notes.some((n) => n.includes('Simulated')) && cbamPackCsv(sim).includes('simulated'));

// exports carry the guards with them
const csv = cbamPackCsv(q1);
ok('CSV marks basis, verification and both sources', csv.includes('default') && csv.includes('Not verified') && csv.includes('Shipping bill 1234') && csv.includes('Producer statement'));
ok('CSV quotes cells with commas', csv.includes('"Plant One, Pune"'));
const md = cbamPackMarkdown(q1);
ok('Markdown carries the scope and verification notes', md.includes('do not include transporting') && md.includes('not verified') && md.includes('not added together'));
ok('no transport figure appears anywhere in the pack', !/tonne-km|transport emissions of|freight/i.test(csv + md));

done();
