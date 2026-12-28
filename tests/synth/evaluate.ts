// Runs 4PL OS's own engines over one synthetic business (synth4pl.ts) and scores them against what was planted.
// Headless: the same kernel functions the screens call, with no AI (every AI feature is scored on its rule
// fallback). The browser walk-through and screen timings are in tests/browser/synth4pl.spec.ts.
import type { ExceptionState, KernelEvent, ShipmentState } from '../../src/kernel/types';
import { applyReference, CLIENTS as REF_CLIENTS, LOCATIONS, PARTIES as REF_PARTIES, isBuiltin } from '../../src/kernel/ref';
import { applyLanes, allLanes } from '../../src/kernel/lanes';
import { projectReference } from '../../src/kernel/work';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { docHits, mismatches, projectDocs } from '../../src/kernel/docs';
import { matchInvoices, projectAudit, type InvoiceState } from '../../src/kernel/audit';
import { projectTds, tdsRule } from '../../src/kernel/tds';
import { gstinErrors } from '../../src/kernel/gst';
import { dataQuality } from '../../src/kernel/dataquality';
import { parseCsv, candidateWhen, resolve, TEMPLATES, buildIndex, locationChoices } from '../../src/kernel/intake';
import { fileCandidates } from '../../src/kernel/intakefile';
import { guessMapping, readOrders, readRateCards, toRecords } from '../../src/kernel/sheets';
import { readWorkbook } from '../../src/kernel/refsheets';
import { roadPapers } from '../../src/kernel/compliance';
import { parseQuestion, retrieve, answerByRules } from '../../src/kernel/ask';
import { portalView } from '../../src/kernel/portal';
import { refused } from '../../src/kernel/roles';
import { buildRows, MEASURE } from '../../src/kernel/metrics';
import { seaLeg } from '../../src/kernel/searoutes';
import { networkMap } from '../../src/kernel/netmap';
import { replay } from '../../src/kernel/learneta';
import { runCheck } from '../../src/kernel/learnetacheck';
import { MODE_SLA, shipSla } from '../../src/kernel/sla';
import { H, D } from '../../src/kernel/ids';
import { SEA_KM_REAL, LANES, CLIENTS, PARTIES, SITES, type PlantKind, type Synth } from './synth4pl';

export type Status = 'works' | 'partly' | 'broken' | 'not run';
export interface AreaResult {
  area: string;
  status: Status;
  note: string;
  /** planted problems this part should catch: caught, missed, and wrong alarms on clean items */
  caught?: number;
  missed?: number;
  falseAlarms?: number;
  cleanChecked?: number;
  ms?: number;
  detail?: Record<string, unknown>;
}
export interface Score {
  seed: number;
  counts: { shipments: number; events: number; invoices: number; planted: number };
  areas: AreaResult[];
  byKind: Record<string, { caught: number; missed: number }>;
  timings: Record<string, number>;
}

const time = <T,>(timings: Record<string, number>, k: string, f: () => T): T => {
  const t = performance.now();
  const v = f();
  timings[k] = Math.round((performance.now() - t) * 10) / 10;
  return v;
};
const statusOf = (caught: number, missed: number, fa: number, clean: number): Status => {
  const recall = caught + missed ? caught / (caught + missed) : 1;
  const far = clean ? fa / clean : 0;
  if (recall >= 0.95 && far <= 0.02) return 'works';
  if (recall >= 0.5 && far <= 0.15) return 'partly';
  return 'broken';
};

