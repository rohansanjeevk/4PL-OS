// Papers for the simulator's imports (#1228), so the customs check (customsready.ts) has something to read in the sandbox:
// most shipments have all of them, some lack one, a few disagree on a value and now and then there is none.
//
//   fixed by the seed   what a shipment gets is drawn from its own random stream, so nothing else about it changes and
//                       every open tab works out the same papers with the same ids
//   when                the invoice and packing list soon after booking, an air waybill as the goods are handed over, a bill of
//                       lading soon after the ship sails, a certificate of origin on the way. None after it has arrived
//   what                text read by the ordinary rule reader, like a paper a person attaches. Every one says it is made up
//   where               only shipments the simulator made (`plan.sim`), and only where the caller may simulate (rule 6)
import type { KernelEvent, MilestoneCode, ShipmentPlan } from './types';
import { readDocByRules, type Doc, type DocKind } from './docs';
import { importLegOf } from './importleg';
import { CLIENT, LOC } from './ref';
import { D, evtId, hash, rng } from './ids';

/** Six-digit codes for the sample items. Practice values: they classify nothing real. */
export const PRACTICE_HS: Record<string, string> = {
  'KES-RF': '841810', 'KES-WM': '845011', 'KES-AC': '841510', 'KES-MW': '851650',
  'AUR-API': '294190', 'AUR-TAB': '300490', 'AUR-INJ': '300490',
  'NWA-DNM': '620342', 'NWA-TEE': '610910', 'NWA-JKT': '620140',
  'VEL-BRK': '870830', 'VEL-ALT': '851150', 'VEL-CLU': '870893',
  'HAL-CP': '841370', 'HAL-SP': '841391', 'HAL-MT': '850152', 'HAL-VFD': '850440', 'HAL-SUB': '841370', 'HAL-PNL': '853710',
};
const hsOf = (sku: string) => PRACTICE_HS[sku.split('-').slice(0, 2).join('-')];
const COUNTRY: Record<string, string> = { AE: 'United Arab Emirates', CN: 'China', IN: 'India', SG: 'Singapore' };
/** Origins the sandbox's sample duty table has a lower rate for. */
const CAN_CERTIFY = new Set(['AE', 'SG']);

export type PaperCase = 'complete' | 'missing' | 'differs' | 'none';
export interface PaperSet {
  kind: PaperCase;
  /** the papers this shipment ever gets */
  has: DocKind[];
  /** the value that disagrees, and the paper it is on */
  odd?: { field: 'pieces' | 'weight' | 'hs'; on: DocKind };
}
/** A practice case of the Academy has no simulator seed: its reference stands in. */
const stream = (plan: ShipmentPlan, salt: number) => rng(((plan.sim?.seed ?? Number.parseInt(hash(plan.ref).slice(0, 8), 36)) ^ salt) >>> 0);
/** What a simulated import's papers look like; null when it is not a simulated import. */
export function paperSet(plan: ShipmentPlan): PaperSet | null {
  const leg = plan.sim && importLegOf(plan.legs, plan.destination);
  if (!leg) return null;
  const r = stream(plan, 0x3ad5c1e7);
  const u = r();
  const which = r();
  const certified = r() < 0.7;
  const transport: DocKind = leg.mode === 'air' ? 'AWB' : 'BL';
  const all: DocKind[] = ['INVOICE', 'PACKING_LIST', transport];
  const coo: DocKind[] = certified && LOC[leg.to]?.country === 'IN' && CAN_CERTIFY.has(LOC[leg.from]?.country ?? '') ? ['COO'] : [];
  if (u < 0.04) return { kind: 'none', has: [] };
  if (u < 0.18) {
    const gone = which < 0.5 ? 'PACKING_LIST' : which < 0.75 ? transport : 'INVOICE';
    return { kind: 'missing', has: [...all.filter((k) => k !== gone), ...coo] };
  }
  if (u < 0.26) return { kind: 'differs', has: [...all, ...coo], odd: which < 0.5 && plan.pieces > 3 ? { field: 'pieces', on: 'PACKING_LIST' } : which < 0.8 ? { field: 'weight', on: transport } : { field: 'hs', on: transport } };
  return { kind: 'complete', has: [...all, ...coo] };
}

