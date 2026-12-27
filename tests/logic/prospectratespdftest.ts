// Rate agreements as PDFs in the free audit (#1402), with made-up agreements only.
import { ok, done } from './_ok';
import { placedPages } from './_pdf';
import { sampleRatePdfs } from '../../src/kernel/prospectratespdfsample';
import { canConfirmRates, checkRates, rateRows, readRatesPdf, type PdfAgreement } from '../../src/kernel/prospectratespdf';
import { auditProspect, guessProspect, readProspectRates, type ProspectReport } from '../../src/kernel/prospect';
import { sampleProspect } from '../../src/kernel/prospectsample';

const now = Date.UTC(2026, 11, 19, 6, 30);
const pack = sampleProspect(now);
const read: PdfAgreement[] = [];
for (const s of sampleRatePdfs(now)) read.push(readRatesPdf(s.name, await placedPages(s.bytes)));
const audit = (all: PdfAgreement[]) => {
  const t = rateRows(all);
  const rates = readProspectRates(t.rows, t.map);
  return { rates, report: auditProspect({ ...guessProspect(pack, true), rates: rates.items }, now) };
};
const answered = read.map((a) => ({ ...a, others: a.others ?? ('none' as const) }));
const list = (r: ProspectReport) => r.findings.map((f) => [f.kind, f.invoice, f.ref, f.row, f.billed.toFixed(2), f.expected?.toFixed(2), f.recoverable.toFixed(2), f.ccy].join(' ')).sort();
const viaExcel = auditProspect(guessProspect(pack, true), now);
const viaPdf = audit(answered);
const a = list(viaExcel);
const b = list(viaPdf.report);
ok('ready', canConfirmRates(answered), JSON.stringify(checkRates(answered)));
ok('the agreements as PDFs give the same findings as the same rates in Excel', a.length > 10 && JSON.stringify(a) === JSON.stringify(b), `${a.length} ${b.length}; Excel only: ${a.filter((x) => !b.includes(x)).slice(0, 5).join(' | ')}; PDF only: ${b.filter((x) => !a.includes(x)).slice(0, 5).join(' | ')}`);
const un = (r: ProspectReport) => JSON.stringify([r.billedInr, r.checkedInr, r.recoverableInr, r.unchecked, r.queries, r.lineErrors]);
ok('and the same amounts checked, recoverable and not checked', un(viaExcel) === un(viaPdf.report));
done();
