// CBAM data pack for exporters to the EU (#513, first slice).
//
// What this is: per export shipment, the goods line an EU importer asks for (CN code, quantity, country of
// origin, producing installation), the producing installation's own emissions answer kept as an event with its
// method, period and source, and a per-importer pack for a calendar quarter or year with a source on every
// figure. The pack is assembled here, in pure code, so the screen, the CSV and the Markdown all read one
// definition (rule 9).
//
// Accuracy guards, from the issue and held in code:
//   - Embedded emissions are those of producing the goods at the installation, not of transporting them.
//     Transport emissions are never read here and never added to a pack figure; the pack says so.
//   - Nothing is presented as verified unless an answer records who verified it and when. A default value
//     can never be recorded as verified, and defaults are marked as defaults on every row and subtotal.
//   - Actual and default figures are subtotalled separately, never added into one total (rule 10), and a
//     line with no usable answer contributes no emissions figure at all: it is a named gap, not a zero.
//   - An answer only applies to a line it covers: same installation, same unit, a CN code that covers the
//     line's, and a period that covers the export date. Anything else is a gap that says why.
//   - Simulated figures say so (rule 8): a line or answer recorded in the sandbox carries `simulated`.
//
// Not in this slice: collecting answers from producers by link (that needs a database function and a public
// page, like the rate-request links in raterequest.ts; code session), and reading CN codes off shipment
// documents automatically. Answers are typed in by a person from what the producer sent, with its source.
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';

export const CBAM_UNITS = ['tonnes', 'kg', 'MWh'] as const;
export type CbamUnit = (typeof CBAM_UNITS)[number];

/** How an emissions figure was arrived at: the installation's own actuals, or a default value. */
export type CbamBasis = 'actual' | 'default';

export interface CbamLine {
  id: string;
  /** the shipment this line travelled on, as written on its documents */
  shipmentRef: string;
  /** the EU importer the pack is for, as the exporter names them */
  importer: string;
  /** CN code, digits only; 8 is the full code, shorter is kept but flagged in the pack */
  cnCode: string;
  quantity: number;
  unit: CbamUnit;
  /** country of origin, two letters */
  originCountry: string;
  installationId: string;
  installationName: string;
  /** export date, YYYY-MM-DD; the pack period is counted on this */
  exportDate: string;
  /** where these figures came from, e.g. "Shipping bill 1234 dated 2026-02-01" */
  source: string;
  simulated?: boolean;
}

export type CbamVerification =
  | { status: 'not-verified' }
  | { status: 'verified'; verifier: string; verifiedOn: string };

export interface CbamAnswer {
  id: string;
  installationId: string;
  /** the goods this answer covers; absent means every good from the installation */
  cnCode?: string;
  /** the period the figures describe, YYYY-MM-DD, both ends included */
  periodFrom: string;
  periodTo: string;
  /** tonnes of CO2e per unit of goods, direct emissions at the installation */
  directTco2ePerUnit: number;
  /** tonnes of CO2e per unit, indirect (bought electricity); absent when the producer did not give it */
  indirectTco2ePerUnit?: number;
  unit: CbamUnit;
  basis: CbamBasis;
  /** how the producer worked it out, in their words or the method they named */
  method: string;
  /** where the answer came from, e.g. "Producer statement dated 2026-03-15" */
  source: string;
  verification: CbamVerification;
  simulated?: boolean;
}

export type CbamEvent =
  | { type: 'CBAM_LINE_SET'; lineId: string; line: CbamLine | null }
  | { type: 'CBAM_ANSWER_SET'; answerId: string; answer: CbamAnswer | null };