const TITLE: Partial<Record<DocKind, string>> = { INVOICE: 'COMMERCIAL INVOICE', PACKING_LIST: 'PACKING LIST', BL: 'BILL OF LADING', AWB: 'AIR WAYBILL', COO: 'CERTIFICATE OF ORIGIN' };
export const PAPER_NAME: Partial<Record<DocKind, string>> = { INVOICE: 'invoice', PACKING_LIST: 'packing list', BL: 'bill of lading', AWB: 'air waybill', COO: 'certificate of origin' };
/** What the shipment's other papers already say, so a paper that comes later agrees with them. */
export interface PaperFacts {
  shipper?: string;
  consignee?: string;
  hs?: string[];
  /** which copy of it this is, on a corrected one */
  copy?: number;
}
export function paper(plan: ShipmentPlan, kind: DocKind, odd?: PaperSet['odd'], as: PaperFacts = {}): Doc {
  const leg = importLegOf(plan.legs, plan.destination)!;
  const from = LOC[leg.from]?.country ?? '';
  const client = CLIENT[plan.clientId]?.name ?? 'Client';
  const exporting = LOC[plan.origin]?.country === 'IN';
  const wrong = odd?.on === kind ? odd.field : undefined;
  const pieces = plan.pieces - (wrong === 'pieces' ? (as.copy ? 1 : 2) : 0);
  const kg = wrong === 'weight' ? Math.round(plan.weightKg * 1.06 + 60) : plan.weightKg;
  const codes = as.hs?.length ? as.hs : [...new Set((plan.lines ?? []).map((l) => hsOf(l.sku)).filter(Boolean))];
  const hs = wrong === 'hs' && codes.length ? ['392690', ...codes.slice(1)] : codes;
  const value = 4000 + Math.round(stream(plan, 0x71c9b2d3)() * 900) * 100;
  const packed = [`No. of packages: ${pieces}`, `Gross weight: ${kg} kg`];
  const hsLine = hs.length ? [`HS code: ${hs.join(', ')}`] : [];
  const lines: Partial<Record<DocKind, string[]>> = {
    INVOICE: [`Invoice no: CI-${plan.ref}`, `Country of origin: ${COUNTRY[from] ?? from}`, ...hsLine, `Total invoice value: USD ${value.toFixed(2)}`, `Incoterms 2020: ${plan.incoterm}`],
    PACKING_LIST: packed,
    BL: [`MBL No: ${plan.refs.MBL ?? ''}`, `Port of loading: ${LOC[leg.from]?.name}`, `Port of discharge: ${LOC[leg.to]?.name}`, ...(plan.refs.Container ? [`Container: ${plan.refs.Container}`] : []), ...packed, ...hsLine],
    AWB: [`MAWB No: ${plan.refs.MAWB ?? ''}`, `Airport of departure: ${LOC[leg.from]?.name}`, `Airport of destination: ${LOC[leg.to]?.name}`, ...packed, ...hsLine],
    COO: [`Country of origin: ${COUNTRY[from] ?? from}`],
  };
  const text = [TITLE[kind], `Practice document, made up by the simulator${as.copy ? `, corrected copy ${as.copy}` : ''}`, `Shipper: ${as.shipper ?? (exporting ? client : `Practice Supplier ${from}`)}`, `Consignee: ${as.consignee ?? (exporting ? `Practice Import ${LOC[leg.to]?.country ?? ''}`.trim() : client)}`, ...lines[kind]!].join('\n');
  const sha = hash(`doc:${plan.ref}:${text}`);
  return { id: `D${sha.slice(0, 10)}`, name: `Practice ${PAPER_NAME[kind]} ${plan.ref}${as.copy ? ` (corrected${as.copy > 1 ? ` ${as.copy}` : ''})` : ''}`, sha256: sha, ...readDocByRules(text, kind), kind };
}

/** The papers a simulated import has received by `now` that the log does not hold yet. `act` gives a step's reported time. */
export function paperEvents(id: string, plan: ShipmentPlan, act: (legSeq: number, code: MilestoneCode) => number | undefined, createdAt: number, now: number, has: (eventId: string) => boolean): KernelEvent[] {
  const set = paperSet(plan);
  if (!set?.has.length) return [];
  const leg = importLegOf(plan.legs, plan.destination)!;
  const planned = (code: MilestoneCode) => leg.milestones.find((m) => m.code === code)?.plannedAt;
  const arrives = planned('ARRIVED');
  const leaves = planned('DEPARTED');
  // only while it is on its way: a paper is not made up afterwards for a shipment that has arrived
  if (arrives == null || leaves == null || (['ARRIVED', 'DISCHARGED', 'CUSTOMS_CLEARED', 'AVAILABLE'] as const).some((c) => act(leg.seq, c) != null) || now > arrives + 10 * D) return [];
  const handed = act(leg.seq, 'RECEIVED') ?? planned('RECEIVED') ?? leaves;
  const sailed = act(leg.seq, 'DEPARTED') ?? (now > leaves + 0.2 * (arrives - leaves) ? leaves : undefined);
  const r = stream(plan, 0x5e0b71a9);
  const passage = arrives - leaves;
  const wait = { INVOICE: r() * D, PACKING_LIST: r() * 1.5 * D, AWB: r() * 0.1 * (leaves - handed), BL: (0.01 + r() * 0.07) * passage, COO: r() * 0.25 * passage } as Partial<Record<DocKind, number>>;
  return set.has.flatMap((kind) => {
    const eventId = evtId('sim', id, 'PAPER', kind);
    if (has(eventId)) return [];
    const from = kind === 'BL' ? sailed : kind === 'INVOICE' || kind === 'PACKING_LIST' ? createdAt : handed;
    if (from == null) return [];
    const at = Math.max(createdAt, Math.round(from + wait[kind]!));
    if (at > now) return [];
    return [{ id: eventId, aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, source: 'sim', actor: 'sim', type: 'DOC_ATTACHED', doc: paper(plan, kind, set.odd) } as KernelEvent];
  });
}
/** The same from a list of events, for a shipment that is being generated. */
export function papersFor(id: string, plan: ShipmentPlan, events: readonly KernelEvent[], createdAt: number, now: number): KernelEvent[] {
  if (!paperSet(plan)) return [];
  const acts = new Map<string, number>();
  for (const e of events) if (e.type === 'MILESTONE' && e.classifier === 'ACT') acts.set(`${e.legSeq}|${e.code}`, e.at);
  return paperEvents(id, plan, (seq, code) => acts.get(`${seq}|${code}`), createdAt, now, () => false);
}
