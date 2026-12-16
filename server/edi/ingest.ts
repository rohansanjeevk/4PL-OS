// One EDI or CSV file in, events and intake items out (issue #105). Pure: the worker supplies the team's live
// shipments and stores the result. Run while the team's settings are held (places and carriers it added).
//
// Status files (IFTSTA, X12 214): a report becomes a MILESTONE only by the shared rule in carriers/match.ts,
// and only when its references point to exactly one shipment and its sender is the carrier on that leg.
// Everything else goes to the intake queue as one staging item per file, for a person to post or discard: an
// unknown reference, status, place or time zone is never guessed (CLAUDE.md rule 7). Progress notes and empty
// container moves are counted and left out.
// Invoice files (INVOIC, X12 210, CSV): INVOICE_RECEIVED for the freight audit; never an approval (rule 4).
// A file is rejected as a whole, with a reason, when it cannot be read or an invoice does not add up.
import { evtId, hash } from '../../src/kernel/ids';
import { LOC, PARTIES, PARTY } from '../../src/kernel/ref';
import { buildIndex, resolve, resolveLocation, zonedToUtc, type Candidate, type StagingItem } from '../../src/kernel/intake';
import { chargeFromText, type Invoice } from '../../src/kernel/audit';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { exactPlace, matchMilestone } from '../carriers/match';
import { EdiError, readInterchange, sniff } from './envelope';
import { iftsta, x12_214, type StatusReport } from './status';
import { invoic, invoiceCsv, x12_210, type InvoiceDraft } from './invoice';

export interface FileResult {
  format: string; // IFTSTA, X12 214, INVOIC, X12 210, CSV invoice
  status: 'ok' | 'rejected';
  reason?: string;
  events: KernelEvent[];
  staging: (StagingItem & { ws: 'live' }) | null;
  counts: { milestones: number; staged: number; ignored: number; known: number; invoices: number };
}

const zero = () => ({ milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 });
const CCY = ['INR', 'USD', 'EUR'];
const normName = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** The carrier a message names: a party by its code or id, or by its exact name ("HAPAG-LLOYD"). */
export function partyOf(names: string[]): string | undefined {
  for (const n of names) {
    const u = n.trim().toUpperCase();
    if (!u) continue;
    const p = PARTIES.find((x) => x.id === u || (x.code ?? '').toUpperCase() === u || normName(x.name) === normName(u));
    if (p) return p.id;
  }
  return undefined;
}

/** `key` names the file's intake item; the worker passes the file's hash, so reading a file again cannot queue it twice. */
export function ingest(name: string, text: string, ships: Map<string, ShipmentState>, now: number, key = `${name}|${now}`): FileResult {
  const reject = (format: string, reason: string): FileResult => ({ format, status: 'rejected', reason, events: [], staging: null, counts: zero() });
  if (!text.trim()) return reject('unknown', 'The file is empty.');
  const syntax = sniff(text);
  if (!syntax) {
    const drafts = invoiceCsv(text, name);
    if (!drafts) return reject('unknown', 'Not a file this OS reads: not EDIFACT, not X12, and not an invoice CSV (it needs carrier, invoice, currency and amount columns).');
    return invoices('CSV invoice', drafts, name, now);
  }
  let ic;
  try {
    ic = readInterchange(text);
  } catch (e) {
    return reject(syntax === 'x12' ? 'X12' : 'EDIFACT', e instanceof EdiError ? e.message : `Could not read the file: ${String(e)}`);
  }
  const types = [...new Set(ic.messages.map((m) => m.type))];
  if (types.length !== 1) return reject(syntax.toUpperCase(), types.length ? `One kind of message per file, please: found ${types.join(', ')}.` : 'The file has no messages.');
  const t = types[0];
  if (t === 'IFTSTA') return statuses('IFTSTA', iftsta(ic), name, ships, now, key);
  if (t === '214') return statuses('X12 214', x12_214(ic), name, ships, now, key);
  if (t === 'INVOIC') return invoices('INVOIC', invoic(ic), name, now);
  if (t === '210') return invoices('X12 210', x12_210(ic), name, now);
  return reject(syntax.toUpperCase(), `${t} messages are not read here yet (IFTSTA, INVOIC, X12 214 and 210 are).`);
}

