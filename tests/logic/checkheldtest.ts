// Plain words on the invoice check, and what stands in place of a figure when the result cannot be right yet (#1621, #1628).
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ok, done } from './_ok';
import { Held } from '../../src/ui/InvoiceCheck';
import { FILE_HELP, labelOf, plainly, termsIn } from '../../src/ui/freightwords';

// run as a script, a component looks for React by name
(globalThis as { React?: unknown }).React = React;
const { createElement } = React;
const html = renderToStaticMarkup(createElement(Held, { h: { cause: 'Every line came out as recoverable, so the Charge column is probably the wrong one.', fix: 'Choose the column that says Freight or Loading.' } }));
ok('it says so, with the cause and what to do', /This doesn’t look right yet/.test(html) && html.includes('probably the wrong one') && html.includes('Choose the column that says Freight'));
ok('and shows no amount', !/[₹$€]|\d/.test(html.replace(/<[^>]*>/g, ' ')));
ok('with no fix given it points at the columns', /check that each one is right/.test(renderToStaticMarkup(createElement(Held, { h: { cause: 'x' } }))));

ok('labels in plain words', labelOf('Equipment') === 'Truck or container type' && labelOf('Per') === 'Charged for each' && labelOf('Amount') === 'Amount');
ok('reasons in plain words', plainly('No contract rate for the equipment') === 'No contract rate for this truck or container type' && !/milestone/.test(plainly('The milestones that prove it are missing')));
ok('the help names none of the words a finance head asked about', !/THC|clause|equipment|in steps|milestone/i.test(Object.values(FILE_HELP).join(' ')));
const t = termsIn('Peak season surcharge. THC 40HC');
ok('only the freight words in the report are explained', t.length === 2 && t.some((x) => /Terminal/.test(x.term)) && t.some((x) => /Peak/.test(x.term)) && !termsIn('Freight Pune to Delhi').length);
done();
