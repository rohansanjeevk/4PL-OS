// Customs filing through a licensed broker (#560): the OS never files directly. It prepares the declaration from
// the shipment's own read documents, a person approves it (rule 4), it goes to a broker or filing service, and the
// broker's acknowledgements and statuses come back as events on the shipment; clearance is staged in intake as a
// CUSTOMS_CLEARED milestone for a person to post, like any carrier message.
//
//   declaration  importer (consignee), HS codes (first 6 digits, as confirmed on the documents), declared value
//                and currency, country of origin, invoice number, port, pieces and weight, and the shipment's
//                references. Nothing is filled in that the documents do not say (rule 7): a missing field stops it
//   systems      India first (ICEGATE, through a broker), then the US (ACE) and the EU (ICS2 / national systems),
//                chosen by the destination's country
//   brokers      a Broker sends a declaration and reports its messages. Only the simulated broker exists in this
//                build, in the sandbox (rule 6), and every message from it says so (rule 8). A real broker's API or
//                EDI link needs the partner's credentials on the server, not built yet; until then the live
//                workspace downloads the declaration for the broker and a person records what the broker says
import type { ShipmentState } from './types';
import type { Doc, FieldKey } from './docs';
import type { Candidate } from './intake';
import { LOC } from './ref';
import { hash } from './ids';
import type { FamilyId } from './eventfamily';

const H = 3600_000;
export type CustomsSystem = 'ICEGATE' | 'ACE' | 'ICS2';
export type FilingStatus = 'acknowledged' | 'filed' | 'queried' | 'cleared' | 'held';
export const STATUS_WORD: Record<FilingStatus, string> = { acknowledged: 'Acknowledged by the broker', filed: 'Filed with customs', queried: 'Queried by customs', cleared: 'Cleared', held: 'Held by customs' };
const EU = new Set(['DE', 'NL', 'BE', 'FR', 'IT', 'ES', 'PL', 'IE', 'DK', 'SE', 'FI', 'AT', 'PT', 'GR', 'CZ']);
export const systemFor = (country: string | undefined): CustomsSystem | null => (country === 'IN' ? 'ICEGATE' : country === 'US' ? 'ACE' : country && EU.has(country) ? 'ICS2' : null);

export interface Declaration {
  shipmentId: string;
  ref: string;
  system: CustomsSystem;
  country: string;
  port: string;
  importer: string;
  hsCodes: string[];
  value: { ccy: string; amount: number };
  origin: string;
  invoiceNo: string;
  pieces?: number;
  grossKg?: number;
  refs: Record<string, string>;
  sources: string[]; // the documents each field was read from
}
export interface Filing {
  id: string;
  brokerId: string;
  declaration: Declaration;
}
export type CustomsFilingEvent =
  | { type: 'CUSTOMS_FILING_PREPARED'; filing: Filing }
  | { type: 'CUSTOMS_FILING_APPROVED'; filingId: string }
  | { type: 'CUSTOMS_FILING_SENT'; filingId: string; via: 'simulated' | 'download'; brokerRef?: string; simulated: boolean }
  | { type: 'CUSTOMS_STATUS'; filingId: string; status: FilingStatus; at: number; message: string; brokerRef?: string; simulated: boolean };

