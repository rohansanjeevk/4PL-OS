// The free invoice check on freight files as companies keep them (#1628): each file's answer was worked out by hand first.
import { ORDINARY } from './_ordinaryfiles';
import { auditProspect, guessProspect } from '../../src/kernel/prospect';
import { ok, done } from './_ok';

const NOW = Date.UTC(2026, 11, 28);
for (const o of ORDINARY) {
  const pack = guessProspect({ invoices: o.invoices, rates: o.rates }, false);
  const errors = [...pack.errors.invoices, ...pack.errors.rates].map((e) => `${e.row}: ${e.msg}`);
  ok(`${o.name}: every row is read`, !errors.length && pack.lines.length === o.answer.lines, `${pack.lines.length} lines; ${errors.join('; ')}`);
  const r = auditProspect({ ...pack, listsAll: o.listsAll }, NOW);
  const key = (x: readonly (string | number)[]) => x.join(' ');
  const same = (a: string[], b: string[]) => a.slice().sort().join('|') === b.slice().sort().join('|');
  const found = r.findings.map((f) => key([f.invoice, f.kind, f.recoverable]));
  ok(`${o.name}: what can be claimed is right`, same(found, o.answer.found.map(key)), found.join(' | '));
  const asked = r.queries.filter((q) => q.kind !== 'hold' && q.kind !== 'sent-twice').map((q) => key([q.invoice, q.amount]));
  ok(`${o.name}: what is asked about is right`, same(asked, (o.answer.asked ?? []).map(key)), r.queries.map((q) => `${q.invoice} ${q.kind} ${q.amount} ${q.why}`).join(' | '));
  const why = (o.answer.notChecked ?? []).map(([reason, n]) => ({ reason, n, got: r.unchecked.filter((u) => u.reason.startsWith(reason)).length }));
  ok(`${o.name}: what is not checked says why`, why.every((x) => x.n === x.got) && (!!o.answer.withheld || r.unchecked.length === why.reduce((a, x) => a + x.n, 0)), r.unchecked.map((u) => `${u.invoice} ${u.charge}: ${u.reason}`).join(' | '));
  ok(`${o.name}: ${o.answer.withheld ? 'no figure is given, with the cause' : 'the result stands'}`, o.answer.withheld ? o.answer.withheld.test(`${r.held?.cause} ${r.held?.fix}`) && r.recoverableInr === 0 && r.byCarrier.every((c) => !c.recoverableInr) : !r.held, JSON.stringify(r.held));
}
done();
