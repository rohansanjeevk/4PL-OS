// Accounting export (#386): Tally vouchers, the journal CSV and the bank upload file against fixed examples,
// debits equal to credits in every voucher, TDS paid net, ledger names an admin sets, and simulated data marked.
import { ok, done } from './_ok';
import {
  BUILTIN_PRESETS,
  DEFAULT_ACCT,
  bankCsv,
  balanced,
  buildVouchers,
  cleanAcctSettings,
  creditVoucher,
  csvCell,
  exportRecord,
  exportTotals,
  fileName,
  journalCsv,
  payeeErrors,
  paymentVouchers,
  projectAcct,
  purchaseVoucher,
  salesVoucher,
  tallyXml,
  type AcctSettings,
  type RunForExport,
} from '../../src/kernel/acctexport';
import { creditSplit, DEFAULT_GST, type GstSettings, type InvoiceGst } from '../../src/kernel/gst';
import { allows } from '../../src/kernel/roles';
import { projectPay, runItems } from '../../src/kernel/payables';
import type { ClientInvoiceState, CreditNoteState } from '../../src/kernel/billing';
import type { InvoiceState } from '../../src/kernel/audit';
import type { KernelEvent } from '../../src/kernel/types';

const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 6); // 11:30 in India
const inr = (v: number) => v;
const S: AcctSettings = cleanAcctSettings(DEFAULT_ACCT);
const team: GstSettings = { ...DEFAULT_GST, state: '27', gstin: '27AAPFU0939F1ZV' };

// ---------- fixtures ----------
const intra: InvoiceGst = { kind: 'intra', supplierGstin: '27AAPFU0939F1ZV', supplierState: '27', recipientState: '27', placeOfSupply: '27', stateHead: 'SGST', lines: [{ sac: '9965', taxableInr: 10000, ratePct: 18, cgstInr: 900, sgstInr: 900, igstInr: 0, taxInr: 1800, reverseCharge: false, rcmInr: 0 }] };
const base = { status: 'approved' as const, draftedBy: 'u1', draftedAt: at(2026, 12, 9), decidedBy: 'admin', credits: [] as CreditNoteState[], creditedInr: 0, from: Date.UTC(2026, 10, 30, 18, 30), to: Date.UTC(2026, 11, 31, 18, 30) };
const inv1: ClientInvoiceState = { ...base, id: 'ci1', number: 'INV-2612-001', clientId: 'C1', decidedAt: at(2026, 12, 10), lines: [{ shipmentId: 's1', ref: 'S1', deliveredAt: at(2026, 12, 5), amountInr: 10000, how: 'rate', sac: '9965' }], subtotalInr: 10000, gstPct: 18, gstInr: 1800, totalInr: 11800, gst: intra };
const note: CreditNoteState = { id: 'cn1', number: 'CN-2612-001', invoiceId: 'ci1', clientId: 'C1', amountInr: 1000, gstInr: 180, totalInr: 1180, reason: 'Late delivery', gst: creditSplit(inv1, 1000), status: 'approved', draftedBy: 'u1', draftedAt: at(2026, 12, 12), decidedAt: at(2026, 12, 12) };
inv1.credits = [note];
const flat: ClientInvoiceState = { ...base, id: 'ci2', number: 'INV-2612-002', clientId: 'C2', decidedAt: at(2026, 12, 11), lines: [{ shipmentId: 's2', ref: 'S2', deliveredAt: at(2026, 12, 5), amountInr: 5000, how: 'rate' }], subtotalInr: 5000, gstPct: 18, gstInr: 900, totalInr: 5900 };
const mixed: ClientInvoiceState = {
  ...base,
  id: 'ci3',
  number: 'INV-2612-003',
  clientId: 'C3',
  decidedAt: at(2026, 12, 14),
  lines: [],
  subtotalInr: 23000,
  gstPct: 18,
  gstInr: 540,
  totalInr: 23540,
  gst: {
    kind: 'inter',
    supplierState: '27',
    recipientState: '29',
    placeOfSupply: '29',
    stateHead: 'SGST',
    lines: [
      { sac: '9965', taxableInr: 20000, ratePct: 5, cgstInr: 0, sgstInr: 0, igstInr: 0, taxInr: 0, reverseCharge: true, rcmInr: 1000 },
      { sac: '9967', taxableInr: 3000, ratePct: 18, cgstInr: 0, sgstInr: 0, igstInr: 540, taxInr: 540, reverseCharge: false, rcmInr: 0 },
    ],
  },
};
const off: ClientInvoiceState = { ...inv1, id: 'ci4', number: 'INV-2612-004', totalInr: 11800.01, credits: [] };
const draft: ClientInvoiceState = { ...inv1, id: 'ci5', number: 'INV-2612-005', status: 'draft', credits: [] };
const carrierInv = (id: string, partyId: string, lines: [string, number][], approvedAmount?: number): InvoiceState =>
  ({ id, partyId, number: id.toUpperCase(), date: at(2026, 12, 8), ccy: 'INR', lines: lines.map(([code, amount], n) => ({ n: n + 1, code, description: code, ref: 'S1', amount })), total: lines.reduce((a, [, v]) => a + v, 0), status: 'Approved', approvedAmount: approvedAmount ?? lines.reduce((a, [, v]) => a + v, 0) }) as unknown as InvoiceState;