export function evaluate(s: Synth, seed: number): Score {
  const timings: Record<string, number> = {};
  const areas: AreaResult[] = [];
  const byKind: Score['byKind'] = {};
  const mark = (k: PlantKind, ok: boolean) => {
    const b = (byKind[k] ??= { caught: 0, missed: 0 });
    if (ok) b.caught++;
    else b.missed++;
  };
  const planted = (k: PlantKind) => s.truth.planted.filter((p) => p.kind === k);
  const now = s.now;
  const events = s.events;
  const run = (area: string, f: () => Omit<AreaResult, 'area'>) => {
    const t = performance.now();
    try {
      areas.push({ area, ...f(), ms: Math.round(performance.now() - t) });
    } catch (e) {
      areas.push({ area, status: 'broken', note: `Threw: ${(e as Error).message}`, ms: Math.round(performance.now() - t) });
    }
  };

  // ---- master data import, before anything is projected (the reference lists are as the OS ships them) ----
  applyReference({ clients: [], parties: [], locations: [], lanes: [] }, true);
  applyLanes([], true);
  run('Onboarding workbook: clients, carriers, sites, lanes', () => {
    const sheets = s.files.filter((f) => f.kind === 'workbook-sheet').map((f) => ({ name: f.name, rows: f.rows! }));
    const known = <T extends { id: string }>(list: T[], builtin: (id: string) => boolean) => ({ list: [...list], builtin, taken: (id: string) => list.some((x) => x.id === id) });
    const wb = time(timings, 'import.workbook', () => readWorkbook(sheets, { clients: known(REF_CLIENTS, isBuiltin.client), parties: known(REF_PARTIES, isBuiltin.party), sites: known(LOCATIONS, isBuiltin.location), lanes: [] }));
    let caught = 0,
      missed = 0;
    const errRows = (sheet: string) => new Set(wb.errors.filter((e) => e.sheet === sheet).map((e) => e.row));
    const missedRows: string[] = [];
    for (const f of s.files.filter((x) => x.kind === 'workbook-sheet')) {
      const er = errRows(f.name);
      for (const b of f.badRows) {
        const hit = er.has(b.row);
        hit ? caught++ : (missed++, missedRows.push(`${f.name} row ${b.row}: ${b.why}`));
        mark('import_row', hit);
      }
    }
    const goodWanted = CLIENTS.length + PARTIES.length + SITES.length + LANES.length;
    const written = wb.clients.write.length + wb.parties.write.length + wb.sites.write.length + wb.lanes.write.length;
    const goodErr = wb.errors.filter((e) => !s.files.find((f) => f.name === e.sheet)?.badRows.some((b) => b.row === e.row));
    return {
      status: statusOf(caught, missed, goodErr.length, goodWanted),
      note: `${written} of ${goodWanted} good records would be written; ${caught} of ${caught + missed} bad rows refused${missedRows.length ? `; let through: ${missedRows.join('; ')}` : ''}${goodErr.length ? `; good rows refused: ${goodErr.slice(0, 3).map((e) => `${e.sheet} ${e.row} ${e.msg}`).join('; ')}` : ''}`,
      caught,
      missed,
      falseAlarms: goodErr.length,
      cleanChecked: goodWanted,
      detail: { written, goodWanted, missedRows, goodErr: goodErr.slice(0, 10) },
    };
  });

  // ---- the business's own reference data, as the kernel folds it in ----
  const ref = projectReference(events);
  applyReference(ref, true);
  applyLanes(ref.lanes, true);
  const ships = time(timings, 'project', () => project(events, now));
  const docsP = time(timings, 'docs.project', () => projectDocs(events));
  const extra = docHits(ships, docsP);
  const exceptions: ExceptionState[] = time(timings, 'exceptions', () => deriveExceptions(ships, events, now, Infinity, extra));
  const exBy = new Map<string, ExceptionState[]>();
  for (const x of exceptions) exBy.set(x.shipmentId, [...(exBy.get(x.shipmentId) ?? []), x]);

  run('Shipment tracking and alerts', () => {
    const want: [PlantKind, string][] = [
      ['overdue_milestone', 'MILESTONE_OVERDUE'],
      ['eta_drift', 'ETA_DRIFT'],
      ['customs_dwell', 'CUSTOMS_DWELL'],
      ['silent_truck', 'SILENT_LEG'],
      ['eway_expiry', 'EWAY_EXPIRY'],
      ['skipped_milestone', 'MISSING_MILESTONE'],
      ['missing_pod', 'POD_MISSING'],
    ];
    let caught = 0,
      missed = 0;
    const misses: string[] = [];
    for (const [k, rule] of want)
      for (const p of planted(k)) {
        const hit = (exBy.get(p.shipmentId!) ?? []).some((x) => x.rule === rule);
        mark(k, hit);
        hit ? caught++ : (missed++, misses.length < 8 && misses.push(`${k} on ${p.ref} (${p.detail})`));
      }
    // wrong alarms: exceptions on moving shipments with nothing planted, and on delivered history (except POD)
    const plantedIds = new Set(s.truth.planted.filter((p) => p.shipmentId && !p.kind.startsWith('doc_') && !['base_overcharge', 'within_tolerance', 'unexpected_charge', 'wrong_equipment_rate', 'demurrage_inflated', 'bad_reference', 'fuel_overbilled', 'old_rate_after_revision', 'billed_before_delivery', 'billed_without_pod'].includes(p.kind)).map((p) => p.shipmentId!));
    // moving shipments with a real, unplanted delay (generated with the full spread) and those of the late reporter: their alerts are earned
    const lateRep = new Set(s.truth.shipments.filter((x) => x.inFlight && (x.natural || ships.get(x.id)?.legs.some((l) => l.partyId === 'NRMH'))).map((x) => x.id));
    const natural = s.truth.shipments.filter((x) => x.natural);
    const naturalAlerted = natural.filter((x) => (exBy.get(x.id) ?? []).some((e) => e.rule === 'ETA_DRIFT' || e.rule === 'MILESTONE_OVERDUE' || e.rule === 'CUSTOMS_DWELL')).length;
    const fa = exceptions.filter((x) => x.rule !== 'DOC_MISMATCH' && !plantedIds.has(x.shipmentId) && !lateRep.has(x.shipmentId));
    const byRule: Record<string, number> = {};
    for (const x of fa) byRule[x.rule] = (byRule[x.rule] ?? 0) + 1;
    const clean = [...ships.values()].filter((x) => !plantedIds.has(x.id) && !lateRep.has(x.id)).length;
    return {
      status: statusOf(caught, missed, fa.length, clean),
      note: `${caught} of ${caught + missed} planted problems raised the right exception; ${fa.length} exceptions on ${clean} shipments with nothing planted${fa.length ? ` (${Object.entries(byRule).map(([r, n]) => `${r} ${n}`).join(', ')})` : ''}${misses.length ? `. Missed: ${misses.join('; ')}` : ''}. Unplanted real delays still moving: ${natural.length}, ${naturalAlerted} of them alerted`,
      caught,
      missed,
      falseAlarms: fa.length,
      cleanChecked: clean,
      detail: { byRule, natural: natural.length, naturalAlerted, examples: fa.slice(0, 5).map((x) => `${ships.get(x.shipmentId)?.plan.ref} ${x.rule}: ${x.title}`), openExceptions: exceptions.length },
    };
  });

  run('E-way bill papers (road compliance)', () => {
    let caught = 0,
      missed = 0;
    for (const p of [...planted('eway_missing'), ...planted('eway_expiry')]) {
      const sh = ships.get(p.shipmentId!)!;
      const hit = roadPapers(sh, docsP.docs.get(sh.id) ?? [], now).length > 0;
      mark(p.kind, hit);
      hit ? caught++ : missed++;
    }
    const plantedIds = new Set([...planted('eway_missing'), ...planted('eway_expiry'), ...planted('eta_drift'), ...planted('silent_truck'), ...planted('overdue_milestone'), ...planted('customs_dwell')].map((p) => p.shipmentId).concat(s.truth.shipments.filter((x) => x.natural).map((x) => x.id)));
    let fa = 0,
      clean = 0;
    const ex: string[] = [];
    for (const sh of ships.values()) {
      if (sh.actualDelivery || plantedIds.has(sh.id)) continue;
      clean++;
      const r = roadPapers(sh, docsP.docs.get(sh.id) ?? [], now);
      if (r.length) {
        fa++;
        if (ex.length < 3) ex.push(`${sh.plan.ref}: ${r[0].issue}`);
      }
    }
    return { status: statusOf(caught, missed, fa, clean), note: `${caught} of ${caught + missed} planted e-way bill problems found; ${fa} flagged on ${clean} other moving shipments${ex.length ? ` (${ex.join('; ')})` : ''}`, caught, missed, falseAlarms: fa, cleanChecked: clean };
  });

  run('Carrier data quality (late reporting)', () => {
    const dq = time(timings, 'dataquality', () => dataQuality(ships.values(), now));
    const worst = [...dq.carrier].filter((c) => c.parts.late.chances >= 20).sort((a, b) => (b.parts.late.rate ?? 0) - (a.parts.late.rate ?? 0));
    const top = worst[0]?.key;
    const ok = top === 'NRMH';
    mark('late_reporter', ok);
    return { status: ok ? 'works' : 'broken', note: `Worst carrier on late messages: ${top} (${Math.round((worst[0]?.parts.late.rate ?? 0) * 100)}% late); planted late reporter is NRMH. Next: ${worst.slice(1, 3).map((c) => `${c.key} ${Math.round((c.parts.late.rate ?? 0) * 100)}%`).join(', ')}`, caught: ok ? 1 : 0, missed: ok ? 0 : 1 };
  });

  run('Documents: reading and checking against the booking', () => {
    const field: Record<string, string[]> = { doc_weight: ['grossWeightKg'], doc_pieces: ['pieces'], doc_container: ['Container'], doc_consignee: ['consignee', 'shipper'], doc_hs: ['hsCodes'], doc_value: ['value'], doc_pol: ['pol'] };
    let caught = 0,
      missed = 0;
    const misses: string[] = [];
    const plantedShips = new Set<string>();
    for (const k of Object.keys(field) as PlantKind[])
      for (const p of planted(k)) {
        plantedShips.add(p.shipmentId!);
        const mm = mismatches(ships.get(p.shipmentId!)!, docsP.docs.get(p.shipmentId!) ?? [], docsP.decisions);
        const hit = mm.some((m) => field[k].includes(m.field));
        mark(k, hit);
        hit ? caught++ : (missed++, misses.length < 6 && misses.push(`${k} on ${p.ref}`));
      }
    let fa = 0,
      clean = 0;
    const ex: string[] = [];
    for (const [sid, ds] of docsP.docs) {
      if (plantedShips.has(sid)) continue;
      clean++;
      const mm = mismatches(ships.get(sid)!, ds, docsP.decisions);
      if (mm.length) {
        fa++;
        if (ex.length < 4) ex.push(`${ships.get(sid)!.plan.ref} ${mm[0].field}: “${mm[0].document}” vs “${mm[0].booking}”`);
      }
    }
    const unread = [...docsP.docs.values()].flat().filter((d) => d.unread?.length).length;
    return { status: statusOf(caught, missed, fa, clean), note: `${caught} of ${caught + missed} planted document differences found; ${fa} of ${clean} clean document sets flagged${ex.length ? ` (${ex.join('; ')})` : ''}; ${unread} documents with a field the reader could not make out${misses.length ? `. Missed: ${misses.join(', ')}` : ''}`, caught, missed, falseAlarms: fa, cleanChecked: clean, detail: { unread, examples: ex } };
  });

  // ---- freight audit ----
  const auditP = time(timings, 'audit.project', () => projectAudit(events, ships, new Map()));
  const matched = time(timings, 'audit.match', () => matchInvoices(auditP));
  const invById = new Map<string, InvoiceState>(matched.invoices.map((i) => [i.id, i]));
  run('Freight audit: three-way match', () => {
    const lineKinds: [PlantKind, string[]][] = [
      ['base_overcharge', ['over']],
      ['wrong_equipment_rate', ['over']],
      ['demurrage_inflated', ['over']],
      ['fuel_overbilled', ['over']],
      ['old_rate_after_revision', ['over']],
      ['unexpected_charge', ['unexpected', 'over']],
      ['rebilled_line', ['duplicate']],
      ['bad_reference', ['unmatched']],
    ];
    let caught = 0,
      missed = 0,
      caughtInr = 0,
      atStakeInr = 0;
    const misses: Record<string, string[]> = {};
    const miss = (k: string, t: string) => ((misses[k] ??= []).length < 3 ? misses[k].push(t) : 0);
    for (const [k, st] of lineKinds)
      for (const p of planted(k)) {
        const inv = invById.get(p.invoiceId!);
        const m = inv?.matches.find((x) => x.n === p.line);
        const hit = !!inv && inv.status !== 'Clean' && !!m && st.includes(m.status);
        mark(k, hit);
        atStakeInr += p.inr ?? 0;
        if (hit) {
          caught++;
          caughtInr += p.inr ?? 0;
        } else {
          missed++;
          miss(k, `${inv?.number} line ${p.line}: ${m?.status} (${m?.why?.slice(0, 120)})`);
        }
      }
    for (const p of planted('duplicate_invoice')) {
      const inv = invById.get(p.invoiceId!);
      const hit = !!inv && (!!inv.duplicateOf || inv.matches.every((m) => m.status === 'duplicate'));
      mark('duplicate_invoice', hit);
      atStakeInr += p.inr ?? 0;
      hit ? (caught++, (caughtInr += p.inr ?? 0)) : (missed++, miss('duplicate_invoice', inv?.number ?? '?'));
    }
    for (const [k, word] of [['billed_before_delivery', 'before delivery'], ['billed_without_pod', 'proof of delivery']] as [PlantKind, string][])
      for (const p of planted(k)) {
        const inv = invById.get(p.invoiceId!);
        const hit = !!inv && inv.holds.some((h) => h.includes(word));
        mark(k, hit);
        hit ? caught++ : (missed++, miss(k, `${inv?.number}: holds ${inv?.holds.join('; ') || 'none'}`));
      }
    // the small difference inside tolerance should pass
    let tolOk = 0;
    for (const p of planted('within_tolerance')) {
      const m = invById.get(p.invoiceId!)?.matches.find((x) => x.n === p.line);
      if (m?.status === 'ok' || m?.status === 'under') tolOk++;
    }
    // wrong alarms: invoices with nothing planted that the audit sends to review
    const clean = s.truth.cleanInvoices.map((id) => invById.get(id)!).filter(Boolean);
    const fa = clean.filter((i) => i.status !== 'Clean');
    const why: Record<string, number> = {};
    for (const i of fa) {
      for (const m of i.matches) if (!['ok', 'pass', 'accepted', 'under'].includes(m.status)) why[`line ${m.status} ${m.code}`] = (why[`line ${m.status} ${m.code}`] ?? 0) + 1;
      for (const h of i.holds) {
        const k = h.replace(/^[^:]+: /, 'hold: ');
        why[k] = (why[k] ?? 0) + 1;
      }
    }
    const ex = fa.slice(0, 4).map((i) => {
      const m = i.matches.find((x) => !['ok', 'pass', 'accepted', 'under'].includes(x.status));
      return `${i.number} ${m ? `${m.code} ${m.status}: ${m.why.slice(0, 140)}` : i.holds[0]}`;
    });
    const overInr = matched.invoices.reduce((a, i) => a + i.overbilledInr, 0);
    return {
      status: statusOf(caught, missed, fa.length, clean.length),
      note: `${caught} of ${caught + missed} planted invoice problems caught (₹${Math.round(caughtInr).toLocaleString('en-IN')} of ₹${Math.round(atStakeInr).toLocaleString('en-IN')} at stake); ${tolOk} of ${planted('within_tolerance').length} differences inside tolerance passed; ${fa.length} of ${clean.length} clean invoices sent to review${Object.keys(why).length ? ` (${Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${k} ×${n}`).join(', ')})` : ''}`,
      caught,
      missed,
      falseAlarms: fa.length,
      cleanChecked: clean.length,
      detail: { misses, why, examples: ex, caughtInr: Math.round(caughtInr), atStakeInr: Math.round(atStakeInr), overbilledFlaggedInr: Math.round(overInr), tolOk, spendInr: s.truth.spendInr },
    };
  });

  run('GST on carrier invoices', () => {
    let caught = 0,
      missed = 0;
    for (const k of ['gst_wrong_amount', 'gst_on_reverse_charge'] as PlantKind[])
      for (const p of planted(k)) {
        const inv = invById.get(p.invoiceId!);
        const hit = !!inv && inv.status !== 'Clean' && inv.matches.some((m) => m.code === 'TAX' && m.status !== 'pass');
        mark(k, hit);
        hit ? caught++ : missed++;
      }
    const gstinBad = [...CLIENTS, ...PARTIES].filter((x) => x.gstin && gstinErrors(x.gstin).length).length;
    return { status: caught + missed === 0 ? 'not run' : statusOf(caught, missed, 0, 1), note: `${caught} of ${caught + missed} invoices with wrong GST flagged. All ${CLIENTS.length + PARTIES.filter((p) => p.gstin).length} GSTINs in the master data check out${gstinBad ? ` except ${gstinBad}` : ''}`, caught, missed };
  });

  run('TDS on carrier payments', () => {
    const st = projectTds(events);
    const r = (p: string) => tdsRule(st.carriers.get(p), st.rates, now);
    const checks: [PlantKind, string, boolean][] = [
      ['tds_old_declaration', 'NRMH', r('NRMH').pct === 1 && r('NRMH').basis === 'individual'],
      ['tds_not_recorded', 'BHFM', r('BHFM').basis === 'not recorded'],
      ['tds_no_pan', 'BSPW', r('BSPW').pct === 20],
    ];
    for (const [k, , ok] of checks) mark(k, ok);
    const dcfc = r('DCFC');
    const good = checks.filter((c) => c[2]).length;
    return { status: good === 3 && dcfc.pct === 0 ? 'works' : 'broken', note: `${good} of 3 planted TDS cases handled; declaration held this year gives ${dcfc.pct}% (${dcfc.basis})`, caught: good, missed: 3 - good };
  });

  // ---- other imports, against the business's data ----
  run('Carrier status file import', () => {
    const f = s.files.find((x) => x.kind === 'status')!;
    const rows = parseCsv(f.text!);
    const [h, ...rest] = rows;
    const tpl = TEMPLATES.find((t) => t.detect(h));
    if (!tpl) return { status: 'broken', note: 'No template recognised the transporter sheet' };
    const idx = buildIndex([...ships.values()]);
    const cands = fileCandidates(rest.map((r, i) => tpl.toCandidate(Object.fromEntries(h.map((k, j) => [k, r[j] ?? ''])), i + 2))).map((c) => resolve(c, idx, ships, now));
    let caught = 0,
      missed = 0;
    const misses: string[] = [];
    for (const b of f.badRows) {
      const c = cands.find((x) => x.row === b.row)!;
      const flagged = c.errors.length > 0 || (b.why.startsWith('an address') && (c.warnings.some((w) => /place|location/i.test(w)) || !c.location || c.location !== c.rawLocation));
      // the address row: flagged only if the OS says it could not place it
      const hit = b.why.startsWith('an address') ? c.errors.length > 0 || c.warnings.some((w) => /place|location|address/i.test(w)) : flagged;
      mark('import_row', hit);
      hit ? caught++ : (missed++, misses.push(`row ${b.row} (${b.why}): accepted${c.location ? ` at ${c.location}` : ''}`));
    }
    const good = cands.filter((c) => !f.badRows.some((b) => b.row === c.row));
    // A city or abbreviated site is not a confirmed site. Asking is correct when the actual
    // site is among the suggestions; count it separately instead of calling it a wrong alarm.
    const needsPlace = (c: typeof good[number]) => {
      if (!c.errors.length || !c.rawLocation || !c.shipmentId || !c.legSeq || !c.code || !c.rawAt) return false;
      if (!c.errors.every((e) => e === 'Choose the place to read its local time.' || e.startsWith(`Place "${c.rawLocation!.trim()}" needs confirmation`))) return false;
      const expected = ships.get(c.shipmentId)?.legs.find((l) => l.seq === c.legSeq)?.milestones.find((m) => m.code === c.code)?.locationId;
      const place = LOCATIONS.find((l) => l.id === expected);
      const at = place && candidateWhen(c, place.tz);
      return !!expected && at != null && (c.classifier !== 'ACT' || at <= now + 2 * H) && locationChoices(c.rawLocation).includes(expected);
    };
    const confirmPlace = good.filter(needsPlace);
    const goodErr = good.filter((c) => c.errors.length && !needsPlace(c));
    const wrongPlace = good.filter((c) => c.location && c.legSeq && ships.get(c.shipmentId!)?.legs.find((l) => l.seq === c.legSeq)?.milestones.find((m) => m.code === c.code)?.locationId !== c.location);
    return {
      status: statusOf(caught, missed, goodErr.length + wrongPlace.length, good.length),
      note: `${tpl.name}: ${good.length - goodErr.length - confirmPlace.length} of ${good.length} good rows ready to post, ${confirmPlace.length} need a place confirmed, ${wrongPlace.length} placed at the wrong site; ${caught} of ${caught + missed} bad rows held back${misses.length ? `. Let through: ${misses.join('; ')}` : ''}${goodErr.length ? `. Good rows refused: ${[...new Set(goodErr.map((c) => c.errors[0]))].slice(0, 3).join('; ')}` : ''}`,
      caught,
      missed,
      falseAlarms: goodErr.length + wrongPlace.length,
      cleanChecked: good.length,
      detail: { needPlaceConfirmation: confirmPlace.length },
    };
  });

  run('Client order sheet import', () => {
    const f = s.files.find((x) => x.kind === 'orders')!;
    const m = guessMapping(toRecords(f.rows!).headers, 'orders');
    const r = readOrders(f.rows!, m, { has: () => false });
    const er = new Set(r.errors.map((e) => e.row));
    let caught = 0,
      missed = 0;
    const misses: string[] = [];
    for (const b of f.badRows) {
      const hit = er.has(b.row);
      mark('import_row', hit);
      hit ? caught++ : (missed++, misses.push(`row ${b.row}: ${b.why}`));
    }
    const goodN = f.rows!.length - 1 - f.badRows.length;
    const goodErr = r.errors.filter((e) => !f.badRows.some((b) => b.row === e.row));
    return { status: statusOf(caught, missed, goodErr.length, goodN), note: `${r.orders.length} of ${goodN} good orders read; ${caught} of ${caught + missed} bad rows refused${misses.length ? `. Let through: ${misses.join('; ')}` : ''}${goodErr.length ? `. Good rows refused: ${goodErr.slice(0, 3).map((e) => `row ${e.row} ${e.msg}`).join('; ')}` : ''}`, caught, missed, falseAlarms: goodErr.length, cleanChecked: goodN };
  });

  run('Carrier rate sheet import', () => {
    const f = s.files.find((x) => x.kind === 'rates')!;
    const m = guessMapping(toRecords(f.rows!).headers, 'rates');
    const r = readRateCards(f.rows!, m, auditP.cards, now, f.name);
    const er = new Set(r.errors.map((e) => e.row));
    let caught = 0,
      missed = 0;
    const misses: string[] = [];
    for (const b of f.badRows) {
      const hit = er.has(b.row);
      mark('import_row', hit);
      hit ? caught++ : (missed++, misses.push(`row ${b.row}: ${b.why}`));
    }
    const goodN = f.rows!.length - 1 - f.badRows.length;
    const goodErr = r.errors.filter((e) => !f.badRows.some((b) => b.row === e.row));
    return { status: statusOf(caught, missed, goodErr.length, goodN), note: `${r.cards.length} rate cards from ${goodN} good rows; ${caught} of ${caught + missed} bad rows refused${misses.length ? `. Let through: ${misses.join('; ')}` : ''}${goodErr.length ? `. Good rows refused: ${goodErr.slice(0, 3).map((e) => `row ${e.row} ${e.msg}`).join('; ')}` : ''}`, caught, missed, falseAlarms: goodErr.length, cleanChecked: goodN };
  });

  // ---- reports ----
  run('Reports: on-time rate and median delay', () => {
    const f = { from: s.start, to: now + D };
    const rows = time(timings, 'metrics.rows', () => buildRows(f as never, ships.values(), exceptions, matched.contractFor, new Map(), new Map()));
    const on = MEASURE.onTime.calc(rows);
    // the generator's own view: delivered within the main mode's grace of the plan
    const truth = s.truth.shipments.filter((x) => x.delivered && x.lateH != null);
    const mainMode = (id: string) => {
      const sh = ships.get(id)!;
      return sh.modes.includes('ocean') ? 'ocean' : sh.modes.includes('air') ? 'air' : 'road';
    };
    const k = truth.filter((x) => x.lateH! <= MODE_SLA[mainMode(x.id)].etaDriftH!).length;
    const tv = k / truth.length;
    const ok = Math.abs((on.value ?? 0) - tv) < 0.005 && rows.length === truth.length;
    return { status: ok ? 'works' : 'broken', note: `On time ${((on.value ?? 0) * 100).toFixed(1)}% (range ${((on.lo ?? 0) * 100).toFixed(1)} to ${((on.hi ?? 0) * 100).toFixed(1)}%) over ${rows.length} deliveries; the generator's own count is ${(tv * 100).toFixed(1)}% over ${truth.length}` };
  });

  run('Ask the OS (rule answers, no AI)', () => {
    const qs: [string, (x: ShipmentState) => boolean][] = [
      ['Which Kaveri shipments are in customs?', (x) => x.plan.clientId === 'KAVT' && x.status === 'In customs'],
      ['Show late Orbit shipments', (x) => x.plan.clientId === 'ORBE' && !x.actualDelivery && x.driftH > shipSla(x).etaDriftH],
      ['Saraswati shipments by air in transit', (x) => x.plan.clientId === 'SARP' && !x.actualDelivery && x.status !== 'Planned' && x.modes.includes('air')],
      ['Which shipments have open exceptions?', (x) => (exBy.get(x.id) ?? []).some((e) => e.state === 'open')],
    ];
    const out: string[] = [];
    let good = 0;
    // a question naming one shipment by the team's own reference
    const one = [...ships.values()].find((x) => !x.actualDelivery && x.status !== 'Planned')!;
    qs.push([`Where is ${one.plan.ref}?`, (x) => x.id === one.id]);
    for (const [q, want] of qs) {
      const p = parseQuestion(q, now);
      const m = retrieve(ships.values(), exceptions, p, 2000);
      const a = answerByRules(p, m, ships.size);
      const got = new Set(a.cites);
      const exp = [...ships.values()].filter(want).map((x) => x.id);
      const hits = exp.filter((id) => got.has(id)).length;
      const extraN = [...got].filter((id) => !exp.includes(id)).length;
      if (hits === exp.length && extraN <= Math.max(1, exp.length * 0.1)) good++;
      out.push(`“${q}”: ${got.size} cited, ${hits} of ${exp.length} expected${extraN ? `, ${extraN} not expected` : ''} [${p.words.join('; ')}]`);
    }
    return { status: good === qs.length ? 'works' : good >= qs.length / 2 ? 'partly' : 'broken', note: out.join(' | ') };
  });

  run('Client portal: own shipments only, no money', () => {
    const live = events.map((e) => ({ ...e, ws: 'live' as const }));
    const v = portalView(live as KernelEvent[], 'KAVT', now, 90);
    const json = JSON.stringify({ rows: v.rows, updates: v.updates });
    const foreign = v.rows.filter((r) => ships.get((r as { id?: string }).id ?? '')?.plan.clientId !== 'KAVT').length;
    const money = /margin|revenue|costInr|cost_inr|rate":|amountInr|"inr/i.test(json);
    const expected = [...ships.values()].filter((x) => x.plan.clientId === 'KAVT').length;
    const ok = foreign === 0 && !money && v.rows.length > 0;
    return { status: ok ? 'works' : 'broken', note: `Kaveri's portal lists ${v.rows.length} shipments (Kaveri has ${expected} in all), ${foreign} belonging to another client; money fields ${money ? 'FOUND' : 'absent'}; on time ${v.onTime.value != null ? (v.onTime.value * 100).toFixed(1) + '%' : 'n/a'} over ${v.delivered.value ?? 0} deliveries in 90 days` };
  });

  run('Team roles: who may write what', () => {
    const doc = (type: string) => ({ kind: 'event', event: { type, actor: 'x' } });
    const cases: [string, string, boolean][] = [
      ['viewer', 'MILESTONE', false],
      ['contributor', 'MILESTONE', true],
      ['contributor', 'REF_PARTY_SET', false],
      ['admin', 'REF_PARTY_SET', true],
      ['contributor', 'RATECARD_PUBLISHED', false],
      ['contributor', 'INVOICE_APPROVED', false],
      ['admin', 'INVOICE_APPROVED', true],
    ];
    const wrong = cases.filter(([role, type, may]) => (refused(role as never, doc(type)) == null) !== may);
    return { status: wrong.length ? 'partly' : 'works', note: wrong.length ? `Unexpected: ${wrong.map(([r, t, m]) => `${r} ${m ? 'refused' : 'allowed'} ${t}`).join('; ')}` : `${cases.length} role checks as expected` };
  });

  // ---- maps and distances ----
  run('Sea distances for the new lanes', () => {
    const out: string[] = [];
    let ok = 0,
      n = 0;
    for (const [k, real] of Object.entries(SEA_KM_REAL)) {
      const [a, b] = k.split('>');
      const l = seaLeg(a, b);
      n++;
      const err = (l.km - real) / real;
      if (Math.abs(err) <= 0.15 && l.source !== 'straight') ok++;
      out.push(`${a}→${b} ${Math.round(l.km).toLocaleString('en-IN')} km (${l.source}, ${err >= 0 ? '+' : ''}${Math.round(err * 100)}%)`);
    }
    return { status: ok === n ? 'works' : ok >= n / 2 ? 'partly' : 'broken', note: `${ok} of ${n} within 15% of published distances by a real route: ${out.join('; ')}` };
  });

  run('Lanes map (sites and lanes drawn)', () => {
    const m = time(timings, 'netmap', () => networkMap(ships.values(), null));
    const siteIds = new Set(m.sites.map((x: { id: string }) => x.id));
    const needed = new Set(LANES.flatMap((l) => l.legs.flatMap((g) => [g.from, g.to])));
    const missing = [...needed].filter((id) => !siteIds.has(id));
    const badPath = m.lanes.filter((l: { path?: [number, number][] }) => !l.path || l.path.length < 2 || l.path.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))).length;
    return { status: !missing.length && !badPath ? 'works' : 'partly', note: `${m.lanes.length} lanes and ${m.sites.length} sites drawn; ${missing.length ? `missing sites ${missing.join(', ')}` : 'every lane end has a site'}; ${badPath} lanes with no usable path` };
  });

  // ---- learning: the learned arrival-time model on this history ----
  run('Learning: learned arrival times against the built-in prediction', () => {
    const delivered = [...ships.values()].filter((x) => x.actualDelivery);
    const items = time(timings, 'learneta.replay', () => replay(delivered, ships.values(), (evs, asOf) => [...project(evs, now, asOf).values()][0], 1500));
    const r = time(timings, 'learneta.check', () => runCheck(items, ships));
    if (!r.check) return { status: 'partly', note: `No check: ${r.why}` };
    const l72 = r.check.leads.find((x) => x.leadH === 72)!;
    const l24 = r.check.leads.find((x) => x.leadH === 24)!;
    const f = (c: { value: number | null }) => (c.value == null ? 'n/a' : `${c.value.toFixed(1)} h`);
    return { status: 'works', note: `3 days ahead: typical miss ${f(l72.builtin)} built-in, ${f(l72.learned)} learned (${l72.change.verdict}); 1 day ahead: ${f(l24.builtin)} vs ${f(l24.learned)} (${l24.change.verdict}); ${r.check.better ? 'may replace' : 'would not replace'} the built-in, trained on ${r.check.model.trainedN} replays`, detail: { l72: { b: l72.builtin.value, l: l72.learned.value, v: l72.change.verdict }, l24: { b: l24.builtin.value, l: l24.learned.value, v: l24.change.verdict }, better: r.check.better } };
  });

  // leave the reference lists as the OS ships them, for whatever runs next in this process
  applyReference({ clients: [], parties: [], locations: [], lanes: [] }, true);
  applyLanes([], true);
  void allLanes;
  void H;
  return { seed, counts: { shipments: ships.size, events: events.length, invoices: s.invoices.length, planted: s.truth.planted.length }, areas, byKind, timings };
}
