// Document-reader training data (#1370). This is a review of supplied metadata, not a collection, consent,
// redaction, deletion or training service. The owner and a lawyer have not approved a live program.
// Never put document text, names, addresses, GSTINs, account details or references in these metadata records.

/** Nothing here can turn on a collection or sharing path. */
export const DOCUMENT_TRAINING_COLLECTION_ENABLED = false;
export const DOCUMENT_TRAINING_PURPOSE = 'document-reader-training';
/** The #1370 test generator and everything derived from it remain outside training. */
export const FREIGHT_TEST_MANIFEST = 'freight-test-1370';
export type PageKind = 'made-up' | 'real' | 'unverified';

export interface PageProvenance {
  /** An explicit declaration, not a guess from the file name or the document's contents. */
  kind?: PageKind;
  simulated?: boolean;
  /** A made-up page needs a visible made-up label and a known generator manifest. */
  madeUpLabel?: boolean;
  generatorManifest?: string;
  /** A real page needs the team that controls it. */
  teamId?: string;
  /** Every source and derived variant must be traced, including the parent of a crop or scan. */
  lineage?: string[];
  lineageComplete?: boolean;
  duplicateCheck?: 'clear' | 'match' | 'unknown';
}

export interface DocumentTrainingConsent {
  teamId: string;
  purpose: string;
  termsVersion: string;
  by: string;
  role: string;
  agreedAt: number;
  expiresAt: number;
  withdrawnAt?: number;
}

export interface TrainingReview {
  page: PageProvenance;
  /** No provider-generated output, even when a person later accepts it. */
  modelOutput: boolean;
  label: 'generated-truth' | 'human-confirmed' | 'human-corrected' | 'unknown';
  reviewedBy?: string;
  redaction?: { complete: boolean; reviewedBy: string };
  /** A source catalogue, not a label on the page, says which made-up manifests are known. */
  madeUpManifests: readonly string[];
  /** The complete held-out catalogue includes source documents and all known variants. */
  heldOutLineages: readonly string[];
  heldOutCatalogueComplete: boolean;
  consent?: DocumentTrainingConsent;
  /** These are proposed approvals only: this function cannot authenticate them. */
  program?: { ownerApproved: boolean; legalApproved: boolean; termsVersion: string; maxRetentionMs: number };
  /** When the proposed copy would be made; no date means no approved retention window. */
  keptAt?: number;
  /** Whether a copy already exists, so an invalid or expired basis can be flagged for removal. */
  alreadyKept?: boolean;
}

export interface TrainingDecision {
  kind: PageKind;
  /** A policy review only. It is not permission to collect or use the document. */
  eligibleForFutureReview: boolean;
  mayCollect: false;
  /** An existing copy needs removal when its basis is withdrawn or its window has ended. */
  removeExistingCopy: boolean;
  /** No default period: the earlier of the approved limit and the team's consent expiry. */
  keepUntil?: number;
  reasons: string[];
}

const hasText = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;
const human = (x: unknown): x is string => hasText(x) && !/^(system|sim|desk:|agent:)/i.test(x.trim());
const time = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0;

/** A declaration without its independent catalogue or with conflicting marks is unverified. */
export function trainingPageKind(page: PageProvenance, madeUpManifests: readonly string[]): PageKind {
  if (page.kind === 'real' && page.simulated === false && page.madeUpLabel !== true && !hasText(page.generatorManifest) && hasText(page.teamId)) return 'real';
  if (page.kind === 'made-up' && page.simulated === true && page.madeUpLabel === true && !hasText(page.teamId) && hasText(page.generatorManifest) && Array.isArray(madeUpManifests) && madeUpManifests.includes(page.generatorManifest)) return 'made-up';
  return 'unverified';
}

/**
 * Assess metadata for a possible future training program. Inputs are attestations, not proof: a future service
 * must authenticate the admin and approvals, verify the source and redaction, enforce retention and withdrawal,
 * and keep test pages and derivatives out. No content is read or retained by this function.
 */
export function reviewTrainingData(input: TrainingReview, now: number): TrainingDecision {
  const reasons: string[] = [];
  const page = input.page ?? {};
  const kind = trainingPageKind(page, input.madeUpManifests ?? []);
  if (!time(now)) reasons.push('The review time is missing or invalid.');
  if (kind === 'unverified') reasons.push('The page origin is unverified or its real and made-up marks conflict.');
  if (input.modelOutput !== false) reasons.push('Model-generated answers cannot be training labels.');
  if (input.heldOutCatalogueComplete !== true || !Array.isArray(input.heldOutLineages) || !Array.isArray(page.lineage) || !page.lineage.length || !page.lineage.every(hasText) || page.lineageComplete !== true || page.duplicateCheck !== 'clear')
    reasons.push('Complete provenance and a clear held-out duplicate check are required.');
  else if (page.generatorManifest === FREIGHT_TEST_MANIFEST || page.lineage.includes(FREIGHT_TEST_MANIFEST) || page.lineage.some(id => input.heldOutLineages.includes(id))) reasons.push('A held-out test page or its derivative cannot be used for training.');

  let keepUntil: number | undefined;
  let consentActive = false;
  if (kind === 'made-up') {
    if (input.label !== 'generated-truth' && !((input.label === 'human-confirmed' || input.label === 'human-corrected') && human(input.reviewedBy)))
      reasons.push('A made-up example needs its generator truth or a person’s confirmed or corrected label.');
  } else if (kind === 'real') {
    if ((input.label !== 'human-confirmed' && input.label !== 'human-corrected') || !human(input.reviewedBy)) reasons.push('A person must confirm or correct the real example.');
    if (input.redaction?.complete !== true || !human(input.redaction.reviewedBy)) reasons.push('A person must review removal of identifiers and other sensitive information.');
    const p = input.program, c = input.consent;
    if (!p || p.ownerApproved !== true || p.legalApproved !== true || !hasText(p.termsVersion) || !time(p.maxRetentionMs)) reasons.push('The owner and lawyer must approve the terms and a retention limit.');
    consentActive = !!(p && c && c.teamId === page.teamId && c.purpose === DOCUMENT_TRAINING_PURPOSE && c.termsVersion === p.termsVersion && hasText(p.termsVersion) && c.role === 'admin' && human(c.by) && time(c.agreedAt) && time(c.expiresAt) && time(now) && c.agreedAt <= now && c.expiresAt > now && c.expiresAt > c.agreedAt && (c.withdrawnAt === undefined || (time(c.withdrawnAt) && c.withdrawnAt > now)));
    if (!consentActive) reasons.push('Current, separate document-training consent from the team’s admin is required.');
    if (p && p.ownerApproved === true && p.legalApproved === true && consentActive && time(p.maxRetentionMs) && time(input.keptAt) && time(now) && input.keptAt <= now && c && time(c.agreedAt) && input.keptAt >= c.agreedAt && time(c.expiresAt)) {
      const limit = input.keptAt + p.maxRetentionMs;
      if (Number.isSafeInteger(limit)) keepUntil = Math.min(limit, c.expiresAt);
    }
    if (keepUntil === undefined || keepUntil <= now) reasons.push('The approved retention window is missing or has ended.');
  }
  const removeExistingCopy = input.alreadyKept === true && reasons.length > 0;
  return { kind, eligibleForFutureReview: reasons.length === 0, mayCollect: false, removeExistingCopy, ...(keepUntil === undefined ? {} : { keepUntil }), reasons };
}
