// The synthetic 4PL business (synth4pl.ts) as a prospect would hand it over for the free invoice audit (#486): a flat
// invoice-line export, a rate sheet and, optionally, a shipment export, as rows of text the way the screen reads them.
// The lane, equipment, quantity and service date on each invoice line come from the shipment the line was for, as an
// accounts-payable export carries them. Each planted invoice problem is mapped to the rows it lives on, so the audit's
// findings can be scored against what was planted.
import type { ShipmentState } from '../../src/kernel/types';
import { CHARGE_LABEL, type RateCard } from '../../src/kernel/audit';
import { applyReference, LOC } from '../../src/kernel/ref';
import { applyLanes } from '../../src/kernel/lanes';
import { projectReference } from '../../src/kernel/work';
import { project } from '../../src/kernel/projector';
import { PARTIES, type PlantKind, type Synth } from './synth4pl';
import { auditProspect, guessProspect, type ProspectReport } from '../../src/kernel/prospect';


const p2 = (n: number) => String(n).padStart(2, '0');
/** dd-mm-yyyy in India time, as an Indian accounts export writes a date. */
export const ddmmyyyy = (t: number) => {
  const d = new Date(t + 5.5 * 3600_000);
  return `${p2(d.getUTCDate())}-${p2(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
};

export const INVOICE_HEADER = ['Invoice No', 'Carrier', 'Invoice Date', 'Reference', 'Origin', 'Destination', 'Mode', 'Equipment', 'Qty', 'Weight kg', 'Charge Description', 'Amount', 'Currency', 'Service Date'];
export const RATE_HEADER = ['Carrier', 'Origin', 'Destination', 'Mode', 'Charge', 'Per', 'Equipment', 'Rate', 'Currency', 'Valid From', 'Valid To', 'Free time', 'Reverse charge'];
export const SHIPMENT_HEADER = ['Reference', 'Carrier', 'Origin', 'Destination', 'Mode', 'Equipment', 'Containers', 'Weight kg', 'Picked up', 'Discharged', 'Gate out', 'Delivered', 'POD'];

export interface ProspectFiles {
  invoices: string[][];
  rates: string[][];
  shipments: string[][];
  /** synth invoice id and line -> the invoice file's row number (header is row 1) */
  rowOf: Map<string, number>;
  /** synth invoice id -> its rows */
  rowsOf: Map<string, number[]>;
  /** the synthetic shipment represented by each source invoice row */
  shipmentOfRow: Map<number, string>;
  planted: Synth['truth']['planted'];
  cleanInvoices: string[];
}

export function prospectFiles(s: Synth): ProspectFiles {
  const ref = projectReference(s.events);
  applyReference(ref, true);
  applyLanes(ref.lanes, true);
  const ships = project(s.events, s.now);
  const name = (id: string) => LOC[id]?.name ?? id;
  const carrier = (id: string) => PARTIES.find((p) => p.id === id)?.name ?? id;
  // which shipment and leg each reference is for
  const byRef = new Map<string, { s: ShipmentState; seq: number }[]>();
  const put = (r: unknown, sh: ShipmentState, seq: number) => {
    const k = String(r ?? '').trim();
    if (k) byRef.set(k, [...(byRef.get(k) ?? []), { s: sh, seq }]);
  };
  for (const sh of ships.values()) {
    put(sh.plan.ref, sh, 0);
    for (const v of Object.values(sh.plan.refs)) put(v, sh, 0);
    for (const l of sh.legs) {
      put(l.details.container, sh, l.seq);
      put(l.details.lr, sh, l.seq);
    }
  }
  const plantedShip = new Map<string, string>();
  for (const p of s.truth.planted) if (p.invoiceId && p.line && p.shipmentId) plantedShip.set(`${p.invoiceId}|${p.line}`, p.shipmentId);
  const legFor = (invId: string, n: number, refText: string, partyId: string) => {
    const sid = plantedShip.get(`${invId}|${n}`);
    const hits = byRef.get(refText) ?? [];
    const sh = hits.find((h) => h.s.legs.some((l) => l.partyId === partyId))?.s ?? (sid ? ships.get(sid) : undefined);
    if (!sh) return undefined;
    // a carrier may run two legs of one shipment: the leg whose LR or container the line names
    const own = sh.legs.filter((l) => l.partyId === partyId);
    return { sh, leg: own.find((l) => String(l.details.lr ?? '') === refText || String(l.details.container ?? '') === refText) ?? own[0] };
  };

  const invoices: string[][] = [INVOICE_HEADER];
  const rowOf = new Map<string, number>();
  const rowsOf = new Map<string, number[]>();
  const shipmentOfRow = new Map<number, string>();
  const used = new Map<string, { origin: string; destination: string; mode: string }>();
  for (const inv of s.invoices) {
    for (const ln of inv.lines) {
      const hit = legFor(inv.id, ln.n, ln.ref, inv.partyId);
      const leg = hit?.leg;
      let origin = leg ? name(leg.from) : '';
      let destination = leg ? name(leg.to) : '';
      let mode = leg?.mode ?? '';
      if (!leg && ln.code === 'TAX') {
        // a tax line names the invoice's first lane
        const first = used.get(inv.id);
        if (first) ({ origin, destination, mode } = first);
      }
      if (leg && !used.has(inv.id)) used.set(inv.id, { origin, destination, mode });
      const eq = leg?.details.equipment != null ? String(leg.details.equipment) : '';
      const air = leg?.mode === 'air';
      const wh = leg?.mode === 'warehouse';
      const days = wh && leg ? Math.max(1, Math.round((leg.milestones[leg.milestones.length - 1].plannedAt - leg.milestones[0].plannedAt) / 86_400_000)) : 1;
      const qty = air ? '' : wh ? String(Number(leg!.details.pallets ?? 1) * days) : ln.code === 'BASE' ? '1' : '';
      const weight = air && hit ? String(hit.sh.plan.weightKg) : '';
      const svc = leg ? (leg.milestones[0].act ?? leg.milestones[0].plannedAt) : undefined;
      invoices.push([inv.number, carrier(inv.partyId), ddmmyyyy(inv.date), ln.ref, origin, destination, mode, eq, qty, weight, ln.description, String(ln.amount), inv.ccy, svc != null ? ddmmyyyy(svc) : '']);
      rowOf.set(`${inv.id}|${ln.n}`, invoices.length);
      if (hit) shipmentOfRow.set(invoices.length, hit.sh.id);
      rowsOf.set(inv.id, [...(rowsOf.get(inv.id) ?? []), invoices.length]);
    }
  }

  const rates: string[][] = [RATE_HEADER];
  for (const c of s.cards as RateCard[]) {
    const rc = PARTIES.find((p) => p.id === c.partyId)?.reverseCharge ? 'yes' : '';
    const row = (charge: string, per: string, eq: string, rate: string, ccy: string, free = '') => rates.push([carrier(c.partyId), name(c.from), name(c.to), c.mode, charge, per, eq, rate, ccy, ddmmyyyy(c.validFrom), ddmmyyyy(c.validTo), free, rc]);
    for (const [eq, v] of Object.entries(c.base)) row('', c.basis, eq === '*' ? '' : eq, String(v), c.ccy);
    for (const ch of c.charges) row(CHARGE_LABEL[ch.code], ch.per, '', String(ch.amount), ch.ccy);
    if (c.fuel) row('Fuel surcharge', 'clause', '', String(c.fuel.baseInrPerL), 'INR');
    if (c.demurrage) row('Demurrage', 'day', '', String(c.demurrage.perDay), c.demurrage.ccy, String(c.demurrage.freeDays));
    if (c.storage) row('Airport storage', 'kg', '', String(c.storage.perKgDay), c.storage.ccy, String(c.storage.freeHours / 24));
  }

  // the shipment export: one row per shipment and carrier, under the reference that carrier bills against
  const shipments: string[][] = [SHIPMENT_HEADER];
  for (const sh of ships.values()) {
    sh.legs.forEach((l, i) => {
      const refText = String(l.details.container ?? (l.mode === 'air' ? sh.plan.refs.MAWB : (l.details.lr ?? sh.plan.ref)));
      const m = (code: string) => l.milestones.find((x) => x.code === code)?.act;
      const next = sh.legs[i + 1];
      const gateOut = l.mode === 'ocean' ? (next?.mode === 'road' ? next.milestones[0].act : m('AVAILABLE')) : l.mode === 'air' ? m('AVAILABLE') : undefined;
      const lastAct = l.milestones[l.milestones.length - 1].act;
      const isLast = i === sh.legs.length - 1;
      const d = (t?: number) => (t != null ? ddmmyyyy(t) : '');
      shipments.push([refText, carrier(l.partyId), name(l.from), name(l.to), l.mode, l.details.equipment != null ? String(l.details.equipment) : '', '1', String(sh.plan.weightKg), d(l.milestones[0].act), d(m('DISCHARGED') ?? m('ARRIVED')), d(gateOut), d(lastAct), isLast ? (sh.podUploaded ? 'yes' : 'no') : 'yes']);
    });
  }
  return { invoices, rates, shipments, rowOf, rowsOf, shipmentOfRow, planted: s.truth.planted, cleanInvoices: s.truth.cleanInvoices };
}

/** What the prospect audit should catch from the files alone, and what only with the shipment export. */
export const CATCHABLE: PlantKind[] = ['base_overcharge', 'wrong_equipment_rate', 'unexpected_charge', 'rebilled_line', 'duplicate_invoice', 'old_rate_after_revision', 'gst_wrong_amount', 'gst_on_reverse_charge'];
export const WITH_EXPORT: PlantKind[] = ['demurrage_inflated', 'billed_before_delivery', 'billed_without_pod'];
/** Needs diesel prices or is not money: listed as not checked, or nothing to find. */
export const NOT_CHECKABLE: PlantKind[] = ['fuel_overbilled', 'bad_reference'];

// ---------------------------------------------------------------------------------------------------------------
// scoring the report against what was planted

export interface ProspectScore {
  report: ProspectReport;
  byKind: Record<string, { caught: number; missed: number; misses: string[] }>;
  caught: number;
  missed: number;
  caughtInr: number;
  atStakeInr: number;
  /** clean invoices with a finding, of the clean invoices */
  falseAlarms: number;
  cleanInvoices: number;
  falseExamples: string[];
  withinTolPassed: number;
  withinTol: number;
}
export function scoreProspect(f: ProspectFiles, withExport: boolean, now: number): ProspectScore {
  const pack = guessProspect({ invoices: f.invoices, rates: f.rates, shipments: withExport ? f.shipments : undefined }, false);
  // the synthetic rate sheet is written from the contracts themselves, so it does list every charge
  const report = auditProspect({ ...pack, listsAll: 'yes' }, now);
  const findingRows = new Map<number, string[]>();
  for (const x of report.findings) for (const row of x.rows ?? [x.row]) findingRows.set(row, [...(findingRows.get(row) ?? []), x.kind]);
  const queryRows = new Map<number, string[]>();
  for (const q of report.queries) if (q.row != null) queryRows.set(q.row, [...(queryRows.get(q.row) ?? []), q.kind]);
  const byKind: ProspectScore['byKind'] = {};
  let caught = 0,
    missed = 0,
    caughtInr = 0,
    atStakeInr = 0;
  const kinds = withExport ? [...CATCHABLE, ...WITH_EXPORT] : CATCHABLE;
  for (const p of f.planted) {
    if (!kinds.includes(p.kind) || !p.invoiceId) continue;
    const rows = f.rowsOf.get(p.invoiceId) ?? [];
    let hit = false;
    if (p.kind === 'duplicate_invoice') hit = rows.length > 0 && rows.every((r) => findingRows.get(r)?.includes('duplicate'));
    else if (p.kind === 'gst_wrong_amount' || p.kind === 'gst_on_reverse_charge') hit = rows.some((r) => findingRows.get(r)?.includes('gst'));
    else if (p.kind === 'billed_before_delivery' || p.kind === 'billed_without_pod') hit = rows.some((r) => (!p.shipmentId || f.shipmentOfRow.get(r) === p.shipmentId) && queryRows.get(r)?.includes('hold'));
    else {
      const r = f.rowOf.get(`${p.invoiceId}|${p.line}`);
      hit = r != null && ((findingRows.get(r)?.length ?? 0) > 0 || !!queryRows.get(r)?.includes('rate')); // with no equipment on the line it is asked about
    }
    const b = (byKind[p.kind] ??= { caught: 0, missed: 0, misses: [] });
    atStakeInr += p.inr ?? 0;
    if (hit) {
      b.caught++;
      caught++;
      caughtInr += p.inr ?? 0;
    } else {
      b.missed++;
      missed++;
      if (b.misses.length < 3) {
        const r = f.rowOf.get(`${p.invoiceId}|${p.line}`) ?? rows[0];
        const u = report.unchecked.find((x) => x.row === r);
        b.misses.push(`row ${r}: ${p.detail}${u ? ` (not checked: ${u.reason})` : ''}`);
      }
    }
  }
  const clean = f.cleanInvoices.filter((id) => f.rowsOf.has(id));
  const falseEx: string[] = [];
  let fa = 0;
  for (const id of clean) {
    const rows = f.rowsOf.get(id)!;
    const hits = report.findings.filter((x) => rows.includes(x.row));
    const holds = withExport ? report.queries.filter((q) => q.kind === 'hold' && q.row != null && rows.includes(q.row)) : [];
    if (hits.length || holds.length) {
      fa++;
      if (falseEx.length < 5) falseEx.push(hits.length ? `row ${hits[0].row} ${hits[0].kind}: ${hits[0].evidence.slice(0, 160)}` : `row ${holds[0].row} hold: ${holds[0].why}`);
    }
  }
  let tolOk = 0,
    tol = 0;
  for (const p of f.planted.filter((x) => x.kind === 'within_tolerance')) {
    const r = f.rowOf.get(`${p.invoiceId}|${p.line}`);
    if (r == null) continue;
    tol++;
    if (!findingRows.has(r)) tolOk++;
  }
  return { report, byKind, caught, missed, caughtInr, atStakeInr, falseAlarms: fa, cleanInvoices: clean.length, falseExamples: falseEx, withinTolPassed: tolOk, withinTol: tol };
}