const p1 = carrierInv('ti-1', 'ROAD1', [['BASE', 5000], ['FUEL', 500], ['TAX', 990]]);
const p2 = carrierInv('ti-2', 'ROAD2', [['BASE', 10000]]);
const p3 = carrierInv('ti-3', 'ROAD1', [['BASE', 9000], ['TAX', 1620]], 5310); // approved at half after a credit
const carriers: Record<string, { name: string; state?: string; reverseCharge?: boolean; kind?: string }> = { ROAD1: { name: 'Road One Logistics', state: '27', kind: 'road' }, ROAD2: { name: 'Road Two', state: '24', reverseCharge: true, kind: 'road' } };
const run: RunForExport = { id: 'pr1', number: 'PAY-2612-001', payOn: at(2026, 12, 16), status: 'approved', items: [{ invoiceId: 'ti-1', amountInr: 6490, tdsInr: 110 }, { invoiceId: 'ti-3', amountInr: 5310, tdsInr: 90 }, { invoiceId: 'ti-2', amountInr: 10000 }] };
const invoiceOf = (id: string) => [p1, p2, p3].find((i) => i.id === id);
const nameOf = (id: string) => carriers[id]?.name;

// ---------- 1. sales voucher, fixed example ----------
const sv = salesVoucher(inv1, S, 'Client One Pvt Ltd');
ok('sales: client debited the total, income and CGST and SGST credited', JSON.stringify(sv.lines.map((l) => [l.ledger, l.debit, l.credit, l.head ?? ''])) === JSON.stringify([['Client One Pvt Ltd', 11800, 0, ''], ['Freight and Logistics Income', 0, 10000, ''], ['Output CGST', 0, 900, 'CGST'], ['Output SGST', 0, 900, 'SGST']]), JSON.stringify(sv.lines));
ok('sales: dated when approved, numbered as the invoice', sv.date === inv1.decidedAt && sv.number === 'INV-2612-001' && sv.kind === 'sales');
ok('sales: balanced', balanced(sv));
const xml1 = tallyXml([sv], S, { from: Date.UTC(2026, 10, 30, 18, 30), to: Date.UTC(2026, 11, 31, 18, 30), simulated: false, generatedAt: Date.UTC(2026, 11, 19) });
const expected = [
  '    <TALLYMESSAGE xmlns:UDF="TallyUDF">',
  '     <VOUCHER VCHTYPE="Sales" ACTION="Create" OBJVIEW="Accounting Voucher View">',
  '      <DATE>20261210</DATE>',
  '      <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>',
  '      <VOUCHERNUMBER>INV-2612-001</VOUCHERNUMBER>',
  '      <REFERENCE>INV-2612-001</REFERENCE>',
  '      <PARTYLEDGERNAME>Client One Pvt Ltd</PARTYLEDGERNAME>',
  '      <PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>',
  '      <NARRATION>Client invoice for 01/12/2026 to 31/12/2026, 1 line. Within Maharashtra: CGST and SGST.</NARRATION>',
  '      <ALLLEDGERENTRIES.LIST>',
  '       <LEDGERNAME>Client One Pvt Ltd</LEDGERNAME>',
  '       <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>',
  '       <ISPARTYLEDGER>Yes</ISPARTYLEDGER>',
  '       <AMOUNT>-11800.00</AMOUNT>',
  '      </ALLLEDGERENTRIES.LIST>',
  '      <ALLLEDGERENTRIES.LIST>',
  '       <LEDGERNAME>Freight and Logistics Income</LEDGERNAME>',
  '       <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>',
  '       <ISPARTYLEDGER>No</ISPARTYLEDGER>',
  '       <AMOUNT>10000.00</AMOUNT>',
  '      </ALLLEDGERENTRIES.LIST>',
].join('\n');
ok('Tally XML: the sales voucher matches the fixed example', xml1.includes(expected), xml1.slice(0, 1600));
ok('Tally XML: an import-data envelope of vouchers', xml1.includes('<TALLYREQUEST>Import Data</TALLYREQUEST>') && xml1.includes('<REPORTNAME>Vouchers</REPORTNAME>') && xml1.trim().endsWith('</ENVELOPE>'));
ok('Tally XML: no company named when none is set, so Tally uses the open one', !xml1.includes('SVCURRENTCOMPANY'));
ok('Tally XML: a live file says live and nothing simulated', xml1.includes('Data: live workspace') && !xml1.includes('SIMULATED'));
const amounts = [...xml1.matchAll(/<AMOUNT>(-?[\d.]+)<\/AMOUNT>/g)].reduce((a, m) => a + Number(m[1]), 0);
ok('Tally XML: the amounts of a voucher add up to zero (debits negative)', Math.abs(amounts) < 0.005, String(amounts));
const named = tallyXml([sv], { ...S, company: 'Acme & Sons <India>' }, { simulated: false, generatedAt: 0 });
ok('Tally XML: the company is named and escaped', named.includes('<SVCURRENTCOMPANY>Acme &amp; Sons &lt;India&gt;</SVCURRENTCOMPANY>'));

