import { ok, done } from './_ok';
import { DOCUMENT_TRAINING_COLLECTION_ENABLED, DOCUMENT_TRAINING_PURPOSE, FREIGHT_TEST_MANIFEST, reviewTrainingData, trainingPageKind, type TrainingReview } from '../../src/kernel/trainingdata';
import { freightPages } from '../synth/freightpages';

const day = 86400_000, now = Date.UTC(2027, 0, 20);
const base: TrainingReview = {
  page: { kind: 'real', simulated: false, teamId: 'team-1', lineage: ['real-root', 'real-page'], lineageComplete: true, duplicateCheck: 'clear' },
  modelOutput: false, label: 'human-corrected', reviewedBy: 'reviewer', redaction: { complete: true, reviewedBy: 'redactor' },
  madeUpManifests: ['synthetic-training', 'freight-test-1370'], heldOutLineages: ['freight-test-1370'], heldOutCatalogueComplete: true,
  program: { ownerApproved: true, legalApproved: true, termsVersion: 'proposed-v1', maxRetentionMs: 30 * day },
  consent: { teamId: 'team-1', purpose: DOCUMENT_TRAINING_PURPOSE, termsVersion: 'proposed-v1', by: 'admin-1', role: 'admin', agreedAt: now - 5 * day, expiresAt: now + 50 * day },
  keptAt: now - day,
};
const review = (x: TrainingReview = base, at = now) => reviewTrainingData(x, at);
const denied = (x: TrainingReview) => !review(x).eligibleForFutureReview;
const accepted = review();
ok('metadata meeting every proposed condition can be reviewed but collection stays disabled', accepted.kind === 'real' && accepted.eligibleForFutureReview && !accepted.mayCollect && !DOCUMENT_TRAINING_COLLECTION_ENABLED);
ok('the retention deadline is the approved limit, with no invented default', accepted.keepUntil === now + 29 * day && denied({ ...base, program: { ...base.program!, maxRetentionMs: 0 } }) && denied({ ...base, keptAt: undefined }));
ok('consent expiry can shorten but never extend the approved retention', review({ ...base, consent: { ...base.consent!, expiresAt: now + 2 * day } }).keepUntil === now + 2 * day);
ok('a copy made before consent or in the future cannot get a retention window', denied({ ...base, keptAt: now - 6 * day }) && denied({ ...base, keptAt: now + day }));
for (const c of [undefined, { ...base.consent!, purpose: 'benchmarks' }, { ...base.consent!, teamId: 'another-team' }, { ...base.consent!, role: 'member' }, { ...base.consent!, by: 'system' }, { ...base.consent!, termsVersion: 'older' }, { ...base.consent!, agreedAt: now + day }, { ...base.consent!, expiresAt: now }, { ...base.consent!, withdrawnAt: now }]) {
  ok('missing, mismatched, stale, future, expired or withdrawn consent is refused', denied({ ...base, consent: c }));
}
ok('the owner and lawyer must each approve', denied({ ...base, program: { ...base.program!, ownerApproved: false } }) && denied({ ...base, program: { ...base.program!, legalApproved: false } }));
ok('an unapproved or unconsented period is not presented as a retention deadline', review({ ...base, program: { ...base.program!, legalApproved: false } }).keepUntil === undefined && review({ ...base, consent: { ...base.consent!, purpose: 'benchmarks' } }).keepUntil === undefined);
ok('a person must confirm or correct and review redaction', denied({ ...base, label: 'unknown' }) && denied({ ...base, reviewedBy: 'agent:desk' }) && denied({ ...base, redaction: { complete: false, reviewedBy: 'redactor' } }) && denied({ ...base, redaction: { complete: true, reviewedBy: 'system' } }));
ok('provider output is refused even if a person confirmed or corrected it', denied({ ...base, modelOutput: true, label: 'human-confirmed' }) && denied({ ...base, modelOutput: true, label: 'human-corrected' }));
ok('an existing real copy is flagged for removal on withdrawal or expiry', review({ ...base, alreadyKept: true, consent: { ...base.consent!, withdrawnAt: now } }).removeExistingCopy && review({ ...base, alreadyKept: true }, now + 30 * day).removeExistingCopy);
ok('unknown or conflicting origin never becomes a made-up example by its filename', trainingPageKind({ kind: 'made-up', simulated: true, generatorManifest: 'MADE-UP-001' }, ['synthetic-training']) === 'unverified' && denied({ ...base, page: { ...base.page, madeUpLabel: true } }));
const made: TrainingReview = { ...base, page: { kind: 'made-up', simulated: true, madeUpLabel: true, generatorManifest: 'synthetic-training', lineage: ['training-root'], lineageComplete: true, duplicateCheck: 'clear' }, label: 'generated-truth', reviewedBy: undefined, consent: undefined, program: undefined, keptAt: undefined };
ok('a separately catalogued made-up training example is labelled and eligible for review only', review(made).kind === 'made-up' && review(made).eligibleForFutureReview && !review(made).mayCollect);
ok('missing proof, a non-catalogued generator, and a model label cannot be treated as made-up truth', denied({ ...made, page: { ...made.page, madeUpLabel: false } }) && denied({ ...made, page: { ...made.page, generatorManifest: 'unknown' } }) && denied({ ...made, modelOutput: true }));
ok('unknown lineage, missing catalogue, or an unchecked duplicate fails closed', denied({ ...made, page: { ...made.page, lineageComplete: false } }) && denied({ ...made, heldOutCatalogueComplete: false }) && denied({ ...made, heldOutCatalogueComplete: 'yes' as unknown as boolean }) && denied({ ...made, page: { ...made.page, duplicateCheck: 'unknown' } }));
const pages = freightPages(1370);
ok('all one hundred existing labelled made-up pages remain held out, including derived scans', pages.length === 100 && pages.every(p => {
  const input: TrainingReview = { ...made, heldOutLineages: [], page: { ...made.page, simulated: p.simulated, generatorManifest: FREIGHT_TEST_MANIFEST, lineage: [FREIGHT_TEST_MANIFEST, p.id, `${p.id}-scan`] } };
  return review(input).kind === 'made-up' && denied(input) && review(input).reasons.some(r => /held-out/.test(r));
}));
ok('a held-out real document cannot enter training through a crop or an omitted duplicate check', denied({ ...base, page: { ...base.page, lineage: ['freight-test-1370', 'crop'] } }) && denied({ ...base, page: { ...base.page, duplicateCheck: 'match' } }));
ok('a missing or invalid review time never grants eligibility', denied({ ...base, keptAt: NaN }) && !review(base, 0).eligibleForFutureReview && !review(base, NaN).eligibleForFutureReview);
done();
