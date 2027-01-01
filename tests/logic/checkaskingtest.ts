// The public invoice check asks and does not claim (#1621): the page, its Excel file and the held result, in the same words.
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ok, done } from './_ok';
import { askHeadline, asking, askKinds, askLines, askSheets, askTitle, nothingFound, withoutRates } from '../../src/ui/asking';
import { plainly } from '../../src/ui/freightwords';
import { chooseColumn } from '../../src/ui/columnchoice';
import { Held, ListsAllQuestion, oneAmount, ReadAsLine, sentTwice, withoutRefusal } from '../../src/ui/checkreads';
import { auditProspect, guessProspect, type ProspectReport } from '../../src/kernel/prospect';
import { invoicesRead } from '../../src/check/understood';
import { sampleProspect } from '../../src/kernel/prospectsample';

(globalThis as { React?: unknown }).React = React;
const h = React.createElement;
const plain = (e: React.ReactElement) => renderToStaticMarkup(e).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const now = Date.UTC(2026, 11, 28);
const p = sampleProspect(now);
const r = auditProspect(guessProspect(p, true), now);
const alone = auditProspect({ ...guessProspect(p, true), rates: [], legs: [] }, now);

const guessed = guessProspect(p, true);
ok('step one counts the invoices as the report does', invoicesRead({ items: guessed.lines, errors: [], rows: 0 }).startsWith(`${r.counts.invoices} invoices from ${r.counts.carriers} carriers`), invoicesRead({ items: guessed.lines, errors: [], rows: 0 }));
const CLAIMS = /recoverabl|recovery|the contract|contract basis|contract rate|claimed/i;
const cells = askSheets(r, 'Sample', undefined, ['Whether loading was given.']).flatMap((s) => [s.title, s.note ?? '', ...s.columns.map((c) => c.label), ...s.rows.flatMap((x) => s.columns.map((c) => x[c.key])).filter((v): v is string => typeof v === 'string')]);
ok('no cell of the Excel file speaks of recovering money or of a contract', !cells.some((c) => CLAIMS.test(c)), cells.filter((c) => CLAIMS.test(c)).slice(0, 3).join(' | '));
ok('its amounts are the audit’s own', askSheets(r, 'S')[1].rows.length === r.findings.length && askSheets(r, 'S')[1].rows.every((x, i) => x.recoverable === r.findings[i].recoverable));
ok('what it does not look at goes with the file', cells.includes('Not looked at: Whether loading was given.'));
const said = [...r.findings.map((f) => f.evidence), ...r.queries.map((q) => q.why), ...alone.uncheckedByReason.map((u) => u.reason), ...r.coverage, ...r.assumptions, ...alone.coverage, ...alone.assumptions].map(asking);
ok('nor does anything the page shows from the audit', !said.some((c) => CLAIMS.test(c)), said.filter((c) => CLAIMS.test(c)).slice(0, 3).join(' | '));