// ---------- 2. credit note, flat and mixed invoices, round off ----------
const cv = creditVoucher(note, inv1.number, S, 'Client One Pvt Ltd');
ok('credit note: income and tax debited, client credited, against its invoice', JSON.stringify(cv.lines.map((l) => [l.ledger, l.debit, l.credit])) === JSON.stringify([['Freight and Logistics Income', 1000, 0], ['Output CGST', 90, 0], ['Output SGST', 90, 0], ['Client One Pvt Ltd', 0, 1180]]) && cv.reference === 'INV-2612-001' && balanced(cv), JSON.stringify(cv.lines));
const fv = salesVoucher(flat, S);
ok('older invoice: one unsplit output GST line, nothing guessed', fv.lines.some((l) => l.ledger === 'Output GST' && l.credit === 900 && l.head === 'GST') && !fv.lines.some((l) => l.head === 'CGST' || l.head === 'IGST') && balanced(fv));
ok('a client with no ledger name set is booked under its id', fv.party === 'C2');
const mv = salesVoucher(mixed, { ...S, sacSales: { '9967': 'Warehousing Income' } }, 'Client Three');
ok('mixed: IGST on the warehousing line, nothing collected on reverse-charge road freight', JSON.stringify(mv.lines.map((l) => [l.ledger, l.debit, l.credit])) === JSON.stringify([['Client Three', 23540, 0], ['Freight and Logistics Income', 0, 20000], ['Warehousing Income', 0, 3000], ['Output IGST', 0, 540]]) && balanced(mv), JSON.stringify(mv.lines));
ok('mixed: the narration states the reverse charge the client pays', /Reverse charge: the client pays ₹1000\.00/.test(mv.narration));
const rv = salesVoucher(off, S);
ok('a paisa of rounding goes to round off and the voucher balances', rv.lines.some((l) => l.ledger === 'Round Off' && l.credit === 0.01) && balanced(rv), JSON.stringify(rv.lines));

