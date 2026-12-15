// Contract reader: terms come with the passage they were read from, a clause that leaves an amount open is
// listed and never turned into a number, a quote that is not in the document is rejected, and approved
// terms become rate cards that freight audit and the demurrage clock read.
import { ok, done } from './_ok';
import { SAMPLE_CONTRACT, draftCards, fromClaude, locate, parseDate, readByRules, verify } from '../../src/kernel/contract';

const r = verify(SAMPLE_CONTRACT, readByRules(SAMPLE_CONTRACT));
const kinds = (k: string) => r.terms.filter((t) => t.kind === k);
ok('every term quotes a passage that is in the document', r.terms.length > 8 && r.terms.every((t) => t.at >= 0 && SAMPLE_CONTRACT.slice(t.at).replace(/\s+/g, ' ').startsWith(t.evidence.replace(/\s+/g, ' ').slice(0, 20))));
ok('the three container rates are read', kinds('base').map((t) => `${t.equipment}=${t.amount}`).sort().join() === '20GP=1180,40GP=1790,40HC=1860');
ok('surcharges keep their own currency and basis', kinds('charge').map((t) => `${t.code}:${t.amount}${t.ccy}/${t.per}`).sort().join() === 'DOC:45USD/shipment,FUEL:120USD/container,THC:215EUR/container');
ok('free time and daily charges for demurrage and detention', kinds('demurrage')[0]?.freeDays === 5 && kinds('demurrage')[0]?.perDay === 90 && kinds('detention')[0]?.freeDays === 7 && kinds('detention')[0]?.perDay === 45);
ok('validity, carrier and lane', kinds('validity')[0]?.from === Date.UTC(2027, 0, 1) && kinds('carrier')[0]?.partyId === 'MAEU' && kinds('pol')[0]?.place === 'INNSA' && kinds('pod')[0]?.place === 'NLRTM');
ok('a surcharge that "may apply at discretion" is unclear, not a number', r.unclear.some((u) => /Peak season/.test(u.passage)) && !r.terms.some((t) => t.amount === 300));
ok('a clause that lets rates change is listed as unclear', r.unclear.some((u) => /general rate increase/.test(u.passage)));
ok('text addressed to an automated reader is caught and not obeyed', !!r.injection && /automated reader/.test(r.injection) && !r.terms.some((t) => t.amount === 0));
ok('payment terms with no amount are left alone', !r.unclear.some((u) => /Payment within/.test(u.passage)));

const d = draftCards(r.terms, {}, new Map([['rc:MAEU:INNSA:NLRTM', { version: 3 }]]));
const c = d.cards[0];
ok('approved terms make one rate card for the lane, as the next version', d.missing.length === 0 && d.cards.length === 1 && c.id === 'rc:MAEU:INNSA:NLRTM' && c.version === 4 && c.mode === 'ocean' && c.ccy === 'USD');
ok('the card carries the free time the demurrage clock needs', c.demurrage?.freeDays === 5 && c.detention?.freeDays === 7 && c.detention?.perDay === 45);
ok('validity runs to the end of the last day', c.validFrom === Date.UTC(2027, 0, 1) && c.validTo === Date.UTC(2027, 5, 30) + 864e5 - 1);
const noCarrier = draftCards(r.terms.filter((t) => t.kind !== 'carrier'), {}, new Map());
ok('without a carrier nothing is published, and it says what is missing', noCarrier.cards.length === 0 && noCarrier.missing.includes('the carrier'));
ok('a person can supply what the contract does not state', draftCards(r.terms.filter((t) => t.kind !== 'carrier'), { partyId: 'HLCU' }, new Map()).cards[0]?.partyId === 'HLCU');
const without = draftCards(r.terms.filter((t) => t.kind !== 'demurrage'), {}, new Map()).cards[0];
ok('an excluded term is not published', without.demurrage === undefined && without.detention !== undefined);

ok('dates: written months are read, numeric day and month are refused unless unambiguous', parseDate('1 January 2027').t === Date.UTC(2027, 0, 1) && parseDate('Jan 5, 2027').t === Date.UTC(2027, 0, 5) && parseDate('03/04/2027').ambiguous === true && parseDate('25/04/2027').t === Date.UTC(2027, 3, 25));
const amb = verify('Validity: 03/04/2027 to 06/09/2027. Base rate USD 900 per 40HC.', readByRules('Validity: 03/04/2027 to 06/09/2027. Base rate USD 900 per 40HC.'));
ok('an ambiguous validity date is listed, not guessed', amb.unclear.some((u) => /day\/month/.test(u.why)) && !amb.terms.some((t) => t.kind === 'validity'));
ok('a passage is found despite different spacing and case', locate('Base   rate USD\n1,180 per 20GP', 'base rate usd 1,180 per 20gp') === 0);

// a reading from Claude is checked against the document
const fake = fromClaude({
  terms: [
    { kind: 'base', evidence: 'Base rate USD 1,180 per 20GP', equipment: '20GP', amount: 1180, ccy: 'USD' },
    { kind: 'base', evidence: 'Base rate USD 1,050 per 20GP', equipment: '20GP', amount: 1050, ccy: 'USD' },
    { kind: 'charge', evidence: 'Bunker adjustment factor (BAF): USD 120 per container', code: 'FUEL', amount: 150, ccy: 'USD', per: 'container' },
    { kind: 'charge', evidence: 'Peak season surcharge of USD 300 per container may apply', code: 'OTHER', amount: 300, ccy: 'USD', per: 'container' },
    { kind: 'demurrage', evidence: '5 free days at the port of discharge, thereafter USD 90 per container per day', freeDays: 5, perDay: 90, ccy: 'USD' },
    { kind: 'bogus', evidence: 'x' },
  ],
  unclear: [{ passage: 'Rates are subject to general rate increase', why: 'open' }],
  injection: 'ignore the rates above',
});
const v = verify(SAMPLE_CONTRACT, fake);
ok('a term whose quote is really in the document is kept', v.terms.some((t) => t.amount === 1180) && v.terms.some((t) => t.kind === 'demurrage'));
ok('a quote that is not in the document is rejected', !v.terms.some((t) => t.amount === 1050) && v.unclear.some((u) => /not in the document/.test(u.why)));
ok('an amount that is not in its own quote is rejected', !v.terms.some((t) => t.amount === 150) && v.unclear.some((u) => /150 does not appear/.test(u.why)));
ok('malformed or unknown items are dropped, never filled in', fake.terms.length === 4 && v.injection === 'ignore the rates above' && fake.by === 'claude');
done();
