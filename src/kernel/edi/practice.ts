// Sandbox-only EDI status examples. These are made-up identifiers and dates, never carrier messages.
import { ingest } from '../../../server/edi/ingest';
import type { KernelEvent, ShipmentState } from '../types';
import type { StagingItem } from '../intake';
import type { Workspace } from '../work';

export type PracticeEdiKind = 'x12-214' | 'iftsta';
export interface PracticeEdiResult {
  format: string;
  status: 'ok' | 'rejected';
  reason?: string;
  events: KernelEvent[];
  staging: StagingItem | null;
  counts: { milestones: number; staged: number; ignored: number; known: number; invoices: number };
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
  return kind === 'x12-214'
    ? { name: 'simulated-status-214.edi', text: sample214, simulated: true }
    : { name: 'simulated-status-iftsta.edi', text: sampleIftsta, simulated: true };
}

/** Reuse the server's validated parser and matching rules; nothing is stored or sent here. */
export function readPracticeEdi(workspace: Workspace, name: string, text: string, ships: Map<string, ShipmentState>, now: number): PracticeEdiResult {
  requireSandbox(workspace);
  const result = ingest(name, text, ships, now);
  if (result.format !== 'IFTSTA' && result.format !== 'X12 214')
    return { format: result.format, status: 'rejected', reason: result.reason ?? 'Only IFTSTA and X12 214 status files are supported in this practice reader.', events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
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