// ---------- 3. purchase vouchers ----------
const pv1 = purchaseVoucher(p1, carriers.ROAD1, team, S, inr, 'Road One Logistics');
ok('purchase: freight and input CGST and SGST debited, carrier credited', JSON.stringify(pv1.lines.map((l) => [l.ledger, l.debit, l.credit])) === JSON.stringify([['Freight Charges Paid', 5500, 0], ['Input CGST', 495, 0], ['Input SGST', 495, 0], ['Road One Logistics', 0, 6490]]) && balanced(pv1), JSON.stringify(pv1.lines));
const pv2 = purchaseVoucher(p2, carriers.ROAD2, team, S, inr, 'Road Two');
ok('purchase: reverse charge books input tax against the liability, both sides', pv2.lines.some((l) => l.ledger === 'Input GST under Reverse Charge' && l.debit === 500) && pv2.lines.some((l) => l.ledger === 'GST Payable under Reverse Charge' && l.credit === 500) && pv2.lines.some((l) => l.ledger === 'Road Two' && l.credit === 10000) && balanced(pv2), JSON.stringify(pv2.lines));
const pv3 = purchaseVoucher(p3, carriers.ROAD1, team, S, inr, 'Road One Logistics');
ok('purchase: an invoice approved after a credit carries its tax scaled to the approved amount', pv3.lines.find((l) => l.ledger === 'Road One Logistics')?.credit === 5310 && pv3.lines.find((l) => l.ledger === 'Input CGST')?.debit === 405 && balanced(pv3), JSON.stringify(pv3.lines));
const pv4 = purchaseVoucher(p1, { state: undefined }, team, S, inr);
ok('purchase: a carrier with no state gets one unsplit input GST line', pv4.lines.some((l) => l.ledger === 'Input GST' && l.debit === 990) && /not split/.test(pv4.narration) && balanced(pv4));

// ---------- 4. payment vouchers with TDS ----------
const pays = paymentVouchers(run, invoiceOf, S, nameOf);
ok('payment: one voucher per carrier in the run', pays.length === 2 && pays[0].number === 'PAY-2612-001/1');
const one = pays.find((v) => v.party === 'Road One Logistics')!;
ok('payment with TDS: carrier debited the gross, bank the net, TDS the deduction', JSON.stringify(one.lines.map((l) => [l.ledger, l.debit, l.credit])) === JSON.stringify([['Road One Logistics', 11800, 0], ['Bank', 0, 11600], ['TDS Payable 194C', 0, 200]]) && balanced(one), JSON.stringify(one.lines));
const two = pays.find((v) => v.party === 'Road Two')!;
ok('payment without TDS: paid gross, no TDS line', two.lines.length === 2 && two.lines[1].credit === 10000 && balanced(two));
ok('a draft run gives no payment voucher', paymentVouchers({ ...run, status: 'draft' }, invoiceOf, S, nameOf).length === 0);
const mainRun = { id: 'pr0', number: 'PAY-0', payOn: run.payOn, status: 'approved' as const, items: [{ invoiceId: 'ti-1', amountInr: 6490 }] };
ok('a run from before TDS (no tdsInr on its items) is paid gross', paymentVouchers(mainRun, invoiceOf, S, nameOf)[0].lines.every((l) => l.head !== 'TDS'));

