// EDI and file drops (server/edi, issue #105): IFTSTA and X12 214 status files become milestones only where they
// match the plan exactly, the rest goes to the intake queue; INVOIC, X12 210 and CSV invoices become
// INVOICE_RECEIVED; a bad file is rejected with a reason naming the segment. Fixture layout: the IFTSTA example in
// Hapag-Lloyd's "HL Standard IFTSTA D99B for Tracing" guide (1.0, 15 May 2026); X12 214/210 004010.
import { ok, done } from './_ok';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { LOC } from '../../src/kernel/ref';
import { sources } from '../../src/kernel/sources';
const edi = await sources.practiceEdi.load(); // on demand, so the first screen does not carry it (#2123)
import { inWorkspace } from '../../src/kernel/work';
import { readEdifact, readX12 } from '../../server/edi/envelope';
import { ingest } from '../../server/edi/ingest';
import { MAX_EDI_BYTES, processDrop, readers, type EdiLogRow } from '../../server/edi/drop';
import type { KernelEvent, ShipmentPlan, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 16, 6);
const D = 864e5;

// one shipment with an ocean leg run by Hapag-Lloyd (container HLXU1111111) and one with a road leg run by
// Liberty Drayage (SCAC LBD, carrier's reference LBD778899)
function find(mode: 'ocean' | 'road', party: string, details: Record<string, string>, refs: Record<string, string>): ShipmentState {
  for (let i = 0; i < 400; i++) {
    const p = makePlan(i, 77, now - 5 * D);
    const leg = p.plan.legs.find((l) => l.mode === mode);
    if (!leg) continue;
    if (mode === 'ocean' && !leg.milestones.some((m) => m.code === 'LOADED')) continue;
    const plan: ShipmentPlan = JSON.parse(JSON.stringify(p.plan));
    const l = plan.legs.find((x) => x.seq === leg.seq)!;
    l.partyId = party;
    l.details = { ...l.details, ...details };
    plan.refs = { ...refs };
    return project([{ ...creationEvent(p.id, plan, p.createdAt), ws: 'live' } as KernelEvent], now).get(p.id)!;
  }
  throw new Error('no fixture');
}
const ocean = find('ocean', 'HLCU', { container: 'HLXU1111111' }, { MBL: 'HLCUXXX111111111' });
const road = find('road', 'USR', { lr: 'LBD778899' }, {});
const ships = new Map([
  [ocean.id, ocean],
  [road.id, road],
]);
const oLeg = ocean.legs.find((l) => l.mode === 'ocean')!;
const rLeg = road.legs.find((l) => l.mode === 'road')!;
const loaded = oLeg.milestones.find((m) => m.code === 'LOADED')!;
const picked = rLeg.milestones.find((m) => m.code === 'PICKED_UP')!;
const local = (t: number, tz: string) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value]));
  return `${p.year}${p.month}${p.day}${p.hour}${p.minute}`;
};
const loadAt = Math.min(now - 3600_000, loaded.plannedAt + 2 * 3600_000);
const loadLocal = local(loadAt, LOC[loaded.locationId].tz);
// a port on no milestone of the ocean leg, standing in for an unplanned transshipment
const elsewhere = ['SGSIN', 'AEJEA', 'NLRTM', 'DEHAM', 'CNSHA', 'INMUN'].find((x) => !oLeg.milestones.some((m) => m.locationId === x))!;

