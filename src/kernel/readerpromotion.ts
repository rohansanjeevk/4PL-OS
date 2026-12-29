// Reader promotion gate (#1370, part 3). A candidate document reader may replace the current one only
// when both were scored on the same held-out made-up set, the candidate is better overall, and it is no
// worse on any document type. This is a decision on supplied scores only: it runs no reader, calls no
// model, collects nothing and deploys nothing. Made-up pages flatter every reader, so a pass here is
// never proof of performance on real documents.

/** The score shape the freight-page harness reports (tests/synth/freightpages.ts). */
export interface ReaderScore {
  amountsRight: number;
  expectedRows: number;
  missed: number;
  invented: number;
  totalsRight: number;
  pages: number;
}

export interface ReaderRun {
  /** Which reader produced these scores, e.g. 'private-rules' or a candidate model name. */
  reader: string;
  /** The held-out set both runs must share, e.g. FREIGHT_TEST_MANIFEST from kernel/trainingdata.ts. */
  manifest: string;
  /** Only the made-up held-out set may be used here; real-document scores are refused. */
  simulated: boolean;
  overall: ReaderScore;
  byKind: Record<string, ReaderScore>;
}

export interface PromotionDecision {
  /** True only when every rule below holds. A person still decides; nothing is deployed. */
  eligibleToReplace: boolean;
  deploys: false;
  /** Always present: the made-up set flatters every reader. */
  caveat: string;
  reasons: string[];
}

export const READER_PROMOTION_CAVEAT = 'Made-up pages flatter every reader: this compares readers on the held-out made-up set only and does not prove performance on real documents.';

const MEASURES = ['amountsRight', 'missed', 'invented', 'totalsRight'] as const;
type Measure = (typeof MEASURES)[number];
/** Higher is better for these; lower is better for missed and invented. */
const HIGHER: ReadonlySet<Measure> = new Set(['amountsRight', 'totalsRight']);

const count = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const hasText = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;

function scoreErrors(label: string, s: ReaderScore | undefined): string[] {
  if (!s || typeof s !== 'object') return [`${label}: the score is missing.`];
  const bad = (['amountsRight', 'expectedRows', 'missed', 'invented', 'totalsRight', 'pages'] as const).filter(k => !count(s[k]));
  if (bad.length) return [`${label}: ${bad.join(', ')} must be whole counts of zero or more.`];
  const reasons: string[] = [];
  if (s.pages === 0) reasons.push(`${label}: no pages were scored.`);
  if (s.amountsRight + s.missed !== s.expectedRows) reasons.push(`${label}: amounts right plus rows missed must equal the expected rows.`);
  if (s.totalsRight > s.pages) reasons.push(`${label}: totals right cannot exceed the pages scored.`);
  return reasons;
}

/** A run is only comparable when its per-kind scores add up to its overall score. */
function runErrors(label: string, run: ReaderRun | undefined): string[] {
  if (!run || typeof run !== 'object') return [`${label}: the run is missing.`];
  const reasons: string[] = [];
  if (!hasText(run.reader)) reasons.push(`${label}: the reader is not named.`);
  if (!hasText(run.manifest)) reasons.push(`${label}: the held-out set is not named.`);
  if (run.simulated !== true) reasons.push(`${label}: only scores from the made-up held-out set may be compared here.`);
  reasons.push(...scoreErrors(`${label} overall`, run.overall));
  const kinds = run.byKind && typeof run.byKind === 'object' ? Object.keys(run.byKind) : [];
  if (!kinds.length) reasons.push(`${label}: no document-type scores were supplied, so a type getting worse could hide in the overall score.`);
  for (const kind of kinds) reasons.push(...scoreErrors(`${label} ${kind}`, run.byKind[kind]));
  if (!reasons.length) {
    for (const k of ['amountsRight', 'expectedRows', 'missed', 'invented', 'totalsRight', 'pages'] as const) {
      const sum = kinds.reduce((a, kind) => a + run.byKind[kind][k], 0);
      if (sum !== run.overall[k]) reasons.push(`${label}: the document-type ${k} scores do not add up to the overall score.`);
    }
  }
  return reasons;
}

const worse = (measure: Measure, candidate: number, current: number) => (HIGHER.has(measure) ? candidate < current : candidate > current);
const better = (measure: Measure, candidate: number, current: number) => (HIGHER.has(measure) ? candidate > current : candidate < current);

/**
 * Decide whether a candidate reader may replace the current one (#1370 part 3): same held-out made-up
 * set, same document types with the same pages and expected rows, no type worse on any measure, and
 * strictly better overall on at least one measure with none worse. Anything else is refused with reasons.
 */
export function readerPromotion(current: ReaderRun, candidate: ReaderRun): PromotionDecision {
  const reasons = [...runErrors('Current reader', current), ...runErrors('Candidate reader', candidate)];
  if (!reasons.length) {
    if (current.reader.trim() === candidate.reader.trim()) reasons.push('The candidate is the current reader, so there is nothing to replace.');
    if (current.manifest !== candidate.manifest) reasons.push('The two readers were scored on different held-out sets, so the scores cannot be compared.');
    const currentKinds = Object.keys(current.byKind).sort();
    const candidateKinds = Object.keys(candidate.byKind).sort();
    if (currentKinds.join('\n') !== candidateKinds.join('\n')) reasons.push('The two runs cover different document types, so a type getting worse could hide.');
    else {
      for (const kind of currentKinds) {
        const a = current.byKind[kind], b = candidate.byKind[kind];
        if (a.pages !== b.pages || a.expectedRows !== b.expectedRows) reasons.push(`${kind}: the two runs scored different pages or expected rows.`);
        for (const measure of MEASURES) if (worse(measure, b[measure], a[measure])) reasons.push(`${kind}: the candidate is worse on ${measure} (${b[measure]} against ${a[measure]}).`);
      }
    }
    if (current.overall.pages !== candidate.overall.pages || current.overall.expectedRows !== candidate.overall.expectedRows)
      reasons.push('The two runs scored different numbers of pages or expected rows overall.');
    for (const measure of MEASURES)
      if (worse(measure, candidate.overall[measure], current.overall[measure]))
        reasons.push(`Overall: the candidate is worse on ${measure} (${candidate.overall[measure]} against ${current.overall[measure]}).`);
    if (!MEASURES.some(measure => better(measure, candidate.overall[measure], current.overall[measure])))
      reasons.push('Overall: the candidate is no better than the current reader on any measure, so replacing it gains nothing.');
  }
  return { eligibleToReplace: reasons.length === 0, deploys: false, caveat: READER_PROMOTION_CAVEAT, reasons };
}