const REQUIRED: [FieldKey, string][] = [
  ['consignee', 'the importer (consignee)'],
  ['hsCodes', 'HS codes'],
  ['value', 'the declared value'],
  ['origin', 'the country of origin'],
  ['invoiceNo', 'the invoice number'],
];
/** The declaration from the shipment's read documents, or what is missing. A field is taken from the first document that states it. */
export function prepareDeclaration(s: ShipmentState, docs: Doc[]): { declaration: Declaration | null; missing: string[] } {
  const last = s.legs[s.legs.length - 1];
  const port = s.legs.find((l) => l.mode === 'ocean' || l.mode === 'air')?.to ?? last.to;
  const country = LOC[port]?.country ?? LOC[s.plan.destination]?.country;
  const system = systemFor(country);
  const missing: string[] = [];
  if (!system) missing.push(`a customs system for ${country ?? 'the destination'} (India, the US and the EU so far)`);
  const field = (k: FieldKey) => docs.find((d) => d.fields[k]?.value != null && String(d.fields[k]!.value).trim() !== '');
  const val = (k: FieldKey) => String(field(k)?.fields[k]?.value ?? '').trim();
  for (const [k, label] of REQUIRED) if (!val(k)) missing.push(label);
  const m = /^([A-Z]{3})\s*([\d,]+(?:\.\d+)?)$/.exec(val('value'));
  if (val('value') && !m) missing.push(`a value written as currency and amount (read "${val('value')}")`);
  const hs = val('hsCodes')
    .split(/[,\s]+/)
    .filter((h) => /^\d{6}$/.test(h));
  if (val('hsCodes') && !hs.length) missing.push('HS codes of six digits');
  if (missing.length) return { declaration: null, missing };
  const num = (k: FieldKey) => {
    const v = Number(val(k).replace(/,/g, ''));
    return Number.isFinite(v) && v > 0 ? v : undefined;
  };
  const sources = [...new Set(REQUIRED.map(([k]) => field(k)!.name))];
  return {
    declaration: {
      shipmentId: s.id,
      ref: s.plan.ref,
      system: system!,
      country: country!,
      port: LOC[port]?.code ?? port,
      importer: val('consignee').slice(0, 120),
      hsCodes: [...new Set(hs)].sort(),
      value: { ccy: m![1], amount: Number(m![2].replace(/,/g, '')) },
      origin: val('origin').slice(0, 60),
      invoiceNo: val('invoiceNo').slice(0, 40),
      ...(num('pieces') ? { pieces: num('pieces') } : {}),
      ...(num('grossWeightKg') ? { grossKg: num('grossWeightKg') } : {}),
      refs: Object.fromEntries(Object.entries(s.plan.refs ?? {}).filter(([, v]) => typeof v === 'string' && v).slice(0, 8)) as Record<string, string>,
      sources,
    },
    missing: [],
  };
}
export const filingId = (shipmentId: string, n: number) => `cf-${shipmentId}-${n}`.replace(/[^A-Za-z0-9_-]/g, '');

// ---------- the state of a shipment's filings ----------
export interface FilingState extends Filing {
  preparedAt: number;
  preparedBy: string;
  approved?: { by: string; at: number };
  sent?: { via: string; brokerRef?: string; at: number; simulated: boolean };
  statuses: { status: FilingStatus; at: number; message: string; simulated: boolean }[];
  status: 'prepared' | 'approved' | 'sent' | FilingStatus;
}
type Ev = { type: string; recordedAt: number; actor: string };
export function projectFilings(events: readonly Ev[]): Map<string, FilingState> {
  const m = new Map<string, FilingState>();
  for (const e0 of events) {
    const e = e0 as Ev & Partial<{ filing: Filing; filingId: string; via: string; brokerRef: string; simulated: boolean; status: FilingStatus; at: number; message: string }>;
    if (e.type === 'CUSTOMS_FILING_PREPARED' && e.filing?.id && !m.has(e.filing.id)) m.set(e.filing.id, { ...e.filing, preparedAt: e.recordedAt, preparedBy: e.actor, statuses: [], status: 'prepared' });
    const f = e.filingId ? m.get(e.filingId) : undefined;
    if (!f) continue;
    if (e.type === 'CUSTOMS_FILING_APPROVED' && f.status === 'prepared') Object.assign(f, { approved: { by: e.actor, at: e.recordedAt }, status: 'approved' });
    // nothing counts as sent without an approval before it
    else if (e.type === 'CUSTOMS_FILING_SENT' && f.status === 'approved') Object.assign(f, { sent: { via: e.via ?? '', brokerRef: e.brokerRef, at: e.recordedAt, simulated: !!e.simulated }, status: 'sent' });
    else if (e.type === 'CUSTOMS_STATUS' && f.sent && e.status && STATUS_WORD[e.status]) {
      f.statuses.push({ status: e.status, at: e.at ?? e.recordedAt, message: (e.message ?? '').slice(0, 300), simulated: !!e.simulated });
      f.status = e.status;
    }
  }
  return m;
}
export const filingsFor = (all: Map<string, FilingState>, shipmentId: string) => [...all.values()].filter((f) => f.declaration.shipmentId === shipmentId).sort((a, b) => b.preparedAt - a.preparedAt);