// The browser-facing practice seam reuses the same parser, without writing or sending anything.
const sampleRoad = edi.practiceEdiSample('sandbox', 'x12-214');
const sampleOcean = edi.practiceEdiSample('sandbox', 'iftsta');
const practiceRoad = edi.readPracticeEdi('sandbox', sampleRoad.name, sampleRoad.text.replace('INNSA', picked.locationId), ships, now);
const practiceOcean = edi.readPracticeEdi('sandbox', sampleOcean.name, sampleOcean.text.replace('INNSA', loaded.locationId), ships, now);
ok('practice 214 becomes a simulated sandbox milestone on the matching road shipment', practiceRoad.status === 'ok' && practiceRoad.events.length === 1 && practiceRoad.events[0].shipmentId === road.id && practiceRoad.events[0].source === 'sim' && inWorkspace(practiceRoad.events[0], 'sandbox') && !inWorkspace(practiceRoad.events[0], 'live'));
ok('practice IFTSTA becomes a simulated sandbox milestone on the matching ocean shipment', practiceOcean.status === 'ok' && practiceOcean.events.length === 1 && practiceOcean.events[0].shipmentId === ocean.id && practiceOcean.events[0].source === 'sim' && inWorkspace(practiceOcean.events[0], 'sandbox') && !inWorkspace(practiceOcean.events[0], 'live'));
const roadProjection = project([...road.events.map(({ ws: _ws, ...e }) => e as KernelEvent), ...practiceRoad.events], now).get(road.id);
const oceanProjection = project([...ocean.events.map(({ ws: _ws, ...e }) => e as KernelEvent), ...practiceOcean.events], now).get(ocean.id);
ok('both practice events project onto their matching shipment milestones', !!roadProjection?.legs.find((l) => l.seq === rLeg.seq)?.milestones.some((m) => m.code === 'PICKED_UP' && m.act != null) && !!oceanProjection?.legs.find((l) => l.seq === oLeg.seq)?.milestones.some((m) => m.code === 'LOADED' && m.act != null));
ok('replayed practice status keeps its deterministic event id', edi.readPracticeEdi('sandbox', sampleRoad.name, sampleRoad.text.replace('INNSA', picked.locationId), ships, now).events[0]?.id === practiceRoad.events[0]?.id);
let rejectedLive = 0;
try { edi.practiceEdiSample('live', 'x12-214'); } catch { rejectedLive++; }
try { edi.readPracticeEdi('live', sampleRoad.name, sampleRoad.text, ships, now); } catch { rejectedLive++; }
ok('practice EDI samples and reader refuse the live workspace', rejectedLive === 2);
const truncatedPractice = edi.readPracticeEdi('sandbox', 'broken.edi', sampleRoad.text.slice(0, -12), ships, now);
ok('a rejected practice message has a reason and no events', truncatedPractice.status === 'rejected' && !!truncatedPractice.reason && truncatedPractice.events.length === 0);
const unmatchedPractice = edi.readPracticeEdi('sandbox', sampleRoad.name, sampleRoad.text.replace('LBD778899', 'UNKNOWN123'), ships, now);
ok('an unmatched practice status is simulated and left for review', unmatchedPractice.events.length === 0 && unmatchedPractice.staging?.source === 'sim' && unmatchedPractice.staging.candidates.length === 1 && !('ws' in unmatchedPractice.staging));

// ---------- EDIFACT ----------
function edifact(type: string, bodies: string[][], opts: { unzCount?: number; untDelta?: number; unzRef?: string } = {}) {
  const msgs = bodies.map((b, i) => {
    const ref = `${type.slice(0, 3)}${1000 + i}`;
    const segs = [`UNH+${ref}+${type}:D:99B:UN`, ...b];
    return [...segs, `UNT+${segs.length + 1 + (opts.untDelta ?? 0)}+${ref}`];
  });
  return ["UNA:+.? '", 'UNB+UNOA:1+HAPAG-LLOYD+XYZ-AG+261216:0600+15908', ...msgs.flat(), `UNZ+${opts.unzCount ?? bodies.length}+${opts.unzRef ?? '15908'}`].join("'\n") + "'";
}
const sts = (code: string, place: string, when: string, extra: string[] = []) => ['BGM+23+751615766000+9', 'DTM+137:202612160600:203', 'CNI+1', `STS+1+${code}`, 'RFF+BN:11111111', 'RFF+BM:HLCUXXX111111111', `DTM+334:${when}:203`, `LOC+175+${place}:::NAME`, 'TDT+20+66W37+1++HLCU:172:166+++9253739:146::HAMBURG EXPRESS', ...extra, 'EQD+CN+HLXU1111111+45G1:102:5+++5'];