ok('three ways to be billed twice have three names', new Set(r.findings.filter((f) => f.kind === 'duplicate').map(askTitle)).size === 3);
const kinds = askKinds(r.findings);
ok('and the amounts by name add up to the total', Math.abs(kinds.reduce((a, k) => a + k.inr, 0) - r.recoverableInr) < 1 && kinds.reduce((a, k) => a + k.n, 0) === r.findings.length);
ok('the headline asks', /^₹[\d,]+ to ask about, out of ₹[\d,]+ billed, compared with the rates you gave\. \d+ things? (is|are) also worth a look, below\.$/.test(askHeadline(r, true)), askHeadline(r, true));
ok('and names what was not checked whenever there is any', /₹[\d,]+ was not checked\./.test(askHeadline({ ...r, uncheckedInr: 2100 }, true)));
// with no rates given: no line is said to be held to them, and the first line, the figures, the notes and the Excel file agree
const own = withoutRates(alone);
const bills = `${own.counts.invoices} bills`;
ok('no rates: the headline says what was looked at, and that no price was', askHeadline(own, false).includes(`The ${bills} were looked at for repeats`) && /no price was compared/.test(askHeadline(own, false)) && !/not checked|rates you gave/.test(askHeadline(own, false)), askHeadline(own, false));
const ownNotes = [...own.coverage, ...own.assumptions, ...own.uncheckedByReason.map((u) => u.reason)].map(asking);
ok('no rates: nor do the notes', ownNotes.some((x) => x.includes(`The ${bills} were looked at`)) && !ownNotes.some((x) => /checked against|rates you gave|rate cards?\b|your rates list/i.test(x)), ownNotes.filter((x) => /checked against|rates you gave|rate cards?\b|your rates list/i.test(x)).join(' | '));
ok('no rates: the lines left over are counted once, whole', own.uncheckedByReason.reduce((a, u) => a + u.n, 0) === own.unchecked.length && own.uncheckedByReason.length === new Set(own.uncheckedByReason.map((u) => u.reason)).size);
ok('no rates: what else the audit says of the file is kept', withoutRates({ ...alone, coverage: [...alone.coverage, 'One entry was reversed in the file.'] }).coverage.at(-1) === 'One entry was reversed in the file.');
const ownSummary = askSheets(own, '', undefined, [], false)[0];
ok('no rates: nor does the Excel file', !!ownSummary.note?.includes(bills) && ownSummary.rows.some((x) => String(x.item).startsWith('Prices not compared')) && !ownSummary.rows.some((x) => /checked against|your rates/i.test(String(x.item))), ownSummary.rows.map((x) => x.item).join(' | '));
ok('a count of none not checked is left out', plainly(asking('11 lines were checked against the contract; 0 could not be, listed with the reason.')) === '11 lines were checked against the rates you gave.' && /; 3 could not be/.test(plainly('11 lines were checked; 3 could not be, listed with the reason.')));
const ownBook = askSheets(own, '', undefined, [], false);
const ownCells = ownBook.flatMap((s) => [s.title, s.note ?? '', ...s.columns.map((c) => c.label), ...s.rows.flatMap((x) => s.columns.map((c) => x[c.key])).filter((v): v is string => typeof v === 'string')]);
ok('no rates: no sheet, heading or cell speaks of an agreed rate or amount, or of lines not checked', own.findings.length > 0 && !ownCells.some((c) => /agreed amount|the agreed rates or|^not checked|why not checked|worked out from the rate/i.test(c)), ownCells.filter((c) => /agreed|not checked/i.test(c)).slice(0, 4).join(' | '));
ok('no rates: the last sheet is the prices not compared, by the page’s name', ownBook.at(-1)!.title === 'Prices not compared' && ownBook[1].rows.every((x) => x.basis === 'The invoices themselves'));
ok('with rates the file keeps both', askSheets(r, 'S')[1].columns.some((c) => c.label === 'Agreed amount') && askSheets(r, 'S').at(-1)!.title === 'Not checked');

// one column for two things: the page's guess gives way to the visitor, and comes back when the column is let go
const guess = { map: { charge: 'Particulars', equipment: 'Vehicle', amount: 'Amount' } };
const took = chooseColumn(guess, { ...guess.map, charge: 'Vehicle' });
ok('the visitor’s choice wins over the page’s guess', took.map.charge === 'Vehicle' && !took.map.equipment && took.gave?.[0].key === 'equipment' && took.gave[0].to === 'charge', JSON.stringify(took));
const back = chooseColumn(took, { ...took.map, charge: 'Particulars' });
ok('and the guess returns when the column is free again', back.map.equipment === 'Vehicle' && !back.gave?.length, JSON.stringify(back));
const both = chooseColumn(took, { ...took.map, equipment: 'Vehicle' });
ok('two choices of the visitor’s own are left to the reader to refuse', both.map.charge === 'Vehicle' && both.map.equipment === 'Vehicle' && !both.gave?.length, JSON.stringify(both));
const WHY = 'We could only look for repeats in this file. No price was checked, so this doesn’t say the bills are right.';
const none = { recoverableInr: 0, queries: [], cannotSay: WHY };
ok('no rates and nothing found is no clean bill of health', /^No clear mistake was found in the ₹[\d,]+ billed\. No agreed rates were given, so no price was compared\. /.test(askHeadline({ ...own, ...none }, false)) && askHeadline({ ...own, ...none }, false).endsWith(WHY) && nothingFound({ ...own, ...none }, false) === 'No clear mistake');
ok('nor are rates that no line could be held to', askHeadline({ ...r, ...none, uncheckedInr: 0 }, true) === WHY && nothingFound({ ...r, ...none }, true) === 'No price checked');
const clean = auditProspect({ ...guessProspect(p, true), lines: [], rates: [], legs: [] }, now);
ok('the audit says so itself when nothing was priced', !!clean.cannotSay && !r.cannotSay);
ok('nothing found is said in words, not as ₹0', /^Nothing to ask about was found in the ₹/.test(askHeadline({ ...r, recoverableInr: 0, queries: [] }, true)));
ok('but never when something is worth a look', /^No clear mistake was found .* 2 things are also worth a look, below\.$/.test(askHeadline({ ...r, recoverableInr: 0, queries: r.queries.slice(0, 2) }, true)), askHeadline({ ...r, recoverableInr: 0 }, true));
ok('lines are a count, with no percentage or range', askLines(r).count === `${r.lineErrors.k} of ${r.lineErrors.n}` && askLines(r).what === 'lines have something to ask about' && !/%/.test(askLines(r).what));
ok('and says "checked lines" when some were not', askLines(alone).what === 'checked lines have something to ask about');