function statuses(format: string, reports: StatusReport[], name: string, ships: Map<string, ShipmentState>, now: number, key: string): FileResult {
  const counts = zero();
  const events: KernelEvent[] = [];
  const staged: Candidate[] = [];
  const idx = buildIndex([...ships.values()]);
  const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
  // reference value -> shipments, once per file
  const byRef = new Map<string, Set<string>>();
  for (const [k, sid] of idx) {
    const v = k.slice(k.indexOf(':') + 1);
    if (!byRef.has(v)) byRef.set(v, new Set());
    byRef.get(v)!.add(sid);
  }
  reports.forEach((r, i) => {
    if (r.info || r.empty) {
      counts.ignored++;
      return;
    }
    const why = (reason: string) => staged.push(candidate(r, i, reason, idx, ships));
    if (!r.code) return why(`Status "${r.rawCode}" is not in the ${format} map`);
    const hits = new Set<string>();
    for (const ref of r.refs) for (const sid of byRef.get(norm(ref)) ?? []) hits.add(sid);
    if (hits.size !== 1) return why(hits.size ? `The references point to ${hits.size} shipments` : 'No shipment has these references');
    const s = ships.get([...hits][0])!;
    const party = partyOf(r.carrier);
    if (!party) return why(`Sender "${r.carrier.join(' / ')}" is not a carrier in the OS`);
    const legs = s.legs.filter((l) => l.mode === r.mode && l.partyId === party);
    if (!legs.length) return why(`${PARTY[party]?.name ?? party} does not run a ${r.mode} leg of ${s.plan.ref}`);
    const place = exactPlace(r.place);
    if (!place) return why(r.place ? `Place "${r.place}" is not a known place id, code or name` : 'No place given');
    if (!r.time) return why(r.rawTime ? `Cannot read time "${r.rawTime}"` : 'No time given');
    if (r.time.tz === 'unknown') return why(`Unknown time zone in "${r.rawTime}"`);
    const tz = r.time.tz ?? LOC[place]?.tz;
    if (!tz) return why(`No time zone for ${place}`);
    const at = zonedToUtc(r.time.y, r.time.mo, r.time.d, r.time.h, r.time.mi, tz);
    const results = legs.map((l) => ({ l, m: matchMilestone(l, { code: r.code!, classifier: r.classifier, at, place }, now) }));
    const fresh = results.filter((x) => x.m.kind === 'new');
    if (fresh.length > 1) return why('More than one leg could take this status');
    if (fresh.length === 1) {
      const { l } = fresh[0];
      counts.milestones++;
      events.push({
        id: evtId('edi', s.id, l.seq, r.code, r.classifier, at),
        aggregateId: s.id,
        shipmentId: s.id,
        type: 'MILESTONE',
        classifier: r.classifier,
        code: r.code,
        legSeq: l.seq,
        at,
        locationId: place,
        note: `From ${PARTY[party]?.name ?? party} EDI (${format} ${r.rawCode}), file ${name}`,
        occurredAt: at,
        recordedAt: now,
        source: 'edi',
        actor: `edi:${party}`,
        ws: 'live',
      } as KernelEvent);
      return;
    }
    if (results.some((x) => x.m.kind === 'known')) {
      counts.known++;
      return;
    }
    // "arrived at delivery" on a leg that ends in delivery: the delivery status will follow
    if (r.code === 'ARRIVED' && legs.some((l) => l.milestones.some((m) => m.code === 'DELIVERED' && m.locationId === place))) {
      counts.ignored++;
      return;
    }
    const first = results[0].m;
    why(first.kind === 'unmatched' ? `Does not match the plan: ${first.why}` : 'Does not match the plan');
  });
  counts.staged = staged.length;
  const staging: FileResult['staging'] = staged.length
    ? {
        id: `stg_edi_${hash(key)}`,
        source: 'edi',
        label: `${format} file ${name}`,
        template: format,
        createdAt: now,
        createdBy: 'system',
        status: 'pending',
        candidates: staged,
        raw: { filename: name, summary: `${counts.milestones} recorded automatically, ${staged.length} for you to check` },
        ws: 'live',
      }
    : null;
  return { format, status: 'ok', events, staging, counts };
}

