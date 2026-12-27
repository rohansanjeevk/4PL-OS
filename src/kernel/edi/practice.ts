// Sandbox-only EDI status examples. These are made-up identifiers and dates, never carrier messages.
import { ingest } from '../../../server/edi/ingest';
import type { KernelEvent, ShipmentState } from '../types';
import type { StagingItem } from '../intake';
import type { Workspace } from '../work';
import type { FamilyId } from '../eventfamily';
import type { LoadState } from '../orders';
import { PARTY } from '../ref';
import { el, readX12, sniff, tag } from '../../../server/edi/envelope';

export type PracticeEdiEvent = { type: 'PRACTICE_EDI_REJECTED'; name: string; format: string; reason: string };
export const PRACTICE_EDI_EVENT_FAMILY: Record<PracticeEdiEvent['type'], FamilyId> = { PRACTICE_EDI_REJECTED: 'audit' };
export function projectPracticeEdiRejections(events: readonly KernelEvent[]) {
  return events.filter((e): e is Extract<KernelEvent, { type: 'PRACTICE_EDI_REJECTED' }> => e.type === 'PRACTICE_EDI_REJECTED' && e.ws !== 'live').sort((a, b) => b.recordedAt - a.recordedAt);
}

export type PracticeEdiKind = 'x12-214' | 'iftsta' | 'x12-210' | 'invoic' | 'x12-990';
export interface PracticeEdiResult {
  format: string;
  status: 'ok' | 'rejected';
  reason?: string;
  events: KernelEvent[];
  staging: StagingItem | null;
  counts: { milestones: number; staged: number; ignored: number; known: number; invoices: number };
  /** A suggestion for human review, never a tender event or an automatic booking. */
  tenderCandidate?: { loadId: string; tenderId: string; partyId: string; response: 'accepted' | 'rejected'; simulated: true };
}
const sample214 = [
  'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
  'GS*QM*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*214*1001',
  'B10*LBD778899*SH1234*LBD', 'LX*1', 'AT7*AF*NS***20261216*0600*LT', 'MS1*INNSA**IN',
  'SE*6*1001', 'GE*1*905', 'IEA*1*000000905',
].join('~\n') + '~';
const sampleIftsta = [
  "UNA:+.? '", 'UNB+UNOA:1+HAPAG-LLOYD+XYZ-AG+261216:0600+15908', 'UNH+IFT1000+IFTSTA:D:99B:UN',
  'BGM+23+751615766000+9', 'CNI+1', 'STS+1+48', 'RFF+BM:HLCUXXX111111111',
  'DTM+334:202612160600:203', 'LOC+175+INNSA:::NAME', 'TDT+20+66W37+1++HLCU:172:166',
  'EQD+CN+HLXU1111111+45G1:102:5+++5', 'UNT+10+IFT1000', 'UNZ+1+15908',
].join("'\n") + "'";

function requireSandbox(workspace: Workspace) {
  if (workspace !== 'sandbox') throw new Error('Practice EDI is available only in the sandbox.');
}

/** A small synthetic message, available only in the sandbox. */
export function practiceEdiSample(workspace: Workspace, kind: PracticeEdiKind): { name: string; text: string; simulated: true } {
  requireSandbox(workspace);
  if (kind === 'x12-214') return { name: 'simulated-status-214.edi', text: sample214, simulated: true };
  if (kind === 'iftsta') return { name: 'simulated-status-iftsta.edi', text: sampleIftsta, simulated: true };
  if (kind === 'x12-990') return { name: 'simulated-tender-response-990.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*GF*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*990*1001', 'B1*LBD*SAMPLE-LOAD**A', 'SE*3*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  if (kind === 'x12-210') return { name: 'simulated-invoice-210.edi', simulated: true, text: [
    'ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>',
    'GS*IM*LBD*4PLOS*20261216*0600*905*X*004010', 'ST*210*1001',
    'B3**SIMINV210*SAMPLE-REF*PP**20261214*45000**20261214*035*LBD', 'C3*USD', 'LX*1',
    'L1*1*350*FR*35000****400****Linehaul', 'L1*2***10000****FUE****Fuel surcharge', 'L3*****45000', 'SE*8*1001', 'GE*1*905', 'IEA*1*000000905',
  ].join('~\n') + '~' };
  return { name: 'simulated-invoice-invoic.edi', simulated: true, text: [
    "UNA:+.? '", 'UNB+UNOA:1+HAPAG-LLOYD+XYZ-AG+261216:0600+15908', 'UNH+INV1000+INVOIC:D:99B:UN',
    'BGM+380+SIMINV001+9', 'DTM+137:20261215:102', 'CUX+2:USD:4', 'NAD+CA+HLCU::166', 'RFF+BM:SAMPLE-REF',
    'LIN+1++OF', 'IMD+F++:::Ocean freight', 'MOA+203:1450.00', 'UNS+S', 'MOA+77:1450.00', 'UNT+12+INV1000', 'UNZ+1+15908',
  ].join("'\n") + "'" };

}

