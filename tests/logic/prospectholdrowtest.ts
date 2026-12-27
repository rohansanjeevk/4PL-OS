import { ok, done } from './_ok';
import { sampleProspect } from '../../src/kernel/prospectsample';
import { auditProspect, guessProspect, refKey } from '../../src/kernel/prospect';
const now = Date.UTC(2026, 11, 20, 6), sample = sampleProspect(now);
const report = auditProspect(guessProspect(sample, true), now);
const holds = report.queries.filter(q => q.kind === 'hold');
const multi = holds.find(q => {
  const lines = sample.invoices.filter(r => r[0] === q.invoice);
  return new Set(lines.map(r => r[3])).size > 1;
});
ok('the synthetic sample contains a hold on a multi-shipment invoice', !!multi);
ok('the hold points to a source line for its own shipment', !!multi && multi.row != null && refKey(sample.invoices[multi.row - 1][3]) === refKey(multi.ref));
ok('each hold with a known source row matches its invoice and reference', holds.every(q => q.row == null || (sample.invoices[q.row - 1][0] === q.invoice && refKey(sample.invoices[q.row - 1][3]) === refKey(q.ref))));
done();
