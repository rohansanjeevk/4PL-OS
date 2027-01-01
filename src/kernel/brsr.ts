// Transport emissions for a listed customer's value chain questionnaire (#502). Listed companies in India report
// on their value chain partners under SEBI's BRSR Core, on a voluntary basis from FY 2025-26, and ask their
// suppliers and logistics providers for transport emissions. This lays out one Indian financial year (1 April to
// 31 March) for one client, or for the whole book (a shipper team's own freight), in the shape those questions take.
//
// Every figure comes from clientReport (kernel/carbonreport.ts), the same report the emissions screen shows, so
// the totals agree with it. Everything is an estimate on the ISO 14083 structure and says so; each figure carries
// its range, and the share of tonne-km behind each kind of factor is the data quality statement. Nothing here
// carries money (rule 11), and the carrier breakdown is left out: a customer's questionnaire asks for totals.
import type { Mode, ShipmentState } from './types';
import { dateFormat } from './intl';
import { legCo2 } from './carbon';
import { clientReport, type ClientReport, type Est, type EstParts } from './carbonreport';
import { CLIENT, LOC, MODE_LABEL } from './ref';
import type { SheetSpec } from './sheets';
import { aprilBefore } from './shouldcost';
import { fyOf as tdsFyOf } from './tds';

/** The financial year starting in April of `startYear`, in milliseconds: [from, to), 1 April 00:00 India time
 *  (the same boundary as TDS and the toll year: tds.ts, shouldcost.ts). */
