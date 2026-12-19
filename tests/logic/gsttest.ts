// GST on client invoices (#384): GSTIN check digit, place of supply, SAC codes, reverse charge, credit notes
// that follow their invoice, input tax on carrier invoices, and old invoices that read as before.
import { ok, done } from './_ok';
import { cleanGstSettings, creditSplit, gstPosition, collected, DEFAULT_GST, gstinCheckChar, gstinErrors, gstPartyErrors, gstSplit, inputTaxSplit, partyState, projectGst, splitLines, type GstSettings } from '../../src/kernel/gst';
import { draftInvoice, projectBilling, sacFor, type BillRow, type ClientInvoice } from '../../src/kernel/billing';
import { projectPay } from '../../src/kernel/payables';
import { manualLegs } from '../../src/kernel/work';
import { project } from '../../src/kernel/projector';
import { allows } from '../../src/kernel/roles';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { exportColumns, guessMapping, invoiceSheet } from '../../src/kernel/sheets';
import { readClients } from '../../src/kernel/refsheets';
import type { Client } from '../../src/kernel/ref';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
const mk = (first14: string) => first14 + gstinCheckChar(first14);

// 1. GSTIN: format and the check character, offline
ok('a published example GSTIN passes', gstinErrors('27AAPFU0939F1ZV').length === 0, gstinErrors('27AAPFU0939F1ZV').join(' '));
ok('lower case and spaces are forgiven', gstinErrors(' 27aapfu0939f1zv ').length === 0);
const bad = gstinErrors('27AAPFU0939F1ZW');
ok('a wrong check character is caught, in plain words', bad.length === 1 && /last character/.test(bad[0]), bad.join(' '));
ok('one changed digit in the PAN is caught', gstinErrors('27AAPFU0938F1ZV').length === 1);
ok('a short GSTIN says how long it is', /15 characters; this one has 14/.test(gstinErrors('27AAPFU0939F1Z')[0]));
ok('the wrong shape is caught', /shape/.test(gstinErrors('27AAPF10939F1ZV')[0]));
ok('an unknown state code is caught', /not a GST state code/.test(gstinErrors(mk('99AAPFU0939F1Z'))[0]));
const KA = mk('29AABCA5678P1Z'), MH = mk('27AABCK1234M1Z'), TEAM = '27AAPFU0939F1ZV', DL = mk('07AABCV4321Q1Z');
ok('fixtures made with the check character pass', [KA, MH, DL].every((g) => !gstinErrors(g).length));
ok('the state comes from the GSTIN', partyState({ gstin: KA, state: '27' }) === '29' && partyState({ state: '33' }) === '33' && partyState({}) === undefined);
ok('a GSTIN that disagrees with the chosen state is refused', /registered in Karnataka, not Maharashtra/.test(gstPartyErrors({ gstin: KA, state: '27' }).join(' ')));
ok('reverse charge needs a GSTIN', gstPartyErrors({ state: '27', reverseCharge: true }).length === 1 && gstPartyErrors({ gstin: KA, reverseCharge: true }).length === 0);

// 2. settings: admin-only, cleaned, defaults stated
const team: GstSettings = { ...DEFAULT_GST, gstin: TEAM };
ok('GST settings are an admin decision', allows('admin', 'GST_SETTINGS_SET') && !allows('contributor', 'GST_SETTINGS_SET'));
const cleaned = cleanGstSettings({ gstin: 'BAD', state: '29', sacRates: { '9965': 12, abc: 5, '9967': 99 } as Record<string, number>, rcmPct: -1 });
ok('settings drop a bad GSTIN, a bad SAC and an impossible rate', !cleaned.gstin && cleaned.state === '29' && cleaned.sacRates['9965'] === 12 && cleaned.sacRates['9967'] === 18 && !('abc' in cleaned.sacRates) && cleaned.rcmPct === 5);
const base = (id: string, t: number, actor = 'admin1') => ({ id, aggregateId: '_billing', shipmentId: '_billing', occurredAt: t, recordedAt: t, source: 'manual' as const, actor });
const setEv = { ...base('g1', now - 10 * D), type: 'GST_SETTINGS_SET', settings: { ...team, sacRates: { '9965': 12 } } } as KernelEvent;
const st = projectGst([setEv]);
ok('the projection keeps the latest settings and who set them', st.gstin === TEAM && st.state === '27' && st.sacRates['9965'] === 12 && st.sacRates['9967'] === 18 && st.setBy === 'admin1');
ok('with no settings the defaults hold', projectGst([]).sacRates['9965'] === DEFAULT_GST.sacRates['9965'] && projectGst([]).gstin === undefined);