// ---------- 5. the period, totals and every voucher balanced ----------
const all = buildVouchers({ from: Date.UTC(2026, 10, 30, 18, 30), to: Date.UTC(2026, 11, 31, 18, 30), clientInvoices: [inv1, flat, mixed, off, draft], carrierInvoices: [p1, p2, p3], runs: [run], settings: S, team, carrierOf: (id) => carriers[id], clientName: (id) => ({ C1: 'Client One Pvt Ltd' })[id], toInr: inr });
const t = exportTotals(all);
ok('the period holds approved documents only: 4 sales, 1 credit note, 3 purchases, 2 payments', t.byKind.sales === 4 && t.byKind.credit === 1 && t.byKind.purchase === 3 && t.byKind.payment === 2, JSON.stringify(t.byKind));
ok('debits equal credits in every voucher', t.unbalanced.length === 0 && all.every(balanced), t.unbalanced.join(' '));
ok('and in total', t.debitInr === t.creditInr && t.debitInr > 0, `${t.debitInr} ${t.creditInr}`);
ok('oldest first', all.every((v, i) => !i || all[i - 1].date <= v.date));
const before = buildVouchers({ from: at(2026, 11, 1), to: at(2026, 12, 1), clientInvoices: [inv1], carrierInvoices: [p1], runs: [run], settings: S, team, carrierOf: (id) => carriers[id], clientName: () => undefined, toInr: inr });
ok('nothing dated outside the period', before.length === 0);

// ---------- 6. journal CSV, fixed example ----------
const csv = journalCsv([sv], { from: Date.UTC(2026, 10, 30, 18, 30), to: Date.UTC(2026, 11, 31, 18, 30), simulated: false, generatedAt: Date.UTC(2026, 11, 19) });
const lines = csv.trim().split('\n');
ok('journal: the first line says the period and that the data is live', lines[0] === '# 4PL OS journal, 01/12/2026 to 31/12/2026. Data: live workspace. Amounts in INR. Generated 2026-12-19T00:00:00.000Z.', lines[0]);
ok('journal: the header', lines[1] === 'Date,Voucher type,Voucher,Ledger,Debit,Credit,GST head,GST rate %,SAC,Reference,Narration,Data');
ok('journal: the client row', lines[2] === '10/12/2026,Sales,INV-2612-001,Client One Pvt Ltd,11800.00,,,,,INV-2612-001,"Client invoice for 01/12/2026 to 31/12/2026, 1 line. Within Maharashtra: CGST and SGST.",Live', lines[2]);
ok('journal: the CGST row carries head, rate and SAC', lines[4] === '10/12/2026,Sales,INV-2612-001,Output CGST,,900.00,CGST,9,9965,INV-2612-001,"Client invoice for 01/12/2026 to 31/12/2026, 1 line. Within Maharashtra: CGST and SGST.",Live', lines[4]);
ok('journal: one row per ledger line', lines.length === 2 + sv.lines.length);
const fullCsv = journalCsv(all, { simulated: true, generatedAt: 0 });
const rows = fullCsv.trim().split('\n').slice(2);
const sumCol = (i: number) => Math.round(rows.reduce((a, r) => a + (Number(r.split(',')[i]) || 0), 0) * 100) / 100;
ok('journal: the debit and credit columns add up the same', sumCol(4) === sumCol(5) && sumCol(4) === t.debitInr, `${sumCol(4)} ${sumCol(5)}`);
ok('journal: a sandbox file says simulated on the first line and on every row', fullCsv.startsWith('# 4PL OS journal. Data: SIMULATED') && rows.every((r) => r.endsWith(',Simulated')));
ok('csv cells: commas quoted, formulas defused', csvCell('a,b') === '"a,b"' && csvCell('=1+1') === "'=1+1" && csvCell('say "hi"') === '"say ""hi"""' && csvCell('x\ny') === '"x\ny"');