const unaRelease = readEdifact("UNA:+.? 'UNB+UNOA:1+A+B+261216:0600+1'UNH+1+IFTSTA:D:99B:UN'FTX+AAA+++Who?'s there?+ok'UNT+3+1'UNZ+1+1'");
ok('UNA delimiters and the release character are honoured', unaRelease.messages[0].segs[1][4][0] === "Who's there+ok", JSON.stringify(unaRelease.messages[0].segs[1]));

const f1 = ingest('hl-1.edi', edifact('IFTSTA', [sts('48', loaded.locationId, loadLocal), sts('27', loaded.locationId, loadLocal), sts('48', elsewhere, loadLocal), sts('31', loaded.locationId, loadLocal)]), ships, now);
ok('an IFTSTA file is read', f1.format === 'IFTSTA' && f1.status === 'ok', f1.reason);
const ms = f1.events as Extract<KernelEvent, { type: 'MILESTONE' }>[];
ok('loaded on vessel (48) becomes LOADED on the ocean leg, at the right place and time', ms.length === 1 && ms[0].code === 'LOADED' && ms[0].legSeq === oLeg.seq && ms[0].locationId === loaded.locationId && ms[0].at === Math.floor(loadAt / 60000) * 60000, JSON.stringify(ms[0]));
ok('live, by EDI, from Hapag-Lloyd, with a note naming the file', ms[0].ws === 'live' && ms[0].source === 'edi' && ms[0].actor === 'edi:HLCU' && /Hapag-Lloyd EDI \(IFTSTA 48\), file hl-1\.edi/.test(ms[0].note ?? ''));
ok('an empty box move is ignored; a transshipment port and an unknown status go to the intake queue', f1.counts.ignored === 1 && f1.counts.staged === 2 && f1.staging?.candidates.length === 2 && f1.staging.ws === 'live' && f1.staging.status === 'pending', JSON.stringify(f1.counts));
ok('queued items say why', f1.staging!.candidates.every((c) => /Not recorded automatically/.test(c.warnings[0])) && f1.staging!.candidates.some((c) => /"31" is not in the IFTSTA map/.test(c.warnings[0])));

const again = ingest('hl-1-resent.edi', edifact('IFTSTA', [sts('48', loaded.locationId, loadLocal)]), ships, now + 60_000);
ok('the same status again writes the same event id', again.events[0]?.id === ms[0].id);
const after = new Map(ships);
after.set(ocean.id, project([...ocean.events, ms[0]], now).get(ocean.id)!);
const known = ingest('hl-2.edi', edifact('IFTSTA', [sts('48', loaded.locationId, local(loadAt + 3600_000, LOC[loaded.locationId].tz))]), after, now);
ok('an actual already recorded is never overwritten', known.events.length === 0 && known.counts.known === 1);

const unknownRef = ingest('hl-3.edi', edifact('IFTSTA', [sts('48', loaded.locationId, loadLocal).map((s) => s.replace('HLXU1111111', 'ABCU9999999').replace('HLCUXXX111111111', 'NOPE'))]), ships, now);
ok('an unknown reference is queued and writes nothing', unknownRef.events.length === 0 && unknownRef.counts.staged === 1 && /No shipment has these references/.test(unknownRef.staging!.candidates[0].warnings[0]));
const wrongCarrier = ingest('x.edi', edifact('IFTSTA', [sts('48', loaded.locationId, loadLocal).map((s) => s.replace('HLCU:172:166', 'MAEU:172:166'))]).replace('HAPAG-LLOYD', 'MAERSK'), ships, now);
ok('a status from a carrier that does not run the leg is queued', wrongCarrier.events.length === 0 && /does not run a ocean leg|does not run an ocean leg/.test(wrongCarrier.staging!.candidates[0].warnings[0]), wrongCarrier.staging?.candidates[0].warnings[0]);