export function fyBounds(startYear: number): { from: number; to: number } {
  return { from: aprilBefore(Date.UTC(startYear, 6, 1)), to: aprilBefore(Date.UTC(startYear + 1, 6, 1)) };
}
/** The start year of the financial year `t` falls in. */
export const fyOf = (t: number): number => Number(tdsFyOf(t).slice(0, 4));
/** "FY 2025-26" */
export const fyLabel = (startYear: number) => `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;

export type FactorKind = 'carrier' | 'default' | 'placeholder';
export const FACTOR_KIND_LABEL: Record<FactorKind, string> = {
  carrier: 'Carrier-specific factor (primary data)',
  default: 'GLEC default factor entered by the team (secondary data)',
  placeholder: 'Indicative placeholder factor (simulated, not for reporting)',
};

/**
 * SEBI's BRSR format (Annexure I, Principle 6, leadership indicator 4, read 23 December 2026) asks for "Total Scope 3
 * emissions" in tonnes of CO2 equivalent, one figure. So this pack keeps one total, with its estimated and measured
 * parts beside it, and is the only place the two are added; by mode and by lane they stay apart (#1150).
 */
export interface BrsrPack {
  fy: number;
  label: string;
  from: number;
  to: number;
  /** '' for the whole book */
  clientId: string;
  scopeName: string;
  report: ClientReport;
  /** tonne-km behind each kind of factor, and its share of all tonne-km (warehouse legs have no tonne-km) */
  quality: { kind: FactorKind; tkm: number; share: number }[];
  /** true when any tonne-km rests on a placeholder factor: the pack is then not fit to report as it stands */
  placeholders: boolean;
}

/** The financial year's pack for one client, or '' for the whole book. */
export function brsrPack(ships: Iterable<ShipmentState>, clientId: string, fy: number): BrsrPack {
  const list = [...ships];
  const { from, to } = fyBounds(fy);
  const report = clientReport(list, clientId, from, to);
  const tkm: Record<FactorKind, number> = { carrier: 0, default: 0, placeholder: 0 };
  for (const s of list) {
    if ((clientId && s.plan.clientId !== clientId) || !s.actualDelivery || s.actualDelivery < from || s.actualDelivery >= to) continue;
    for (const l of s.legs) {
      const c = legCo2(s, l);
      if (!c.factor) continue;
      tkm[c.factor.simulated ? 'placeholder' : c.factor.publicMethod.startsWith('Carrier') ? 'carrier' : 'default'] += c.tkm;
    }
  }
  const all = tkm.carrier + tkm.default + tkm.placeholder;
  const quality = (Object.keys(tkm) as FactorKind[]).map((kind) => ({ kind, tkm: Math.round(tkm[kind]), share: all ? tkm[kind] / all : 0 }));
  return {
    fy,
    label: fyLabel(fy),
    from,
    to,
    clientId,
    scopeName: clientId ? (CLIENT[clientId]?.name ?? clientId) : 'All freight in the book',
    report,
    quality,
    placeholders: tkm.placeholder > 0,
  };
}

const tonnes = (kg: number) => +(kg / 1000).toFixed(2);
const tRange = (e: Est) => `${tonnes(e.kg).toLocaleString('en-IN')} t CO2e (likely ${tonnes(e.lo).toLocaleString('en-IN')} to ${tonnes(e.hi).toLocaleString('en-IN')} t)`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const day = (t: number) => dateFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(t);
const place = (id: string) => LOC[id]?.name ?? id;

/** The two bases apart, each with its range; a basis with nothing in it is left out. */
const apart = (p: EstParts) =>
  [p.estimated.kg > 0 || !(p.measured.kg > 0) ? `Estimated: ${tRange(p.estimated)}` : '', p.measured.kg > 0 ? `Measured, on a carrier figure or an entered GLEC default: ${tRange(p.measured)}` : ''].filter(Boolean).join('. ');

/** The questions a listed customer's value chain questionnaire asks about transport, answered from the pack. */
export function brsrAnswers(p: BrsrPack): { question: string; answer: string }[] {
  const r = p.report;
  const last = p.to - 1;
  return [
    { question: 'Reporting period', answer: `${p.label}: ${day(p.from)} to ${day(last)}` },
    { question: 'Scope of this statement', answer: `${p.scopeName}: ${r.shipments.toLocaleString('en-IN')} shipments delivered in the period, every leg from pickup to delivery, with handling at ports, airports and warehouses` },
    { question: 'Where it sits in your inventory', answer: 'Scope 3: category 4, upstream transportation and distribution, for freight you pay for; category 9, downstream, for freight your customers pay for' },
    { question: 'Greenhouse gas emissions from transport', answer: r.shipments ? `${tRange(r.total)}, well-to-wheel` : 'No shipments delivered in the period' },
    { question: 'What that total rests on', answer: r.shipments ? `${apart(r)}. The questionnaire asks for one total; the two parts rest on different evidence, so read them apart` : 'No shipments delivered in the period' },
    { question: 'Activity', answer: `${r.tkm.toLocaleString('en-IN')} tonne-km` },
    { question: 'Emissions intensity', answer: r.tkm ? `${r.intensity.kg} g CO2e per tonne-km (likely ${r.intensity.lo} to ${r.intensity.hi} g)` : 'None: no tonne-km in the period' },
    ...r.byMode.map((m) => ({ question: `Of which ${MODE_LABEL[m.mode].toLowerCase()}`, answer: `${apart(m)}. Over ${m.tkm.toLocaleString('en-IN')} tonne-km` })),
    { question: 'Method', answer: 'ISO 14083:2023 and the GLEC Framework: each leg is tonne-km times a well-to-wheel intensity for its mode, plus a fixed amount for each handling at a hub' },
    { question: 'Emission factors used', answer: r.methods.length ? r.methods.join('; ') : 'None' },
    { question: 'Data quality', answer: p.quality.filter((q) => q.tkm > 0).map((q) => `${pct(q.share)} of tonne-km on a ${FACTOR_KIND_LABEL[q.kind].charAt(0).toLowerCase()}${FACTOR_KIND_LABEL[q.kind].slice(1)}`).join('; ') || 'No tonne-km in the period' },
    { question: 'Range shown with each figure', answer: 'Transport scaled by the spread of published well-to-wheel intensities for each mode (ocean 8 to 20, air 500 to 800, road 62 to 120 g per tonne-km); handling is fixed. The range is itself an assumption' },
    { question: 'Gases', answer: 'All greenhouse gases as carbon dioxide equivalent (CO2e), as given by the factors' },
    { question: 'Assurance', answer: 'Not assured. These are estimates from shipment records and factors, not measured fuel' },
  ];
}

/** The pack as workbook sheets: the answers first, then by mode, by lane and the data quality. */
export function brsrSheets(p: BrsrPack, simulated: boolean): SheetSpec[] {
  const base = { audience: 'client' as const, simulated, note: `${p.scopeName}, ${p.label}. Estimated transport emissions on the ISO 14083 structure, each with an assumed range.${p.placeholders ? ' Some figures rest on placeholder factors and are not fit to report as they stand.' : ''}` };
  const r = p.report;
  const t = (k: string, label: string) => ({ key: k, label, type: 'number' as const, dp: 2 });
  const split = [t('estimated', 'Estimated, t CO2e'), t('estimatedLo', 'Estimated, likely low'), t('estimatedHi', 'Estimated, likely high'), t('measured', 'Measured, t CO2e'), t('measuredLo', 'Measured, likely low'), t('measuredHi', 'Measured, likely high')];
  const splitRow = (p: EstParts) => ({ estimated: tonnes(p.estimated.kg), estimatedLo: tonnes(p.estimated.lo), estimatedHi: tonnes(p.estimated.hi), measured: tonnes(p.measured.kg), measuredLo: tonnes(p.measured.lo), measuredHi: tonnes(p.measured.hi) });
  const modeName = (m: Mode) => MODE_LABEL[m];
  return [
    { ...base, title: `Transport emissions ${p.label}`, columns: [{ key: 'question', label: 'Question' }, { key: 'answer', label: 'Answer' }], rows: brsrAnswers(p) },
    {
      ...base,
      title: 'By mode',
      columns: [{ key: 'mode', label: 'Mode' }, { key: 'tkm', label: 'Tonne-km', type: 'number', dp: 0 }, ...split, t('hubs', 'Of the estimated, hub handling, t CO2e')],
      rows: r.byMode.map((m) => ({ mode: modeName(m.mode), tkm: m.tkm, ...splitRow(m), hubs: tonnes(m.hubs) })),
    },
    {
      ...base,
      title: 'By lane',
      columns: [{ key: 'mode', label: 'Mode' }, { key: 'from', label: 'From' }, { key: 'to', label: 'To' }, { key: 'legs', label: 'Legs', type: 'number', dp: 0 }, ...split],
      rows: r.byLane.map((l) => ({ mode: modeName(l.mode), from: place(l.from), to: place(l.to), legs: l.legs, ...splitRow(l) })),
    },
    {
      ...base,
      title: 'Data quality',
      columns: [{ key: 'kind', label: 'Factor' }, { key: 'tkm', label: 'Tonne-km', type: 'number', dp: 0 }, { key: 'share', label: 'Share of tonne-km', type: 'percent', dp: 1 }],
      rows: p.quality.map((q) => ({ kind: FACTOR_KIND_LABEL[q.kind], tkm: q.tkm, share: +(q.share * 100).toFixed(1) })),
    },
  ];
}