// ---------- 7. simulated Tally file ----------
const simXml = tallyXml(all, S, { from: Date.UTC(2026, 10, 30, 18, 30), to: Date.UTC(2026, 11, 31, 18, 30), simulated: true, generatedAt: 0 });
ok('a sandbox Tally file is marked simulated at the top and in every narration', /<!-- [^>]*Data: SIMULATED/.test(simXml) && [...simXml.matchAll(/<NARRATION>([^<]*)<\/NARRATION>/g)].every((m) => m[1].startsWith('SIMULATED. ')) && (simXml.match(/<VOUCHER /g) ?? []).length === all.length);
ok('file names say simulated', fileName('tally', { from: at(2026, 12, 1), to: at(2026, 12, 31), simulated: true }) === 'tally-vouchers-20261201-20261231-SIMULATED.xml' && fileName('journal', { from: at(2026, 12, 1), to: at(2026, 12, 31), simulated: false }) === 'journal-20261201-20261231.csv' && fileName('bank', { run: 'PAY-2612-001', simulated: true }) === 'bank-upload-PAY-2612-001-SIMULATED.csv');

// ---------- 8. bank file ----------
const withPayee = cleanAcctSettings({ ...S, bankAccount: '50100012345678', payees: { ROAD1: { account: '1234 5678 9012', ifsc: 'hdfc0001234', email: 'ap@roadone.example' } } });
ok('payee details are cleaned: spaces out, IFSC upper case', withPayee.payees.ROAD1?.account === '123456789012' && withPayee.payees.ROAD1?.ifsc === 'HDFC0001234');
const bf = bankCsv(run, invoiceOf, BUILTIN_PRESETS[0], withPayee, nameOf, false);
const bl = bf.csv.trim().split('\n');
ok('bank file: header from the layout', bl[0] === 'Payment Type,Beneficiary Name,Beneficiary Account No,IFSC,Amount,Debit Account No,Value Date,Customer Reference,Remarks,Beneficiary Email', bl[0]);
ok('bank file: the carrier is paid the net of TDS', bl[1] === 'NEFT,Road One Logistics,123456789012,HDFC0001234,11600.00,50100012345678,16/12/2026,PAY-2612-001 ROAD1,Invoices TI-1 TI-3,ap@roadone.example', bl[1]);
ok('bank file: no bank details are made up; the carrier is listed as missing', bl[2] === 'NEFT,Road Two,,,10000.00,50100012345678,16/12/2026,PAY-2612-001 ROAD2,Invoices TI-2,' && bf.missing.join() === 'ROAD2', bl[2]);
ok('bank file: rows and total', bf.rows === 2 && bf.totalInr === 21600);
const big = bankCsv({ ...run, items: [{ invoiceId: 'ti-2', amountInr: 250000 }] }, invoiceOf, BUILTIN_PRESETS[0], withPayee, nameOf, false);
ok('bank file: RTGS from ₹2,00,000', big.csv.split('\n')[1].startsWith('RTGS,'));
const custom = bankCsv(run, invoiceOf, { id: 'mine', name: 'Mine', columns: [{ header: 'Amt', field: 'amount' }, { header: 'Code', field: 'fixed', value: 'VEND' }, { header: 'Acc', field: 'account' }] }, withPayee, nameOf, false);
ok('bank file: an edited layout, with a fixed column', custom.csv.split('\n')[1] === '11600.00,VEND,123456789012', custom.csv);
const simBank = bankCsv(run, invoiceOf, BUILTIN_PRESETS[1], withPayee, nameOf, true);
ok('bank file: a simulated run says so on its first line', simBank.csv.startsWith('# SIMULATED payment run PAY-2612-001'));
ok('bank file: a draft run is refused', bankCsv({ ...run, status: 'draft' }, invoiceOf, BUILTIN_PRESETS[0], withPayee, nameOf, false).errors.length === 1);
ok('payee checks: account digits and IFSC shape', payeeErrors({ account: '12ab', ifsc: 'HDFC1234567' }).length === 2 && payeeErrors({ account: '123456789', ifsc: 'SBIN0000001' }).length === 0);