export const CBAM_EVENT_FAMILY: Record<CbamEvent['type'], FamilyId> = {
  CBAM_LINE_SET: 'reference', CBAM_ANSWER_SET: 'reference',
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max;
export const cleanCn = (s: string) => s.replace(/[\s.]/g, '');
const cnOk = (s: string) => /^\d{4}$|^\d{6}$|^\d{8}$/.test(cleanCn(s));

export function lineErrors(l: Partial<CbamLine>): string[] {
  const e: string[] = [];
  if (!text(l.id, 60)) e.push('The line needs an id.');
  if (!text(l.shipmentRef, 80)) e.push('Give the shipment reference.');
  if (!text(l.importer, 120)) e.push('Name the EU importer.');
  if (!l.cnCode || !cnOk(l.cnCode)) e.push('The CN code must be 4, 6 or 8 digits.');
  if (!(typeof l.quantity === 'number' && Number.isFinite(l.quantity) && l.quantity > 0 && l.quantity <= 1e9)) e.push('The quantity must be above zero.');
  if (!l.unit || !CBAM_UNITS.includes(l.unit)) e.push('Choose the quantity unit.');
  if (!l.originCountry || !/^[A-Za-z]{2}$/.test(l.originCountry.trim())) e.push('The country of origin is two letters, e.g. IN.');
  if (!text(l.installationId, 60)) e.push('Give the producing installation an id.');
  if (!text(l.installationName, 160)) e.push('Name the producing installation.');
  if (!l.exportDate || !isDate(l.exportDate)) e.push('The export date must be a real date.');
  if (!text(l.source, 240)) e.push('Say where these figures came from.');
  return e;
}

export function answerErrors(a: Partial<CbamAnswer>): string[] {
  const e: string[] = [];
  if (!text(a.id, 60)) e.push('The answer needs an id.');
  if (!text(a.installationId, 60)) e.push('Say which installation answered.');
  if (a.cnCode != null && a.cnCode !== '' && !cnOk(a.cnCode)) e.push('The CN code must be 4, 6 or 8 digits, or left blank for all goods.');
  if (!a.periodFrom || !isDate(a.periodFrom) || !a.periodTo || !isDate(a.periodTo)) e.push('The period needs real start and end dates.');
  else if (a.periodFrom > a.periodTo) e.push('The period ends before it starts.');
  if (!(typeof a.directTco2ePerUnit === 'number' && Number.isFinite(a.directTco2ePerUnit) && a.directTco2ePerUnit >= 0 && a.directTco2ePerUnit <= 1e6)) e.push('Direct emissions per unit must be zero or more, in tonnes of CO2e.');
  if (a.indirectTco2ePerUnit != null && !(Number.isFinite(a.indirectTco2ePerUnit) && a.indirectTco2ePerUnit >= 0 && a.indirectTco2ePerUnit <= 1e6)) e.push('Indirect emissions per unit must be zero or more, in tonnes of CO2e.');
  if (!a.unit || !CBAM_UNITS.includes(a.unit)) e.push('Choose the unit the figures are per.');
  if (a.basis !== 'actual' && a.basis !== 'default') e.push('Say whether the figures are actuals or default values.');
  if (!text(a.method, 400)) e.push('Say how the producer worked the figures out.');
  if (!text(a.source, 240)) e.push('Say where the answer came from.');
  const v = a.verification;
  if (!v || (v.status !== 'not-verified' && v.status !== 'verified')) e.push('Say whether the figures are verified.');
  else if (v.status === 'verified') {
    if (a.basis === 'default') e.push('A default value cannot be recorded as verified.');
    if (!text(v.verifier, 160)) e.push('Name who verified the figures.');
    if (!v.verifiedOn || !isDate(v.verifiedOn)) e.push('Give the date the figures were verified.');
  }
  return e;
}

const cleanLine = (l: CbamLine): CbamLine => ({
  ...l, shipmentRef: l.shipmentRef.trim(), importer: l.importer.trim(), cnCode: cleanCn(l.cnCode),
  originCountry: l.originCountry.trim().toUpperCase(), installationId: l.installationId.trim(),
  installationName: l.installationName.trim(), source: l.source.trim(),
});
const cleanAnswer = (a: CbamAnswer): CbamAnswer => ({
  ...a, installationId: a.installationId.trim(), cnCode: a.cnCode ? cleanCn(a.cnCode) : undefined,
  method: a.method.trim(), source: a.source.trim(),
});

/** The event that saves a line, checked; throws with every reason when it cannot be saved. */
export function lineEvent(l: CbamLine): Extract<CbamEvent, { type: 'CBAM_LINE_SET' }> {
  const clean = cleanLine(l);
  const errs = lineErrors(clean);
  if (errs.length) throw new Error(errs.join(' '));
  return { type: 'CBAM_LINE_SET', lineId: clean.id, line: clean };
}
export function answerEvent(a: CbamAnswer): Extract<CbamEvent, { type: 'CBAM_ANSWER_SET' }> {
  const clean = cleanAnswer(a);
  const errs = answerErrors(clean);
  if (errs.length) throw new Error(errs.join(' '));
  return { type: 'CBAM_ANSWER_SET', answerId: clean.id, answer: clean };
}

export interface CbamState {
  lines: CbamLine[];
  answers: CbamAnswer[];
  /** when each surviving record was last written, and by whom, for the source trail */
  lineTrail: Map<string, { at: number; by: string }>;
  answerTrail: Map<string, { at: number; by: string }>;
}

/** Latest write per id wins; a null write removes it. Invalid stored records are dropped, never repaired. */
export function projectCbam(events: KernelEvent[]): CbamState {
  const lines = new Map<string, CbamLine | null>();
  const answers = new Map<string, CbamAnswer | null>();
  const lineTrail = new Map<string, { at: number; by: string }>();
  const answerTrail = new Map<string, { at: number; by: string }>();
  // only these types are read below; filtering first keeps their order and
  // avoids sorting the whole log (#1472)
  const sorted = events
    .filter((e) => e.type === 'CBAM_LINE_SET' || e.type === 'CBAM_ANSWER_SET')
    .sort((x, y) => x.recordedAt - y.recordedAt || x.id.localeCompare(y.id));
  for (const e of sorted) {
    if (e.type === 'CBAM_LINE_SET') {
      lines.set(e.lineId, e.line && !lineErrors(e.line).length ? cleanLine(e.line) : null);
      lineTrail.set(e.lineId, { at: e.recordedAt, by: e.actor });
    } else if (e.type === 'CBAM_ANSWER_SET') {
      answers.set(e.answerId, e.answer && !answerErrors(e.answer).length ? cleanAnswer(e.answer) : null);
      answerTrail.set(e.answerId, { at: e.recordedAt, by: e.actor });
    }
  }
  const byDate = (a: CbamLine, b: CbamLine) => a.exportDate.localeCompare(b.exportDate) || a.shipmentRef.localeCompare(b.shipmentRef);
  return {
    lines: [...lines.values()].filter((x): x is CbamLine => !!x).sort(byDate),
    answers: [...answers.values()].filter((x): x is CbamAnswer => !!x),
    lineTrail, answerTrail,
  };
}

// ---------- periods (calendar, as EU importers declare) ----------
export interface CbamPeriod { from: string; to: string; label: string }
export const yearPeriod = (year: number): CbamPeriod => ({ from: `${year}-01-01`, to: `${year}-12-31`, label: `${year}` });
export function quarterPeriod(year: number, q: 1 | 2 | 3 | 4): CbamPeriod {
  const m = (q - 1) * 3 + 1;
  const last = new Date(Date.UTC(year, m + 2, 0)).getUTCDate();
  const mm = (n: number) => String(n).padStart(2, '0');
  return { from: `${year}-${mm(m)}-01`, to: `${year}-${mm(m + 2)}-${mm(last)}`, label: `${year} Q${q}` };
}

// ---------- the pack ----------
export interface CbamPackRow {
  line: CbamLine;
  answer: CbamAnswer | null;
  /** tonnes of CO2e for this line; null when no answer covers it (a gap, never a zero) */
  directTco2e: number | null;
  indirectTco2e: number | null;
  embeddedTco2e: number | null;
  basis: CbamBasis | null;
  verification: string;
  gaps: string[];
}
export interface CbamPack {
  importer: string;
  period: CbamPeriod;
  generatedAt: number;
  rows: CbamPackRow[];
  totals: {
    lines: number;
    withAnswer: number;
    actualLines: number;
    defaultLines: number;
    missingLines: number;
    verifiedLines: number;
    notVerifiedLines: number;
    /** embedded subtotals kept apart by basis (rule 10); there is deliberately no combined total */
    embeddedActualTco2e: number;
    embeddedDefaultTco2e: number;
    /** lines whose answer gave no indirect figure, so their embedded figure is direct only */
    indirectMissingLines: number;
  };
  /** true only when every line has a covering answer and no row has a gap */
  complete: boolean;
  simulated: boolean;
  notes: string[];
}

export const CBAM_SCOPE_NOTE =
  'Embedded emissions are those of producing the goods at the installation named on each row. They do not include transporting the goods, and no transport figure is included in this pack.';
export const CBAM_VERIFICATION_NOTE =
  'A row is shown as verified only where the producer\u2019s answer records who verified it and when. Every other row is not verified. Default values are marked as defaults.';

const covers = (a: CbamAnswer, l: CbamLine) =>
  a.installationId === l.installationId && a.unit === l.unit &&
  (!a.cnCode || l.cnCode.startsWith(a.cnCode)) &&
  a.periodFrom <= l.exportDate && l.exportDate <= a.periodTo;

function rowGaps(l: CbamLine, answers: CbamAnswer[], answer: CbamAnswer | null): string[] {
  const gaps: string[] = [];
  if (l.cnCode.length !== 8) gaps.push(`CN code ${l.cnCode} is ${l.cnCode.length} digits, not the full 8.`);
  if (!answer) {
    const same = answers.filter((a) => a.installationId === l.installationId);
    if (!same.length) gaps.push(`No emissions answer from ${l.installationName}.`);
    else if (!same.some((a) => a.unit === l.unit)) gaps.push(`The answer from ${l.installationName} is per ${same[0].unit}, but this line is in ${l.unit}.`);
    else if (!same.some((a) => !a.cnCode || l.cnCode.startsWith(a.cnCode))) gaps.push(`No answer from ${l.installationName} covers CN code ${l.cnCode}.`);
    else gaps.push(`No answer from ${l.installationName} covers the export date ${l.exportDate} (periods on record: ${same.map((a) => `${a.periodFrom} to ${a.periodTo}`).join('; ')}).`);
  } else if (answer.indirectTco2ePerUnit == null) {
    gaps.push('Indirect emissions were not given; the embedded figure is direct only.');
  }
  return gaps;
}

export function buildCbamPack(
  state: Pick<CbamState, 'lines' | 'answers'>,
  importer: string,
  period: CbamPeriod,
  generatedAt: number,
): CbamPack {
  const answers = state.answers.map(cleanAnswer);
  const rows: CbamPackRow[] = state.lines.map(cleanLine)
    .filter((l) => l.importer === importer && period.from <= l.exportDate && l.exportDate <= period.to)
    .map((line) => {
      // the most specific covering answer wins (longest CN code), then the latest period start
      const answer = answers.filter((a) => covers(a, line))
        .sort((x, y) => (y.cnCode?.length ?? 0) - (x.cnCode?.length ?? 0) || y.periodFrom.localeCompare(x.periodFrom))[0] ?? null;
      const direct = answer ? line.quantity * answer.directTco2ePerUnit : null;
      const indirect = answer?.indirectTco2ePerUnit != null ? line.quantity * answer.indirectTco2ePerUnit : null;
      return {
        line, answer,
        directTco2e: direct, indirectTco2e: indirect,
        embeddedTco2e: direct == null ? null : direct + (indirect ?? 0),
        basis: answer?.basis ?? null,
        verification: !answer ? 'Not verified (no answer)'
          : answer.verification.status === 'verified' ? `Verified by ${answer.verification.verifier} on ${answer.verification.verifiedOn}`
          : 'Not verified',
        gaps: rowGaps(line, answers, answer),
      };
    });
  const sum = (basis: CbamBasis) => rows.filter((r) => r.basis === basis).reduce((s, r) => s + (r.embeddedTco2e ?? 0), 0);
  const simulated = rows.some((r) => r.line.simulated || r.answer?.simulated);
  const notes = [CBAM_SCOPE_NOTE, CBAM_VERIFICATION_NOTE];
  if (rows.some((r) => r.basis === 'default')) notes.push('Rows marked "default" use default values, not the installation\u2019s actual emissions. Actual and default subtotals are kept apart and are not added together.');
  if (rows.some((r) => !r.answer)) notes.push('Rows with no covering answer carry no emissions figure. They are listed as gaps, not as zero.');
  if (simulated) notes.push('Simulated figures: some rows in this pack are practice data, not real shipments or producer answers.');
  return {
    importer, period, generatedAt, rows,
    totals: {
      lines: rows.length,
      withAnswer: rows.filter((r) => r.answer).length,
      actualLines: rows.filter((r) => r.basis === 'actual').length,
      defaultLines: rows.filter((r) => r.basis === 'default').length,
      missingLines: rows.filter((r) => !r.answer).length,
      verifiedLines: rows.filter((r) => r.answer?.verification.status === 'verified').length,
      notVerifiedLines: rows.filter((r) => r.answer && r.answer.verification.status !== 'verified').length,
      embeddedActualTco2e: sum('actual'),
      embeddedDefaultTco2e: sum('default'),
      indirectMissingLines: rows.filter((r) => r.answer && r.indirectTco2e == null).length,
    },
    complete: rows.length > 0 && rows.every((r) => r.answer && !r.gaps.length),
    simulated, notes,
  };
}

/** The queues the pack rows table filters by (#1968): the same answer, basis, verification and gaps facts each row states. */
export type CbamRowQueue = 'attention' | 'noanswer' | 'default' | 'notverified' | 'nogaps' | 'all';
export function filterPackRows(rows: CbamPackRow[], queue: CbamRowQueue): CbamPackRow[] {
  if (queue === 'all') return rows;
  if (queue === 'attention') return rows.filter((r) => r.gaps.length > 0);
  if (queue === 'noanswer') return rows.filter((r) => !r.answer);
  if (queue === 'default') return rows.filter((r) => r.basis === 'default');
  if (queue === 'notverified') return rows.filter((r) => r.answer && r.answer.verification.status !== 'verified');
  return rows.filter((r) => r.answer && !r.gaps.length);
}

const num = (n: number | null) => (n == null ? '' : String(Math.round(n * 1e6) / 1e6));
const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** The pack as CSV. Basis, verification, sources and gaps travel in the file, so a default cannot lose its mark. */
export function cbamPackCsv(pack: CbamPack): string {
  const head = ['Importer', 'Period', 'Shipment reference', 'Export date', 'CN code', 'Quantity', 'Unit', 'Country of origin',
    'Producing installation', 'Direct emissions (t CO2e)', 'Indirect emissions (t CO2e)', 'Embedded emissions (t CO2e)',
    'Basis (actual or default)', 'Verification', 'Method', 'Answer period', 'Line source', 'Answer source', 'Gaps', 'Simulated'];
  const rows = pack.rows.map((r) => [
    pack.importer, pack.period.label, r.line.shipmentRef, r.line.exportDate, r.line.cnCode, num(r.line.quantity), r.line.unit,
    r.line.originCountry, r.line.installationName, num(r.directTco2e), num(r.indirectTco2e), num(r.embeddedTco2e),
    r.basis ?? 'no answer', r.verification, r.answer?.method ?? '', r.answer ? `${r.answer.periodFrom} to ${r.answer.periodTo}` : '',
    r.line.source, r.answer?.source ?? '', r.gaps.join(' '), r.line.simulated || r.answer?.simulated ? 'simulated' : '',
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

export function cbamPackMarkdown(pack: CbamPack): string {
  const t = pack.totals;
  const lines = [
    `# CBAM data pack: ${pack.importer}, ${pack.period.label}`,
    '',
    `Generated ${new Date(pack.generatedAt).toISOString().slice(0, 10)}. Period ${pack.period.from} to ${pack.period.to}, counted on export date.`,
    pack.complete ? 'Every line has a covering producer answer and no gaps.' : 'This pack is not complete: see the gaps on each row.',
    '',
    ...pack.notes.map((n) => `- ${n}`),
    '',
    '| Shipment | Export date | CN code | Quantity | Origin | Installation | Embedded (t CO2e) | Basis | Verification | Sources | Gaps |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...pack.rows.map((r) => `| ${r.line.shipmentRef} | ${r.line.exportDate} | ${r.line.cnCode} | ${num(r.line.quantity)} ${r.line.unit} | ${r.line.originCountry} | ${r.line.installationName} | ${num(r.embeddedTco2e) || 'not given'} | ${r.basis ?? 'no answer'} | ${r.verification} | ${r.line.source}${r.answer ? `; ${r.answer.source} (method: ${r.answer.method}; period ${r.answer.periodFrom} to ${r.answer.periodTo})` : ''} | ${r.gaps.join(' ') || 'none'} |`),
    '',
    `Lines: ${t.lines} (${t.actualLines} actual, ${t.defaultLines} default, ${t.missingLines} with no answer; ${t.verifiedLines} verified, ${t.notVerifiedLines} not verified).`,
    `Embedded subtotal, actual basis: ${num(t.embeddedActualTco2e)} t CO2e. Embedded subtotal, default basis: ${num(t.embeddedDefaultTco2e)} t CO2e. These subtotals are not added together.`,
    ...(t.indirectMissingLines ? [`${t.indirectMissingLines} line(s) have no indirect figure; their embedded figure is direct only.`] : []),
    '',
  ];
  return lines.join('\n');
}