// 3. shipments: SAC and road
const mkShip = (id: string, deliveredAt: number, road: boolean, amount: number): BillRow => {
  const legs = manualLegs(
    road
      ? [{ mode: 'road', partyId: 'DLV', from: 'INNSA', to: 'BHW', departAt: deliveredAt - 8 * H, arriveAt: deliveredAt }]
      : [
          { mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', departAt: deliveredAt - 25 * D, arriveAt: deliveredAt - 5 * D, customs: true },
          { mode: 'road', partyId: 'DLV', from: 'INNSA', to: 'BHW', departAt: deliveredAt - 8 * H, arriveAt: deliveredAt },
        ],
  );
  const plan = { ref: `REF-${id}`, clientId: 'ACME', origin: legs[0].from, destination: 'BHW', incoterm: 'DAP', refs: {}, legs, weightKg: 8000, pieces: 10 };
  const ev: KernelEvent[] = [{ id: `c${id}`, aggregateId: id, shipmentId: id, type: 'SHIPMENT_CREATED', plan, occurredAt: deliveredAt - 30 * D, recordedAt: deliveredAt - 30 * D, source: 'manual', actor: 'u1' } as KernelEvent];
  const s: ShipmentState = { ...project(ev, now).get(id)!, actualDelivery: deliveredAt };
  return { s, revenueInr: amount, costInr: null, marginInr: null, revenue: { inr: amount, lines: [{ legSeq: null, inr: amount, how: 'Fee per shipment' }], complete: true, missing: [] } };
};
const roadRow = mkShip('R1', now - 3 * D, true, 10000.37);
const oceanRow = mkShip('O1', now - 2 * D, false, 50000);
ok('a road-only shipment is goods transport and road freight', sacFor(roadRow.s).sac === '9965' && sacFor(roadRow.s).road);
ok('an ocean and road shipment is goods transport, not road-only', sacFor(oceanRow.s).sac === '9965' && !sacFor(oceanRow.s).road);
const ret = { shipmentId: 'RET1', ref: 'RET-1', deliveredAt: now - D, amountInr: 2000, how: 'Return handling' };

const rows = [roadRow, oceanRow];
const draft = (recipient: object, extra = [ret]) => draftInvoice(rows, 'ACME', 0, now, 18, 1, 'CI1', extra, { supplier: team, recipient, settings: team })!;

// 4. intra-state: CGST plus SGST
const intra = draft({ gstin: MH });
const si = gstSplit(intra);
ok('a client in the team\'s state gets CGST and SGST', si.kind === 'intra' && si.igstInr === 0 && si.cgstInr > 0 && si.cgstInr === si.sgstInr, `${si.cgstInr} + ${si.sgstInr}`);
ok('lines are grouped by SAC: return charges are supporting services', si.lines.map((l) => l.sac).join(',') === '9965,9967' && si.lines[1].taxableInr === 2000);
ok('each half is rounded on its own, so the heads add up exactly', si.lines.every((l) => l.cgstInr === l.sgstInr && Math.abs(l.cgstInr + l.sgstInr - l.taxInr) < 1e-9) && Math.abs(si.taxInr - intra.gstInr) < 1e-9);
ok('CGST is half the rate on 9965', si.lines[0].cgstInr === Math.round(60000.37 * 9) / 100, `${si.lines[0].cgstInr}`);
ok('the total is subtotal plus collected tax', Math.abs(intra.totalInr - (intra.subtotalInr + intra.gstInr)) < 0.001 && intra.gstPct === 18);
ok('place of supply is the client\'s state, named', si.placeOfSupply === '27' && /Maharashtra/.test(si.note));
ok('the split is frozen on the invoice', !!intra.gst && intra.gst.recipientGstin === MH && intra.gst.supplierGstin === TEAM);

// 5. inter-state: IGST
const inter = draft({ gstin: KA });
const sx = gstSplit(inter);
ok('a client in another state gets IGST only', sx.kind === 'inter' && sx.cgstInr === 0 && sx.sgstInr === 0 && sx.igstInr === Math.round(62000.37 * 18) / 100, `${sx.igstInr}`);
ok('an inter-state note names both states', /Karnataka/.test(sx.note) && /Maharashtra/.test(sx.note));
ok('a client with a state and no GSTIN is split by that state', gstSplit(draft({ state: '07' })).kind === 'inter');
const ut = draftInvoice(rows, 'ACME', 0, now, 18, 1, 'CI1', [], { supplier: { gstin: mk('04AAPFU0939F1Z') }, recipient: { state: '04' }, settings: team })!;
ok('in Chandigarh the state half is UTGST', gstSplit(ut).stateHead === 'UTGST' && gstSplit(ut).kind === 'intra');

// 6. reverse charge: road freight lines collect no tax
const rc = draft({ gstin: KA, reverseCharge: true });
const sr = gstSplit(rc);
const rcLine = sr.lines.find((l) => l.reverseCharge)!;
ok('the road-only line is under reverse charge and collects nothing', !!rcLine && rcLine.taxableInr === 10000.37 && rcLine.taxInr === 0 && rcLine.ratePct === 5 && rcLine.rcmInr === Math.round(10000.37 * 5) / 100);
ok('the ocean line and the return still carry IGST', sr.lines.filter((l) => !l.reverseCharge).every((l) => l.igstInr > 0) && sr.igstInr === Math.round(52000 * 18) / 100);
ok('the invoice says the recipient pays under reverse charge', sr.reverseCharge && /reverse charge/.test(sr.note));
ok('tax owed by the recipient is not in the total', Math.abs(rc.totalInr - (rc.subtotalInr + sr.taxInr)) < 0.001 && sr.rcmInr > 0);
const allRoad = draftInvoice([roadRow], 'ACME', 0, now, 18, 1, 'CI2', [], { supplier: team, recipient: { gstin: MH, reverseCharge: true }, settings: team })!;
ok('an all-road reverse-charge invoice collects no tax at all', allRoad.gstInr === 0 && allRoad.totalInr === allRoad.subtotalInr && gstSplit(allRoad).reverseCharge);
ok('reverse charge without a GSTIN does not apply', gstSplit(draft({ state: '29', reverseCharge: true })).rcmInr === 0);

// 7. not enough to split: the old flat rate
const flat = draftInvoice(rows, 'ACME', 0, now, 18, 1, 'CI3', [], { supplier: DEFAULT_GST, recipient: { gstin: KA }, settings: DEFAULT_GST })!;
ok('with no team state the invoice stays flat at the rate entered', !flat.gst && flat.gstInr === Math.round(60000.37 * 18) / 100 && gstSplit(flat).kind === 'flat');

// 8. old events read as before
const old: ClientInvoice = { id: 'i0', number: 'INV-X-2612-001', clientId: 'ACME', from: 0, to: 1, lines: [{ shipmentId: 's', ref: 'r', deliveredAt: 0, amountInr: 1000, how: '' }], subtotalInr: 1000, gstPct: 18, gstInr: 180, totalInr: 1180 };
const so = gstSplit(old);
ok('an invoice drafted before the split reads as one flat line', so.kind === 'flat' && so.taxInr === 180 && so.lines.length === 1 && so.lines[0].ratePct === 18 && so.cgstInr + so.sgstInr + so.igstInr === 0);
ok('a credit note on an old invoice has no split, so it stays flat', creditSplit(old, 100) === undefined && gstSplit({ amountInr: 100, gstInr: 18 }).lines[0].ratePct === 18);

// 9. a credit note follows its original
const cn = creditSplit(rc, 6200.04)!;
ok('a credit note copies the kind and states of its invoice', cn.kind === 'inter' && cn.placeOfSupply === '29' && cn.recipientGstin === KA);
ok('the credit is spread over the SAC lines by taxable value, to the paisa', Math.abs(cn.lines.reduce((a, l) => a + l.taxableInr, 0) - 6200.04) < 1e-9 && cn.lines.length === 3);
ok('reverse-charge lines stay reverse charge on the credit', cn.lines.some((l) => l.reverseCharge && l.taxInr === 0) && cn.lines.filter((l) => !l.reverseCharge).every((l) => l.ratePct === 18 && l.igstInr > 0));
const cnIntra = creditSplit(intra, 1000)!;
ok('a credit on an intra-state invoice is CGST and SGST', gstSplit({ gst: cnIntra, gstInr: collected(cnIntra), amountInr: 1000 }).kind === 'intra' && cnIntra.lines.every((l) => l.cgstInr === l.sgstInr && l.igstInr === 0));
// through the projection: drafted with the split, credited, approved, and the receivable takes the credit with its GST
const evs: KernelEvent[] = [
  { ...base('e1', now - 5 * D, 'u1'), type: 'CLIENT_INVOICE_DRAFTED', invoice: intra },
  { ...base('e2', now - 4 * D), type: 'CLIENT_INVOICE_DECIDED', invoiceId: 'CI1', decision: 'approved' },
  { ...base('e3', now - 3 * D, 'u1'), type: 'CLIENT_CREDIT_DRAFTED', note: { id: 'cn1', number: 'CN-1', invoiceId: 'CI1', clientId: 'ACME', amountInr: 1000, gstInr: collected(cnIntra), totalInr: 1000 + collected(cnIntra), reason: 'Late', gst: cnIntra } },
  { ...base('e4', now - 2 * D), type: 'CLIENT_CREDIT_DECIDED', creditId: 'cn1', decision: 'approved' },
] as KernelEvent[];
const pb = projectBilling(evs);
const pinv = pb.invoices[0];
ok('the stored split comes back from the projection', !!pinv.gst && gstSplit(pinv).cgstInr === si.cgstInr && !!pinv.credits[0].gst);
const pay = projectPay(evs, [], pb.invoices, now);
ok('the receivable is the total less the credit with its GST', Math.abs(pay.receivables[0].amountInr - (intra.totalInr - 1000 - collected(cnIntra))) < 0.01);

// 10. input tax on carrier invoices mirrors it
const inr = (v: number) => v;
const cinv = { ccy: 'INR' as const, lines: [{ code: 'BASE' as const, amount: 12000 }, { code: 'TAX' as const, amount: 2160.01 }] };
const inSame = inputTaxSplit(cinv, { gstin: mk('27AABCD1111E1Z') }, team, inr);
ok('a carrier in the team\'s state: input CGST and SGST from the billed tax', inSame.kind === 'intra' && inSame.cgstInr + inSame.sgstInr === 2160.01 && inSame.igstInr === 0 && inSame.taxableInr === 12000);
const inOther = inputTaxSplit(cinv, { state: '29' }, team, inr);
ok('a carrier in another state: input IGST', inOther.kind === 'inter' && inOther.igstInr === 2160.01 && inOther.cgstInr === 0);
const inRc = inputTaxSplit({ ccy: 'INR', lines: [{ code: 'BASE', amount: 12000 }] }, { gstin: mk('29AABCD1111E1Z'), reverseCharge: true }, team, inr);
ok('a carrier under reverse charge: the team owes tax at the reverse-charge rate', inRc.reverseCharge && inRc.billedTaxInr === 0 && inRc.rcmInr === 600);
ok('a carrier with no state: billed tax shown unsplit', inputTaxSplit(cinv, undefined, team, inr).kind === 'unknown' && inputTaxSplit(cinv, undefined, team, inr).billedTaxInr === 2160.01);

// 11. the Excel export shows the split and keeps how a charge was made up internal (rule 11)
const sheet = invoiceSheet({ ...rc, credits: pinv.credits }, true);
const cols = exportColumns(sheet).map((c) => c.key);
ok('the invoice workbook is for the client and drops how a charge was made up', sheet.audience === 'client' && !cols.includes('how') && ['sac', 'cgst', 'sgst', 'igst', 'gst', 'total'].every((c) => cols.includes(c)));
const gstRows = sheet.rows.filter((r) => r.row === 'GST');
ok('one GST row per SAC group, with the reverse-charge row saying who pays', gstRows.length === 3 && gstRows.some((r) => /Reverse charge: payable by the recipient/.test(String(r.description))));
const totalRow = sheet.rows.find((r) => r.row === 'Total')!;
ok('the total row carries the heads and the invoice total', totalRow.igst === gstSplit(rc).igstInr && totalRow.total === rc.totalInr && totalRow.gst === rc.gstInr);
ok('the note names the place of supply and the GSTINs', /Karnataka/.test(sheet.note!) && sheet.note!.includes(KA) && sheet.note!.includes(TEAM));
ok('approved credit notes follow, with their own split', sheet.rows.some((r) => String(r.row).startsWith('Credit note CN-1')));
const oldSheet = invoiceSheet(old, false);
ok('an old invoice exports as one flat GST line', oldSheet.rows.filter((r) => r.row === 'GST').length === 1 && oldSheet.rows.find((r) => r.row === 'GST')!.gst === 180);

// 12. the position both ways
const cinvApproved = { status: 'Approved', partyId: 'KA1', ...cinv };
const pos = gstPosition(
  [pinv, { ...rc, status: 'approved', credits: [] }, { ...inter, status: 'draft', credits: [] }, { ...old, status: 'approved', credits: [] }, { ...old, status: 'void', credits: [] }],
  [cinvApproved, { ...cinvApproved, status: 'Disputed' }, { status: 'Approved', partyId: 'NONE', ...cinv }],
  (id) => (id === 'KA1' ? { state: '29' } : undefined),
  team,
  inr,
);
ok('output counts approved invoices only', pos.output.n === 3);
ok('approved credit notes come off the heads', Math.abs(pos.output.cgstInr - (si.cgstInr - cnIntra.lines.reduce((a, l) => a + l.cgstInr, 0))) < 0.005 && pos.output.cgstInr === pos.output.sgstInr);
ok('IGST from the inter-state invoice, reverse charge apart', pos.output.igstInr === sr.igstInr && pos.output.rcmInr === sr.rcmInr);
ok('old invoices are unsplit, not guessed', pos.output.unsplitInr === 180);
ok('input: approved carrier invoices only, split by state or unsplit', pos.input.n === 2 && pos.input.igstInr === 2160.01 && pos.input.unsplitInr === 2160.01 && pos.input.cgstInr === 0);

// 13. a re-import from a spreadsheet keeps GST details the sheet does not carry
const acme: Client = { id: 'ACME-FOODS', name: 'Acme Foods Pvt Ltd', short: 'Acme', sla: 'standard', gstin: KA, reverseCharge: true };
const head = ['Client name', 'Short name', 'Service level'];
const re = readClients([head, ['Acme Foods Pvt Ltd', 'Acme', 'premium']], guessMapping(head, 'clients'), { list: [acme], builtin: () => false, taken: (id) => id === acme.id });
ok('a changed client keeps its GSTIN and reverse charge', re.write.length === 1 && re.write[0].rec.sla === 'premium' && re.write[0].rec.gstin === KA && re.write[0].rec.reverseCharge === true);

// 14. one definition each
ok('the split, input tax and the position are defined in the measures catalogue', !!OTHER_DEFINITIONS.gstSplit && !!OTHER_DEFINITIONS.inputTax && !!OTHER_DEFINITIONS.gstPosition && /reverse charge/.test(OTHER_DEFINITIONS.gstSplit.definition));

done();