/** A report a person must look at, as an intake candidate; resolved as far as the intake screen would. */
function candidate(r: StatusReport, row: number, reason: string, idx: Map<string, string>, ships: Map<string, ShipmentState>): Candidate {
  const box = r.refs.find((x) => /^[A-Z]{4}\d{7}$/.test(x.toUpperCase()));
  const other = r.refs.find((x) => x !== box);
  const location = exactPlace(r.place) ?? resolveLocation(r.place);
  const tz = r.time?.tz && r.time.tz !== 'unknown' ? r.time.tz : location ? LOC[location]?.tz : undefined;
  const c: Candidate = {
    row,
    refType: box ? 'container' : r.mode === 'road' ? 'lr' : 'mbl',
    ref: box ?? other,
    refs: { container: box, ...(r.mode === 'road' ? { lr: other } : { mbl: other }) },
    code: r.code,
    rawCode: r.rawCode,
    classifier: r.classifier,
    at: r.time && tz ? zonedToUtc(r.time.y, r.time.mo, r.time.d, r.time.h, r.time.mi, tz) : undefined,
    rawAt: r.rawTime,
    location,
    rawLocation: r.place,
    include: true,
    errors: [],
    warnings: [],
  };
  const out = resolve(c, idx, ships);
  out.warnings.unshift(`Not recorded automatically: ${reason}.`);
  return out;
}

function invoices(format: string, drafts: InvoiceDraft[], name: string, now: number): FileResult {
  const reject = (reason: string): FileResult => ({ format, status: 'rejected', reason, events: [], staging: null, counts: zero() });
  if (!drafts.length) return reject('The file has no invoices.');
  const events: KernelEvent[] = [];
  for (const d of drafts) {
    const at = `Invoice ${d.number || '(no number)'} (${d.message})`;
    const party = partyOf(d.carrier);
    if (!party) return reject(`${at}: "${d.carrier.join(' / ') || 'no carrier'}" is not a carrier in the OS.`);
    if (!d.number) return reject(`${at}: no invoice number.`);
    if (!d.date) return reject(`${at}: cannot read the date "${d.rawDate}".`);
    if (!CCY.includes(d.ccy.toUpperCase())) return reject(`${at}: currency "${d.ccy || 'none'}" is not one the OS keeps (INR, USD, EUR).`);
    if (!d.lines.length) return reject(`${at}: no lines.`);
    const bad = d.lines.findIndex((l) => !Number.isFinite(l.amount));
    if (bad >= 0) return reject(`${at}: line ${bad + 1} has no readable amount.`);
    const sum = Math.round(d.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
    if (d.total != null && (!Number.isFinite(d.total) || Math.abs(sum - d.total) > 0.01)) return reject(`${at}: the lines add up to ${sum.toFixed(2)} but the total says ${d.total}.`);
    const lines = d.lines.map((l, i) => {
      const code = chargeFromText(l.description || l.chargeRaw);
      const raw = code === 'OTHER' && l.chargeRaw ? ` (code ${l.chargeRaw})` : '';
      return { n: i + 1, code, description: `${l.description || l.chargeRaw || 'Charge'}${raw}`, ref: l.ref, amount: l.amount };
    });
    const invoice: Invoice = { id: `inv_edi_${hash(`${party}|${d.number.toUpperCase()}`)}`, partyId: party, number: d.number, date: Date.UTC(d.date.y, d.date.mo - 1, d.date.d), ccy: d.ccy.toUpperCase() as Invoice['ccy'], lines, total: sum, docRef: name };
    events.push({ id: evtId('edi', 'INVOICE', party, d.number.toUpperCase()), aggregateId: invoice.id, shipmentId: invoice.id, type: 'INVOICE_RECEIVED', invoice, occurredAt: invoice.date, recordedAt: now, source: 'edi', actor: `edi:${party}`, ws: 'live' } as KernelEvent);
  }
  return { format, status: 'ok', events, staging: null, counts: { ...zero(), invoices: events.length } };
}
