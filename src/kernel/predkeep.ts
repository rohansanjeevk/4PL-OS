// Keeping what the app predicted (#1447, page and kernel side): two events so the scorecard
// (predscore.ts) can score what was actually said, not a rebuild with today’s contract and rates.
//
//   PREDICTIONS_KEPT  in batches: for each shipment, once 3 days and once 1 day before its planned
//                     delivery, the predicted arrival, its range and the coverage that range claims,
//                     the chance of being late where one was worked out, and which predictor said it
//                     (the built-in rule, a learned model or an evolved version, by id). Each entry’s
//                     id is deterministic per shipment and moment, so the page and the scheduled
//                     worker writing the same one is harmless; the projection keeps the first.
//   INVOICE_JUDGED    once per invoice, when it is first audited: each line’s status, expected
//                     amount and difference, and the rate card version and exchange rate it was
//                     judged on. Its id is deterministic per invoice.
//
// A prediction is only kept while its moment is recent (within a day after it, and before the
// planned delivery): writing one later would record a prediction nobody was shown then. The
// scheduled worker (server/) writing the same events is the code session’s half of #1447.
import type { InvoiceState, LegContract, LineStatus } from './audit';
import type { FamilyId } from './eventfamily';
import { evtId } from './ids';
import type { KernelEvent, ShipmentState } from './types';

const H = 3600_000;
/** How long after its moment a prediction may still be kept as the one shown then. */
export const KEEP_WINDOW_H = 24;
export const KEEP_LEADS_H = [72, 24] as const;

export interface KeptPrediction {
  /** deterministic per shipment and moment: `pred|<shipmentId>|<leadH>` */
  id: string;
  shipmentId: string;
  /** hours before the planned delivery this was said */
  leadH: number;
  plannedAt: number;
  predictedAt: number;
  lo?: number;
  hi?: number;
  /** the share of outcomes the range claims to hold */
  coverage?: number;
  /** chance of being late, where one was worked out */
  pLate?: number;
  /** `builtin`, or the learned/evolved predictor’s id */
  predictor: string;
}
export interface JudgedLine {
  n: number;
  status: LineStatus;
  expected?: number;
  /** billed minus expected, in the invoice currency */
  variance: number;
  shipmentId?: string;
  legSeq?: number;
  cardId?: string;
  cardVersion?: number;
}
export type PredKeepEvent =
  | { type: 'PREDICTIONS_KEPT'; kept: KeptPrediction[] }
  | { type: 'INVOICE_JUDGED'; invoiceId: string; ccy: string; fxToInr: number; lines: JudgedLine[] };

export const PRED_KEEP_EVENT_FAMILY: Record<PredKeepEvent['type'], FamilyId> = {
  PREDICTIONS_KEPT: 'automation',
  INVOICE_JUDGED: 'audit',
};

export const keptId = (shipmentId: string, leadH: number) => `pred|${shipmentId}|${leadH}`;
export const judgedEventId = (invoiceId: string) => evtId('judged', invoiceId);

/** Every kept prediction in the log, first writing of each entry winning. */
export function projectKept(events: Iterable<KernelEvent>): Map<string, KeptPrediction & { saidAt: number }> {
  const out = new Map<string, KeptPrediction & { saidAt: number }>();
  for (const e of events) {
    if (e.type !== 'PREDICTIONS_KEPT') continue;
    for (const k of e.kept ?? []) if (k?.id && !out.has(k.id)) out.set(k.id, { ...k, saidAt: e.recordedAt });
  }
  return out;
}
/** Every invoice judged in the log, first judging winning. */
export function projectJudged(events: Iterable<KernelEvent>): Map<string, Extract<PredKeepEvent, { type: 'INVOICE_JUDGED' }> & { judgedAt: number }> {
  const out = new Map<string, Extract<PredKeepEvent, { type: 'INVOICE_JUDGED' }> & { judgedAt: number }>();
  for (const e of events) if (e.type === 'INVOICE_JUDGED' && !out.has(e.invoiceId)) out.set(e.invoiceId, { ...e, judgedAt: e.recordedAt });
  return out;
}

/**
 * The predictions due to be kept now: a shipment not yet delivered, inside the window after its
 * 3-day or 1-day moment, not already kept. `range` gives the arrival range shown for it, if any.
 */
export function duePredictions(
  shipments: Iterable<ShipmentState>,
  kept: ReadonlyMap<string, unknown>,
  now: number,
  range?: (s: ShipmentState) => { lo: number; hi: number; coverage: number } | null,
): KeptPrediction[] {
  const out: KeptPrediction[] = [];
  for (const s of shipments) {
    if (s.actualDelivery != null || !Number.isFinite(s.predictedEta) || !Number.isFinite(s.plannedEta)) continue;
    for (const leadH of KEEP_LEADS_H) {
      const moment = s.plannedEta - leadH * H;
      if (now < moment || now > moment + KEEP_WINDOW_H * H || now >= s.plannedEta) continue;
      const id = keptId(s.id, leadH);
      if (kept.has(id)) continue;
      const r = range?.(s);
      out.push({
        id,
        shipmentId: s.id,
        leadH,
        plannedAt: s.plannedEta,
        predictedAt: s.predictedEta,
        ...(r ? { lo: r.lo, hi: r.hi, coverage: r.coverage } : {}),
        predictor: s.etaBy ?? 'builtin',
      });
    }
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** One batch event for due predictions; its id is deterministic on the entries it holds. */
export function predictionsKeptEvent(kept: KeptPrediction[], now: number): KernelEvent | null {
  if (!kept.length) return null;
  return {
    id: evtId('predkept', kept.map((k) => k.id).join(',')),
    aggregateId: '_pred',
    shipmentId: '_pred',
    type: 'PREDICTIONS_KEPT',
    kept,
    occurredAt: now,
    recordedAt: now,
    source: 'system',
    actor: 'system',
  } as KernelEvent;
}

/** The first audit of an invoice, as it stands now: lines, card versions and the exchange rate used. */
export function invoiceJudgedEvent(inv: InvoiceState, contractFor: (sid: string, seq: number) => LegContract, fxToInr: number, now: number): KernelEvent {
  const lines: JudgedLine[] = inv.matches.map((m) => {
    const card = m.shipmentId && m.legSeq != null ? contractFor(m.shipmentId, m.legSeq).card : undefined;
    return {
      n: m.n,
      status: m.status,
      ...(m.expected != null ? { expected: m.expected } : {}),
      variance: m.variance,
      ...(m.shipmentId ? { shipmentId: m.shipmentId } : {}),
      ...(m.legSeq != null ? { legSeq: m.legSeq } : {}),
      ...(card ? { cardId: card.id, cardVersion: card.version } : {}),
    };
  });
  return {
    id: judgedEventId(inv.id),
    aggregateId: inv.id,
    shipmentId: lines.find((l) => l.shipmentId)?.shipmentId ?? '_audit',
    type: 'INVOICE_JUDGED',
    invoiceId: inv.id,
    ccy: inv.ccy,
    fxToInr,
    lines,
    occurredAt: now,
    recordedAt: now,
    source: 'system',
    actor: 'system',
  } as KernelEvent;
}
