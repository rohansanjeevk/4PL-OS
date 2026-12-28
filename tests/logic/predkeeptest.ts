// Keeping what was predicted (#1447): deterministic ids, once each, only while the moment is
// recent, and the scorecard reads the kept record rather than a rebuild.
import { ok, done } from './_ok';
import { duePredictions, invoiceJudgedEvent, judgedEventId, keptId, predictionsKeptEvent, projectJudged, projectKept } from '../../src/kernel/predkeep';
import { scoreClaims } from '../../src/kernel/predscore';
import type { InvoiceState } from '../../src/kernel/audit';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { arrivals, D, H, later, ship, t0 } from './_predlog';

const planned = t0 + 10 * D;
const s = { id: 's1', plannedEta: planned, predictedEta: planned + 2 * H, actualDelivery: null, etaBy: 'learned:k1' } as unknown as ShipmentState;
const at72 = planned - 72 * H;
ok('due at the 3-day moment, with its range, coverage and predictor', (() => {
  const due = duePredictions([s], new Map(), at72 + H, () => ({ lo: planned - D, hi: planned + D, coverage: 0.8 }));
  return due.length === 1 && due[0].id === keptId('s1', 72) && due[0].lo === planned - D && due[0].coverage === 0.8 && due[0].predictor === 'learned:k1';
})());
ok('not due before its moment, nor long after it, nor once delivered or kept', duePredictions([s], new Map(), at72 - H).length === 0 && duePredictions([s], new Map(), at72 + 25 * H).length === 0 && duePredictions([{ ...s, actualDelivery: planned } as ShipmentState], new Map(), at72 + H).length === 0 && duePredictions([s], new Map([[keptId('s1', 72), {}]]), at72 + H).length === 0);
ok('the batch id is deterministic on its entries, and the first writing wins', (() => {
  const due = duePredictions([s], new Map(), at72 + H);
  const a = predictionsKeptEvent(due, at72 + H)!;
  const b = predictionsKeptEvent(due, at72 + 2 * H)!;
  const again = { ...a, recordedAt: at72 + 3 * H, kept: [{ ...due[0], predictedAt: planned + 99 * H }] } as unknown as KernelEvent;
  return a.id === b.id && projectKept([a, again]).get(keptId('s1', 72))!.predictedAt === planned + 2 * H;
})());

const inv = {
  id: 'inv1', number: 'N1', ccy: 'USD', total: 120, lines: [],
  matches: [
    { n: 1, code: 'BASE', description: '', ref: 'S1', amount: 120, status: 'over', expected: 100, variance: 20, why: '', shipmentId: 's1', legSeq: 1 },
    { n: 2, code: 'DOC', description: '', ref: 'S1', amount: 5, status: 'ok', expected: 5, variance: 0, why: '', shipmentId: 's1', legSeq: 1 },
  ],
} as unknown as InvoiceState;
const judged = invoiceJudgedEvent(inv, () => ({ card: { id: 'card1', version: 3, publishedBy: 'asha', publishedAt: t0 } }) as never, 83.5, t0 + D);
ok('an invoice judgement keeps lines, card version and exchange rate, once', judged.id === judgedEventId('inv1') && projectJudged([judged, judged]).size === 1 && (judged as unknown as { lines: { cardVersion: number }[] }).lines[0].cardVersion === 3 && (judged as unknown as { fxToInr: number }).fxToInr === 83.5);

// the scorecard reads the kept prediction (a learned one, apart when only rebuilt) and its range
const keptEv = {
  id: 'pk1', aggregateId: '_pred', shipmentId: '_pred', occurredAt: t0 + 7 * D, recordedAt: t0 + 7 * D, source: 'system', actor: 'system',
  type: 'PREDICTIONS_KEPT',
  kept: [{ id: keptId('a0', 72), shipmentId: 'a0', leadH: 72, plannedAt: t0 + 10 * D, predictedAt: t0 + 10 * D, lo: t0 + 9 * D, hi: t0 + 11 * D, coverage: 0.8, predictor: 'learned:k1' }],
} as unknown as KernelEvent;
const scored = scoreClaims([...arrivals, keptEv, judged], 'sandbox', later);
ok('a kept learned prediction is scored as said, and its range with it', scored.find((x) => x.id === 'arrival72|a0')!.fate.state === 'right' && scored.find((x) => x.id === 'keptRange|a0|72')!.fate.state === 'right');
ok('a flagged line kept as judged is open until money comes back', scored.find((x) => x.id === 'flaggedLine|inv1|1')!.fate.state === 'open' && !scored.some((x) => x.id === 'flaggedLine|inv1|2'));
const settled = { id: 'ds1', aggregateId: 'inv1', shipmentId: 's1', occurredAt: t0 + 2 * D, recordedAt: t0 + 2 * D, source: 'manual', actor: 'asha', type: 'DISPUTE_SETTLED', invoiceId: 'inv1', credit: 20 } as unknown as KernelEvent;
ok('money back makes the flagged line right', scoreClaims([...arrivals, judged, settled], 'sandbox', later).find((x) => x.id === 'flaggedLine|inv1|1')!.fate.state === 'right');
ok('cutting the log at the kept moment gives the same kept claim', (() => {
  const cut = scoreClaims([...arrivals, keptEv].filter((e) => e.recordedAt <= t0 + 7 * D), 'sandbox', t0 + 7 * D);
  return cut.find((x) => x.id === 'keptRange|a0|72')!.said === scored.find((x) => x.id === 'keptRange|a0|72')!.said;
})());
void ship;
done();