// what the readers add to a file, by the names agreed on #1628
const read = { items: [], errors: [{ row: 1, msg: '‘Vehicle’ holds 32 FT MXL, which is not a charge.' }, { row: 4, msg: 'no carrier' }], refused: { column: 'Vehicle', field: 'charge', why: '‘Vehicle’ holds 32 FT MXL, which is not a charge.' } };
ok('a refusal is taken out of the row problems, so it is said once', withoutRefusal(read).length === 1 && withoutRefusal(read)[0].row === 4);
ok('one amount a bill is known from its total alone', oneAmount({ readAs: { bills: 1, chargesEach: 1, charges: [], tax: [], leftOut: [], total: 'Total' } }) && !oneAmount({ readAs: { bills: 1, chargesEach: 1, charges: [], tax: ['IGST'], leftOut: [] } }) && !oneAmount(null));
const reg = plain(h(ReadAsLine, { r: { bills: 5, chargesEach: 4, charges: ['Freight', 'Loading'], tax: ['GST'], leftOut: ['Remarks'], total: 'Total' } }));
ok('a register is said back', reg === 'Read as: 5 bills, up to 4 charges each. Charges: Freight, Loading Tax: GST Bill total: Total Left out: Remarks', reg);
const single = plain(h(ReadAsLine, { r: { bills: 1, chargesEach: 0, charges: [], tax: [], leftOut: [], total: 'Net payable' } }));
ok('one amount per bill says what can be found', /^Read as: 1 bill, one amount each\. This file has one amount per bill, so bills sent twice can be found, and sums where the file shows them\. Add the charges to have prices checked\./.test(single), single);
const byRow = plain(h(ReadAsLine, { r: { bills: 2, chargesEach: 1, charges: [], tax: ['IGST'], leftOut: [] } }));
ok('a row for each charge is not called one charge a bill', byRow === 'Read as: 2 bills, one row for each charge. Tax: IGST', byRow);
const q = renderToStaticMarkup(h(ListsAllQuestion, { value: 'no', onAnswer: () => {} }));
ok('the question about the rates has three answers, one pressed', (q.match(/<button/g) ?? []).length === 3 && (q.match(/aria-pressed="true"/g) ?? []).length === 1);

const held = { ...r, findings: [], recoverableInr: 0, held: { cause: 'Every amount came out as something to ask about.' }, queries: [{ ...r.queries[0], kind: 'sent-twice', carrier: 'Konkan', invoice: 'K/9', amount: 31000, why: 'Sent on 3 Nov and again on 9 Nov' }, { ...r.queries[0], kind: 'hold', invoice: 'K/1' }] } as unknown as ProspectReport;
const out = plain(h(Held, { h: held.held!, twice: sentTwice(held) }));
ok('a held result gives the cause and the bills sent twice', out.includes('Every amount came out') && out.includes('Konkan, K/9. Sent on 3 Nov and again on 9 Nov.') && !out.includes('K/1'), out);
ok('and no amount at all', !/₹|31,?000/.test(out));
done();