// ---------- 9. settings and the export log ----------
ok('ledger settings are admin only', !allows('contributor', 'ACCT_SETTINGS_SET') && allows('admin', 'ACCT_SETTINGS_SET'));
ok('an export is logged by anyone who can write', allows('contributor', 'ACCT_EXPORTED') && !allows('viewer', 'ACCT_EXPORTED'));
const ev = (type: string, body: Record<string, unknown>, n: number) => ({ id: `e${n}`, aggregateId: '_acct', shipmentId: '_acct', occurredAt: n, recordedAt: n, source: 'manual', actor: 'admin', type, ...body }) as unknown as KernelEvent;
const rec = exportRecord('journal', fullCsv, { from: 1, to: 2, vouchers: all.length, debitInr: t.debitInr, creditInr: t.creditInr, simulated: true, file: 'j.csv' });
const st = projectAcct([
  ev('ACCT_SETTINGS_SET', { settings: { ledgers: { sales: 'Freight Income', tds: '  ' }, parties: { 'client:C1': 'Client One A/c' }, payees: { BAD: { account: '1', ifsc: 'x' } }, presets: [{ id: 'generic', name: 'clash', columns: [{ header: 'A', field: 'amount' }] }, { id: 'p2', name: 'Bank B', columns: [{ header: 'A', field: 'amount' }, { header: 'B', field: 'nope' }] }] } }, 1),
  ev('ACCT_EXPORTED', { file: rec }, 2),
]);
ok('settings: a ledger name replaces the default; a blank one keeps it', st.settings.ledgers.sales === 'Freight Income' && st.settings.ledgers.tds === 'TDS Payable 194C' && st.setBy === 'admin');
ok('settings: bank details that fail the checks are not stored', !st.settings.payees.BAD);
ok('settings: a layout may not replace a built-in one, and unknown fields are dropped', st.settings.presets.length === 1 && st.settings.presets[0].columns.length === 1);
ok('settings: a client ledger name is used in its vouchers', salesVoucher(inv1, st.settings).party === 'Client One A/c');
ok('the export log keeps what was downloaded, simulated or not', st.exports.length === 1 && st.exports[0].simulated && st.exports[0].vouchers === all.length && st.exports[0].by === 'admin' && rec.id === `ax_journal_${rec.digest}`);
ok('the same file gives the same record id', exportRecord('journal', fullCsv, { vouchers: 0, debitInr: 0, creditInr: 0, simulated: true, file: 'x' }).id === rec.id);
// ---------- 10. with TDS from #385: a run drafted by payables.ts pays the carrier net ----------
const evAt = (type: string, body: Record<string, unknown>, n: number) => ({ id: `t${n}`, aggregateId: '_pay', shipmentId: '_pay', occurredAt: run.payOn - 10 + n, recordedAt: run.payOn - 10 + n, source: 'manual', actor: 'admin', type, ...body }) as unknown as KernelEvent;
const taxEv = evAt('CARRIER_TAX_SET', { partyId: 'ROAD1', entity: 'other', panHeld: true }, 0);
const st0 = projectPay([taxEv], [p1], [], run.payOn);
const items = runItems(st0, st0.payables, run.payOn);
const st1 = projectPay([taxEv, evAt('PAYRUN_DRAFTED', { run: { id: 'prt', number: 'PAY-T', payOn: run.payOn, items } }, 1), evAt('PAYRUN_DECIDED', { runId: 'prt', decision: 'approved' }, 2)], [p1], [], run.payOn);
const tv = paymentVouchers(st1.runs[0], invoiceOf, S, nameOf)[0];
ok('a run drafted with TDS (#385) exports gross to the carrier, net to the bank and 2% to TDS', !!tv && tv.lines.find((l) => l.head === 'TDS')?.credit === 110 && tv.lines.find((l) => l.ledger === 'Bank')?.credit === 6380 && balanced(tv), JSON.stringify(tv?.lines));
ok('and its bank file pays the net', bankCsv(st1.runs[0], invoiceOf, BUILTIN_PRESETS[1], withPayee, nameOf, false).csv.split('\n')[1].includes(',6380.00,'));
done();