// rejections, with the segment named
const badCount = ingest('bad1.edi', edifact('IFTSTA', [sts('48', loaded.locationId, loadLocal)], { untDelta: 2 }), ships, now);
ok('a wrong UNT segment count is rejected with a reason', badCount.status === 'rejected' && /UNT says message IFT1000 has \d+ segments; it has \d+/.test(badCount.reason ?? ''), badCount.reason);
const badRef = ingest('bad2.edi', edifact('IFTSTA', [sts('48', loaded.locationId, loadLocal)], { unzRef: '999' }), ships, now);
ok('a control reference that does not match is rejected', badRef.status === 'rejected' && /UNZ control reference 999 does not match UNB 15908/.test(badRef.reason ?? ''));
const full = edifact('IFTSTA', [sts('48', loaded.locationId, loadLocal)]);
const cut = ingest('bad3.edi', full.slice(0, Math.floor(full.length * 0.6)), ships, now);
ok('a truncated file is rejected', cut.status === 'rejected' && /cut off|no UNT|ends in the middle/i.test(cut.reason ?? ''), cut.reason);
ok('something that is not EDI is rejected', ingest('notes.txt', 'hello there', ships, now).status === 'rejected');

// ---------- X12 ----------
function x12(type: string, sets: string[][], opts: { seDelta?: number; geCount?: number } = {}) {
  const isa = `ISA*00*          *00*          *02*LBD            *ZZ*4PLOS          *261216*0600*U*00401*000000905*0*P*>`;
  const body = sets.flatMap((b, i) => {
    const ref = String(1001 + i);
    const segs = [`ST*${type}*${ref}`, ...b];
    return [...segs, `SE*${segs.length + 1 + (opts.seDelta ?? 0)}*${ref}`];
  });
  return [isa, `GS*${type === '214' ? 'QM' : 'IM'}*LBD*4PLOS*20261216*0600*905*X*004010`, ...body, `GE*${opts.geCount ?? sets.length}*905`, 'IEA*1*000000905'].join('~\n') + '~';
}
const pick = local(Math.min(now - 3600_000, picked.plannedAt + 1800_000), LOC[picked.locationId].tz);
const at7 = (code: string, place: string, date = pick) => [`AT7*${code}*NS***${date.slice(0, 8)}*${date.slice(8)}*LT`, `MS1*${place}**US`];
const f2 = ingest('lbd.214', x12('214', [['B10*LBD778899*SH1234*LBD', 'L11*PO98765*PO', 'LX*1', ...at7('X3', picked.locationId), ...at7('AF', picked.locationId), ...at7('AF', 'Gotham')]]), ships, now);
ok('a 214 is read; delimiters come from ISA', f2.format === 'X12 214' && f2.status === 'ok', f2.reason);
const r2 = f2.events as Extract<KernelEvent, { type: 'MILESTONE' }>[];
ok('departed pick-up (AF) becomes PICKED_UP on the road leg', r2.length === 1 && r2[0].code === 'PICKED_UP' && r2[0].legSeq === rLeg.seq && r2[0].actor === 'edi:USR', JSON.stringify(r2[0]));
ok('arrived at pick-up (X3) is a progress note; an unknown city is queued', f2.counts.ignored === 1 && f2.counts.staged === 1 && /Place "Gotham"/.test(f2.staging!.candidates[0].warnings[0]));
const oceanBy214 = ingest('lbd2.214', x12('214', [['B10*HLXU1111111*SH1*HLCU', 'LX*1', ...at7('AF', loaded.locationId)]]), ships, now);
ok('a 214 is matched to road legs only', oceanBy214.events.length === 0 && oceanBy214.counts.staged === 1);
const custom = x12('214', [['B10*LBD778899*SH1234*LBD', 'LX*1', ...at7('AF', picked.locationId)]]).replace(/\*/g, '|').replace(/~/g, '!').replace('ISA|', 'ISA|');
ok('other delimiters declared in ISA are read', readX12(custom).messages[0].segs[1][1][0] === 'LBD778899');
const badSe = ingest('bad.214', x12('214', [['B10*LBD778899*SH1234*LBD', 'LX*1', ...at7('AF', picked.locationId)]], { seDelta: -1 }), ships, now);
ok('a wrong SE segment count is rejected with a reason', badSe.status === 'rejected' && /SE says set 1001 has \d+ segments; it has \d+/.test(badSe.reason ?? ''), badSe.reason);
const badGe = ingest('bad2.214', x12('214', [['B10*LBD778899*SH1234*LBD']], { geCount: 3 }), ships, now);
ok('a wrong GE count is rejected', badGe.status === 'rejected' && /GE says 3 transaction sets; the group has 1/.test(badGe.reason ?? ''));