/** A simulated 990 bound to a practice load and carrier. Delimiters are refused, never interpolated. */
export function practiceEdi990Sample(workspace: Workspace, loadRef: string, carrierCode: string, response: 'accepted' | 'rejected') {
  requireSandbox(workspace);
  if (!/^[A-Za-z0-9._/-]{1,40}$/.test(loadRef) || !/^[A-Za-z0-9]{2,10}$/.test(carrierCode) || (response !== 'accepted' && response !== 'rejected')) throw new Error('The practice load reference or carrier code cannot be represented in this sample.');
  const file = practiceEdiSample(workspace, 'x12-990');
  return { ...file, text: file.text.replace('B1*LBD*SAMPLE-LOAD**A', `B1*${carrierCode}*${loadRef}**${response === 'accepted' ? 'A' : 'D'}`) };
}

/** Reuse the server's validated parser and matching rules; nothing is stored or sent here. */
export function readPracticeEdi(workspace: Workspace, name: string, text: string, ships: Map<string, ShipmentState>, now: number, loads: readonly LoadState[] = []): PracticeEdiResult {
  requireSandbox(workspace);
  if (sniff(text) === 'x12') {
    try {
      const interchange = readX12(text);
      if (interchange.messages.some(m => m.type === '990')) {
        const reject = (reason: string): PracticeEdiResult => ({ format: 'X12 990', status: 'rejected', reason, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } });
        if (interchange.messages.length !== 1) return reject('Practice 990 requires exactly one transaction.');
        const segments = interchange.messages[0].segs;
        if (segments.length !== 3 || segments.map(tag).join(',') !== 'ST,B1,SE') return reject('Practice 990 supports only ST, B1 and SE; other terms need review.');
        const b1 = segments[1], carrier = el(b1, 1), reference = el(b1, 2), code = el(b1, 4);
        if (!carrier || !reference || (code !== 'A' && code !== 'D') || el(b1, 3) || b1.slice(5).some(e => e.some(c => c.trim()))) return reject('Unsupported or incomplete B1 response.');
        const matchingLoads = loads.filter(l => l.ref === reference);
        if (matchingLoads.length !== 1 || !matchingLoads[0].simulated || matchingLoads[0].status !== 'Tendering') return reject('Reference does not uniquely match a tendering simulated load.');
        const load = matchingLoads[0];
        const matches = load.legs.flatMap(l => l.tenders).filter(t => PARTY[t.partyId]?.code === carrier && t.loadId === load.id && t.status === 'sent' && t.expiresAt > now);
        if (matches.length !== 1) return reject('Carrier does not uniquely match an unexpired open tender.');
        const tender = matches[0];
        return { format: 'X12 990', status: 'ok', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 }, tenderCandidate: { loadId: load.id, tenderId: tender.id, partyId: tender.partyId, response: code === 'A' ? 'accepted' : 'rejected', simulated: true } };
      }
    } catch { /* Let the shared parser report malformed envelope details below. */ }
  }
  const result = ingest(name, text, ships, now);
  if (result.status === 'ok' && (result.format === 'INVOIC' || result.format === 'X12 210')) {
    const invoices = result.events.filter((e): e is Extract<KernelEvent, { type: 'INVOICE_RECEIVED' }> => e.type === 'INVOICE_RECEIVED');
    // Audit matches references case-insensitively and ignores spaces and hyphens. Use the same
    // normalization and include leg references, so an apparently unique match cannot resolve to
    // another shipment when the invoice is projected into audit.
    const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
    const events: KernelEvent[] = [];
    for (const e of invoices) {
      const matched = new Set<string>();
      for (const line of e.invoice.lines) {
        const ref = norm(line.ref || '');
        const hits = [...ships.values()].filter(s => ref && [s.plan.ref, ...Object.values(s.plan.refs), ...s.legs.flatMap(l => [l.details.container, l.details.lr, l.details.ewayBill])].some(r => (typeof r === 'string' || typeof r === 'number') && norm(String(r)) === ref));
        if (hits.length !== 1 || !hits[0].plan.sim || hits[0].events.some(x => x.ws === 'live'))
          return { ...result, status: 'rejected', reason: `Invoice reference ${ref || '(missing)'} does not uniquely match a sandbox shipment.`, events: [], counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
        matched.add(hits[0].id);
      }
      if (matched.size !== 1) return { ...result, status: 'rejected', reason: 'Each practice invoice must refer to one sandbox shipment.', events: [], counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
      const { ws: _ws, ...sandboxEvent } = e;
      events.push({ ...sandboxEvent, shipmentId: [...matched][0], source: 'sim', actor: 'sim' });
    }
    return { ...result, events };
  }
  if (result.format !== 'IFTSTA' && result.format !== 'X12 214')
    return { format: result.format, status: 'rejected', reason: result.reason ?? 'Only IFTSTA, X12 214, INVOIC and X12 210 files are supported in this practice reader.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
  const events = result.events.filter((e) => e.type === 'MILESTONE').map((e) => {
    const { ws: _ws, ...sandboxEvent } = e;
    return { ...sandboxEvent, source: 'sim' as const, note: `Simulated practice EDI: ${e.note ?? name}` } as KernelEvent;
  });
  const staging: StagingItem | null = result.staging ? (() => {
    const { ws: _ws, ...sandboxItem } = result.staging;
    return { ...sandboxItem, source: 'sim', label: `Simulated practice: ${sandboxItem.label}` };
  })() : null;
  return { ...result, events, staging };
}