// ---------- the guards ----------
export function preparedEvent(f: Filing): Extract<CustomsFilingEvent, { type: 'CUSTOMS_FILING_PREPARED' }> {
  return { type: 'CUSTOMS_FILING_PREPARED', filing: f };
}
export function approveEvent(f: FilingState | undefined): Extract<CustomsFilingEvent, { type: 'CUSTOMS_FILING_APPROVED' }> {
  if (!f || f.status !== 'prepared') throw new Error('This declaration is not waiting for approval.');
  return { type: 'CUSTOMS_FILING_APPROVED', filingId: f.id };
}
export function sentEvent(f: FilingState | undefined, via: 'simulated' | 'download', brokerRef: string | undefined, simulated: boolean): Extract<CustomsFilingEvent, { type: 'CUSTOMS_FILING_SENT' }> {
  if (!f || f.status !== 'approved') throw new Error('A person must approve the declaration before it goes to the broker.');
  return { type: 'CUSTOMS_FILING_SENT', filingId: f.id, via, ...(brokerRef ? { brokerRef } : {}), simulated };
}
export function statusEvent(f: FilingState | undefined, status: FilingStatus, at: number, message: string, simulated: boolean): Extract<CustomsFilingEvent, { type: 'CUSTOMS_STATUS' }> {
  if (!f?.sent) throw new Error('The declaration has not gone to the broker yet.');
  if (!STATUS_WORD[status]) throw new Error('Unknown status.');
  return { type: 'CUSTOMS_STATUS', filingId: f.id, status, at, message: message.trim().slice(0, 300), brokerRef: f.sent.brokerRef, simulated };
}
/** The cleared message as an intake item: a CUSTOMS_CLEARED milestone for a person to post. */
export function clearanceCandidate(f: FilingState, s: ShipmentState, at: number): Candidate | null {
  const leg = s.legs.find((l) => l.milestones.some((m) => m.code === 'CUSTOMS_CLEARED')) ?? s.legs.find((l) => l.to === s.legs.find((x) => x.mode === 'ocean' || x.mode === 'air')?.to);
  if (!leg) return null;
  const ms = leg.milestones.find((m) => m.code === 'CUSTOMS_CLEARED');
  return { row: 1, code: 'CUSTOMS_CLEARED', classifier: 'ACT', at, location: ms?.locationId ?? leg.to, shipmentId: s.id, legSeq: leg.seq, include: true, errors: [], warnings: [], evidence: `${f.declaration.system} cleared${f.sent?.brokerRef ? `, broker ref ${f.sent.brokerRef}` : ''}` };
}

// ---------- the broker seam and the simulated broker ----------
export interface Broker {
  id: string;
  name: string;
  systems: CustomsSystem[];
  simulated: boolean;
  send(d: Declaration): Promise<{ brokerRef: string }>;
  /** what the broker has said about a filing by `now`, in order */
  messages(d: Declaration, brokerRef: string, sentAt: number, now: number): { status: FilingStatus; at: number; message: string }[];
}
export const SIM_BROKER: Broker = {
  id: 'sim-broker',
  name: 'Simulated customs broker',
  systems: ['ICEGATE', 'ACE', 'ICS2'],
  simulated: true,
  async send(d) {
    return { brokerRef: `SIMBRK-${hash(`${d.shipmentId}:${d.invoiceNo}`).slice(0, 8).toUpperCase()}` };
  },
  messages(d, ref, sentAt, now) {
    const queried = Number.parseInt(hash(ref).slice(0, 2), 36) % 5 === 0; // one in five is queried first
    const steps: { status: FilingStatus; at: number; message: string }[] = [
      { status: 'acknowledged', at: sentAt + 0.1 * H, message: `Received by the simulated broker, reference ${ref}.` },
      { status: 'filed', at: sentAt + 1 * H, message: `Filed on ${d.system} (simulated).` },
      ...(queried ? [{ status: 'queried' as const, at: sentAt + 3 * H, message: `Customs asked for the packing list for HS ${d.hsCodes[0]} (simulated).` }] : []),
      { status: 'cleared', at: sentAt + (queried ? 8 : 5) * H, message: `Cleared on ${d.system} (simulated).` },
    ];
    return steps.filter((x) => x.at <= now);
  },
};
export const brokersFor = (canSimulate: boolean): Broker[] => (canSimulate ? [SIM_BROKER] : []);
export const customsKey = (filingId: string, step: string) => `${filingId}:${step}`;
/** The declaration as a file for the broker, when no broker is connected: what was read, and from which documents. */
export const declarationFile = (d: Declaration) => JSON.stringify({ format: 'declaration-for-broker', version: 1, ...d }, null, 2);

/** Security-pack family of each CustomsFilingEvent (#487, per-module maps). */
export const CUSTOMS_FILING_EVENT_FAMILY: Record<CustomsFilingEvent['type'], FamilyId> = {
  CUSTOMS_FILING_PREPARED: 'shipments',
  CUSTOMS_FILING_APPROVED: 'shipments',
  CUSTOMS_FILING_SENT: 'shipments',
  CUSTOMS_STATUS: 'shipments',
};