// ---------- invoices ----------
const inv = ingest(
  'hl-inv.edi',
  edifact('INVOIC', [['BGM+380+HLINV-001+9', 'DTM+137:20261215:102', 'CUX+2:USD:4', 'NAD+CA+HLCU::166', 'RFF+BM:HLCUXXX111111111', 'LIN+1++OF', 'IMD+F++:::Ocean freight', 'MOA+203:1450.00', 'LIN+2++BAF', 'IMD+F++:::Bunker adjustment', 'MOA+203:210.50', 'LIN+3++XYZ', 'IMD+F++:::Seal', 'MOA+203:12', 'RFF+CN:HLXU1111111', 'UNS+S', 'MOA+77:1672.50']]),
  ships,
  now,
);
const ie = inv.events[0] as Extract<KernelEvent, { type: 'INVOICE_RECEIVED' }> | undefined;
ok('an INVOIC becomes INVOICE_RECEIVED with its lines, never an approval', inv.status === 'ok' && inv.events.length === 1 && ie?.type === 'INVOICE_RECEIVED' && ie.invoice.partyId === 'HLCU' && ie.invoice.ccy === 'USD' && ie.invoice.total === 1672.5 && ie.ws === 'live', inv.reason);
ok('charges are coded; an unknown one keeps its code; line references are kept', ie!.invoice.lines.map((l) => l.code).join() === 'BASE,FUEL,OTHER' && /Seal \(code XYZ\)/.test(ie!.invoice.lines[2].description) && ie!.invoice.lines[0].ref === 'HLCUXXX111111111' && ie!.invoice.lines[2].ref === 'HLXU1111111');
const badTotal = ingest('hl-inv2.edi', edifact('INVOIC', [['BGM+380+HLINV-002+9', 'DTM+137:20261215:102', 'CUX+2:USD:4', 'NAD+CA+HLCU::166', 'LIN+1++OF', 'IMD+F++:::Ocean freight', 'MOA+203:100', 'UNS+S', 'MOA+77:120']]), ships, now);
ok('an invoice whose lines do not add up is rejected', badTotal.status === 'rejected' && /add up to 100\.00 but the total says 120/.test(badTotal.reason ?? ''));
const badCcy = ingest('hl-inv3.edi', edifact('INVOIC', [['BGM+380+HLINV-003+9', 'DTM+137:20261215:102', 'CUX+2:GBP:4', 'NAD+CA+HLCU::166', 'LIN+1++OF', 'MOA+203:100']]), ships, now);
ok('an unknown currency is rejected, never assumed', badCcy.status === 'rejected' && /currency "GBP"/.test(badCcy.reason ?? ''));

const f210 = ingest('lbd.210', x12('210', [['B3**LBD-INV-77*LBD778899*PP**20261214*45000**20261214*035*LBD', 'C3*USD', 'LX*1', 'L1*1*350*FR*35000****400****Linehaul', 'L1*2***10000****FUE****Fuel surcharge', 'L3*****45000']]), ships, now);
const e210 = f210.events[0] as Extract<KernelEvent, { type: 'INVOICE_RECEIVED' }> | undefined;
ok('a 210 becomes INVOICE_RECEIVED; amounts have two implied decimals', f210.status === 'ok' && e210?.invoice.partyId === 'USR' && e210.invoice.total === 450 && e210.invoice.lines.map((l) => `${l.code}:${l.amount}`).join() === 'BASE:350,FUEL:100' && e210.invoice.lines[0].ref === 'LBD778899', f210.reason ?? JSON.stringify(e210?.invoice));

