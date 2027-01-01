import { ok, done } from './_ok';
import { READER_PROMOTION_CAVEAT, readerPromotion, type ReaderRun, type ReaderScore } from '../../src/kernel/readerpromotion';
import { FREIGHT_TEST_MANIFEST } from '../../src/kernel/trainingdata';
import { freightPages, scorePage } from '../synth/freightpages';

// Seeded scores from the held-out made-up set itself: the current reader reads every row of the first
// 90 pages and nothing after; the candidate reads every row of the first 95. Both are scored by the
// harness's own scorePage, so the shapes and totals are the real ones.
const pages = freightPages(1370);
const run = (reader: string, readsUpTo: number): ReaderRun => {
  const byKind: Record<string, ReaderScore> = {};
  const overall: ReaderScore = { amountsRight: 0, expectedRows: 0, missed: 0, invented: 0, totalsRight: 0, pages: 0 };
  pages.forEach((page, i) => {
    const read = i < readsUpTo;
    const s = scorePage(page, read ? page.rows : [], read ? page.total : undefined);
    const kind = (byKind[page.kind] ??= { amountsRight: 0, expectedRows: 0, missed: 0, invented: 0, totalsRight: 0, pages: 0 });
    for (const k of Object.keys(overall) as (keyof ReaderScore)[]) { kind[k] += s[k]; overall[k] += s[k]; }
  });
  return { reader, manifest: FREIGHT_TEST_MANIFEST, simulated: true, overall, byKind };
};

const current = run('private-rules', 90);
const candidate = run('candidate-reader', 95);
ok('the seeded runs cover all 100 held-out pages and every document type', current.overall.pages === 100 && Object.keys(current.byKind).length === 8 && candidate.overall.amountsRight > current.overall.amountsRight);

const pass = readerPromotion(current, candidate);
ok('a candidate better overall and no worse on any type may replace the current reader, deploying nothing', pass.eligibleToReplace && !pass.deploys && pass.reasons.length === 0);
ok('every decision carries the made-up-pages caveat', pass.caveat === READER_PROMOTION_CAVEAT && /flatter every reader/.test(pass.caveat));

// Better overall, but one document type invents a row it did not before: refused, naming the type.
const invents: ReaderRun = structuredClone(candidate);
const kind = Object.keys(invents.byKind)[0];
invents.byKind[kind].invented += 1;
invents.overall.invented += 1;
const refused = readerPromotion(current, invents);
ok('a candidate worse on one document type is refused even when better overall', !refused.eligibleToReplace && refused.reasons.some(r => r.startsWith(`${kind}:`) && /invented/.test(r)));

ok('no better overall gains nothing and is refused', !readerPromotion(current, run('candidate-reader', 90)).eligibleToReplace);
ok('worse overall is refused', !readerPromotion(candidate, run('private-rules', 90)).eligibleToReplace);
ok('the same reader cannot replace itself', !readerPromotion(current, { ...candidate, reader: 'private-rules' }).eligibleToReplace);
ok('a different held-out set cannot be compared', !readerPromotion(current, { ...candidate, manifest: 'another-set' }).eligibleToReplace);
ok('real-document scores are refused here', !readerPromotion(current, { ...candidate, simulated: false }).eligibleToReplace);

const missingKind: ReaderRun = structuredClone(candidate);
delete missingKind.byKind[kind];
ok('a missing document type is refused rather than hidden in the overall score', !readerPromotion(current, missingKind).eligibleToReplace);
ok('no document-type scores at all is refused', !readerPromotion(current, { ...candidate, byKind: {} }).eligibleToReplace);

const inconsistent: ReaderRun = structuredClone(candidate);
inconsistent.overall.amountsRight += 1;
ok('scores that do not add up are refused', !readerPromotion(current, inconsistent).eligibleToReplace);
const impossible: ReaderRun = structuredClone(candidate);
impossible.byKind[kind].totalsRight = impossible.byKind[kind].pages + 1;
impossible.overall.totalsRight += 1;
ok('impossible counts are refused', !readerPromotion(current, impossible).eligibleToReplace);
ok('missing runs are refused with reasons, never a pass', !readerPromotion(undefined as unknown as ReaderRun, candidate).eligibleToReplace && readerPromotion(undefined as unknown as ReaderRun, candidate).reasons.length > 0);

done();
