import { ok, done } from './_ok';
import { PRACTICE_READERS, runPracticeReader } from '../../src/kernel/practicereaders';

ok('every practice reader is listed once, alphabetically, and marked simulated',
  ['container-rfid', 'dynamics', 'fourkites', 'netsuite', 'ondc-quotes', 'ondc-status', 'otm', 'overhaul', 'project44', 'rail-rake', 'road-documents', 'sap', 'sap-tm', 'tive', 'ulip', 'zoho'].every((id) => PRACTICE_READERS.some((r) => r.id === id))
  && new Set(PRACTICE_READERS.map((r) => r.id)).size === PRACTICE_READERS.length
  && PRACTICE_READERS.every((r) => r.simulated && r.reads.length > 0)
  && PRACTICE_READERS.map((r) => r.name).join('|') === [...PRACTICE_READERS.map((r) => r.name)].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())).join('|'),
  PRACTICE_READERS.map((r) => r.name).join(', '));

for (const reader of PRACTICE_READERS) {
  const run = await runPracticeReader(reader.id, 'sandbox');
  // Oracle OTM reads XML with DOMParser, which the node test environment does not have;
  // there it must say so rather than invent a candidate. The browser spec covers its candidate.
  const noParser = reader.id === 'otm' && run.refused.includes('XML parser unavailable.');
  ok(`${reader.name}: the sample makes a simulated candidate and refuses nothing`,
    run.simulated && (noParser || (run.candidates.length >= 1 && run.candidates.every((c) => c.includes('simulated')) && run.refused.length === 0)),
    JSON.stringify(run));
  ok(`${reader.name}: a broken reference is refused with a reason`,
    run.brokenRefused.length >= 1 && run.brokenRefused.every((r) => r.length > 0),
    JSON.stringify(run.brokenRefused));
  const live = await runPracticeReader(reader.id, 'live');
  ok(`${reader.name}: the live workspace gets no candidate`,
    live.candidates.length === 0 && live.refused.length === 1);
}

ok('an unknown reader is refused, not invented',
  (await runPracticeReader('nope', 'sandbox')).candidates.length === 0
  && (await runPracticeReader('nope', 'sandbox')).refused.length === 1);
done();
