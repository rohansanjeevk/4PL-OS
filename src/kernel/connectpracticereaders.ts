// Sandbox-only previews for the systems named in Connect your data. Nothing is written.
import { sources } from './sources';
import { PracticeLoadTimeout, withPracticeLoadTimeout, type PracticeLoadSchedule } from './practiceloadtimeout';
import { PRACTICE_READERS, runPracticeReader, type PracticeReaderRun } from './practicereaders';
import type { SystemId } from './datafeeds';
import type { Workspace } from './work';

const readers: Record<SystemId, readonly string[]> = {
  dynamics: ['dynamics'], netsuite: ['netsuite'], oracle: ['netsuite', 'otm'], otm: ['otm'], other: [], sap: ['sap'], 'sap-tm': ['sap-tm'], sheets: [], tally: ['tally'], tms: ['otm', 'sap-tm'], zoho: ['zoho'],
};
export function connectPracticeOptions(systems: readonly SystemId[]) {
  const ids = [...new Set(systems.flatMap(s => readers[s] ?? []))];
  return ids.flatMap(id => {
    if (id === 'tally') return [{ id, name: 'Tally' }];
    const reader = PRACTICE_READERS.find(r => r.id === id);
    return reader ? [{ id, name: reader.name }] : [];
  });
}
export async function runConnectPractice(id: string, ws: Workspace): Promise<PracticeReaderRun> {
  if (ws !== 'sandbox') return { id, simulated: true, candidates: [], refused: ['Practice samples are available only in the sandbox.'], brokenRefused: [] };
  if (id !== 'tally') return runPracticeReader(id, ws);
  const m = await sources.tally.load(); // on demand (#2123)
  const sample = m.writeTallyXml({ ledgers: [{ name: 'SIM-LEDGER', parent: 'Practice' }], vouchers: [{ date: '20261222', type: 'Sales', number: 'SIM-VOUCHER', party: 'SIM-CUSTOMER', narration: 'Practice', lines: [{ ledger: 'SIM-LEDGER', amount: '100' }] }] }, false);
  const ledger = m.readTallyXml(sample.ledgers, false), voucher = m.readTallyXml(sample.vouchers, false);
  const broken = m.readTallyXml(sample.ledgers.replace('ENVELOPE', 'INVALID'), false);
  return { id, simulated: true, candidates: [...ledger.book.ledgers.map(l => `Ledger ${l.name} (simulated)`), ...voucher.book.vouchers.map(v => `Voucher ${v.number} (simulated)`)], refused: [ledger.error, voucher.error, ...ledger.refused.map(r => r.reason), ...voucher.refused.map(r => r.reason)].filter((s): s is string => !!s), brokenRefused: [broken.error, ...broken.refused.map(r => r.reason)].filter((s): s is string => !!s) };
}

/** A failed on-demand sample is not a successful preview or a refused record. */
export type ConnectPracticeAttempt = { state: 'ready'; run: PracticeReaderRun } | { state: 'unavailable'; message: string };
type PracticeRunner = (id: string, ws: Workspace) => Promise<PracticeReaderRun>;
export async function tryConnectPractice(id: string, ws: Workspace, run: PracticeRunner = runConnectPractice, schedule?: PracticeLoadSchedule): Promise<ConnectPracticeAttempt> {
  if (ws !== 'sandbox') return { state: 'unavailable', message: 'Practice samples are available only in the sandbox.' };
  try {
    return { state: 'ready', run: await withPracticeLoadTimeout(Promise.resolve().then(() => run(id, ws)), schedule) };
  } catch (error) {
    return { state: 'unavailable', message: error instanceof PracticeLoadTimeout ? 'This practice sample is taking too long. Reload this page, then try again.' : 'Could not load this practice sample. Reload this page, then try again.' };
  }
}