const csv = ingest('dlv.csv', 'Carrier,Invoice,Date,Currency,Reference,Description,Amount\nDLV,D-1,2026-12-14,INR,LBD778899,Line haul,"12,000"\nDLV,D-1,2026-12-14,INR,LBD778899,GST,2160\n', ships, now);
ok('a CSV invoice is read', csv.status === 'ok' && csv.format === 'CSV invoice' && (csv.events[0] as Extract<KernelEvent, { type: 'INVOICE_RECEIVED' }>).invoice.total === 14160, csv.reason);
ok('an invoice id is the same when the file is sent again', ingest('dlv-again.csv', 'Carrier,Invoice,Date,Currency,Reference,Description,Amount\nDLV,D-1,2026-12-14,INR,LBD778899,Line haul,12000\nDLV,D-1,2026-12-14,INR,LBD778899,GST,2160\n', ships, now).events[0].id === csv.events[0].id);
ok('an invoice from an unknown carrier is rejected', ingest('x.csv', 'Carrier,Invoice,Date,Currency,Description,Amount\nZZZZ,1,2026-12-14,INR,Freight,10\n', ships, now).status === 'rejected');

const noC3 = ingest('lbd-noc3.210', x12('210', [['B3**LBD-INV-78*LBD778899*PP**20261214*35000**20261214*035*LBD', 'LX*1', 'L1*1*350*FR*35000****400****Linehaul', 'L3*****35000']]), ships, now);
ok('a 210 without a currency is rejected, never assumed to be dollars', noC3.status === 'rejected' && /currency "none"/.test(noC3.reason ?? ''), noC3.reason);
const taxed = ingest('hl-inv4.edi', edifact('INVOIC', [['BGM+380+HLINV-004+9', 'DTM+137:20261215:102', 'CUX+2:INR:4', 'NAD+CA+HLCU::166', 'LIN+1++OF', 'IMD+F++:::Ocean freight', 'MOA+203:1000', 'UNS+S', 'MOA+79:1000', 'MOA+124:180', 'MOA+77:1180']]), ships, now);
const te = taxed.events[0] as Extract<KernelEvent, { type: 'INVOICE_RECEIVED' }> | undefined;
ok('invoice-level tax becomes a tax line, and the totals add up', taxed.status === 'ok' && te?.invoice.total === 1180 && te.invoice.lines.at(-1)?.code === 'TAX', taxed.reason);

// the drop: a file the readers choke on is rejected and moved, not left in the inbox
const moved: string[] = [];
const logged: EdiLogRow[] = [];
const fake = {
  inbox: async () => ['t1/inbox/odd.edi'],
  read: async () => new TextEncoder().encode('UNB+x'),
  seen: async () => false,
  move: async (_from: string, to: string) => void moved.push(to),
  log: async (r: EdiLogRow) => void logged.push(r),
  insertEvents: async () => {},
  insertStaging: async () => {},
};
const real = readers.ingest;
readers.ingest = () => {
  throw new Error('boom');
};
const dropped = await processDrop(fake, 't1', [], now);
readers.ingest = real;
ok('a file that makes the reader fail is logged as rejected and moved out of the inbox', dropped.files === 1 && logged[0]?.status === 'rejected' && /Could not read the file: boom/.test(logged[0].reason ?? '') && /^t1\/rejected\//.test(moved[0] ?? ''), JSON.stringify({ logged, moved }));

// a file over the size limit is rejected unread, never handed to the readers
const big = { ...fake, read: async () => new Uint8Array(MAX_EDI_BYTES + 1) };
moved.length = 0;
logged.length = 0;
let readCalled = false;
readers.ingest = (...args) => ((readCalled = true), real(...args));
const tooBig = await processDrop(big, 't1', [], now);
readers.ingest = real;
ok('a file over 5 MB is logged as rejected and moved out of the inbox, unread', tooBig.files === 1 && !readCalled && logged[0]?.status === 'rejected' && /over 5 MB/.test(logged[0].reason ?? '') && /^t1\/rejected\//.test(moved[0] ?? ''), JSON.stringify({ logged, moved }));

done();
