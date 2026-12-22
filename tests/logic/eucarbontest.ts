// EU carbon surcharges (#1034): the dated rules, the estimate as a range, the contract before the estimate, and the
// practice case giving one finding, one question and one flagged leg.
import { ok, done } from './_ok';
import { chargeFromText, conv, legContract, matchInvoices, projectAudit, type InvoiceState, type LegContract } from '../../src/kernel/audit';
import { carbonFindings, carbonLegs, carbonLines, EU_CARBON_RULES, estimateCarbon, euaErrors, euEnds, projectEua, questionDraft, ruleAt, type EuaEntry } from '../../src/kernel/eucarbon';
import { practiceCarbon } from '../../src/kernel/eucarbonpractice';
import { caseFromFinding, findAll } from '../../src/kernel/findings';
import { euCarbonTotals } from '../../src/kernel/metrics';
import { project } from '../../src/kernel/projector';
import { caseErrors, casesFromInvoice } from '../../src/kernel/recovery';
import { roleFor } from '../../src/kernel/roles';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const NOW = Date.UTC(2026, 11, 22, 8, 0);
const day = (s: string) => Date.parse(`${s}T12:00:00Z`);

// ---------- rules ----------
ok('every rule has a source, a link and the day it was read', EU_CARBON_RULES.every((r) => r.source && /^https:\/\/[a-z.-]*europa\.eu\//.test(r.url) && /^\d{4}-\d\d-\d\d$/.test(r.read)));
ok('phase-in: 40% of 2024, 70% of 2025, all from 2026', ['2024-06-01', '2025-06-01', '2026-06-01', '2031-01-01'].map((d) => ruleAt('ETS', 'phase', day(d))?.value).join() === '0.4,0.7,1,1');
ok('no EU ETS before 2024 and no FuelEU before 2025', !ruleAt('ETS', 'phase', day('2023-12-31')) && !ruleAt('FUELEU', 'intensity-cut', day('2024-12-31')));
ok('methane and nitrous oxide count from 2026', ruleAt('ETS', 'gases', day('2025-12-31'))?.list?.join() === 'CO2' && ruleAt('ETS', 'gases', day('2026-01-01'))?.list?.length === 3);
ok('FuelEU limits step by date', ['2025-01-01', '2029-12-31', '2030-01-01', '2050-01-01'].map((d) => ruleAt('FUELEU', 'intensity-cut', day(d))?.value).join() === '0.02,0.02,0.06,0.8');
ok('a new row changes the answer with no code', ruleAt('ETS', 'phase', day('2030-01-01'), [...EU_CARBON_RULES, { ...EU_CARBON_RULES[2], from: '2029-01-01', value: 0.9 }])?.value === 0.9);
ok('ends in the EU are counted by port', euEnds('INNSA', 'NLRTM') === 1 && euEnds('DEHAM', 'NLRTM') === 2 && euEnds('CNSHA', 'INNSA') === 0);

// ---------- estimate ----------
const px = (date: string, eur: number, sample = false): EuaEntry => ({ date, eur, via: 'test', by: 'a', sample });
const leg = { from: 'INNSA', to: 'NLRTM' };
const at = day('2026-06-01');
const e = estimateCarbon('ETS', leg, 2000, at, [px('2026-05-01', 80), px('2026-03-01', 70), px('2025-06-01', 10), px('2026-06-20', 500)]);
ok('ETS: 2 t × 85% × 50% × 100%, half to 1.4 times, at €70 to €80', e.ok && Math.abs(e.lowEur - 0.85 * 0.5 * 70) < 0.02 && Math.abs(e.highEur - 0.85 * 1.4 * 80) < 0.02, JSON.stringify(e));
ok('an estimate states its working and assumptions', e.ok && e.working.length >= 4 && e.assumptions.length >= 3 && e.lowEur < e.highEur);
const both = estimateCarbon('ETS', { from: 'DEHAM', to: 'NLRTM' }, 2000, at, [px('2026-05-01', 80)]);
const one = estimateCarbon('ETS', leg, 2000, at, [px('2026-05-01', 80)]);
ok('a voyage between two EU ports is wholly in scope', both.ok && one.ok && Math.abs(both.highEur - 2 * one.highEur) < 0.02);
ok('no price, no estimate: nothing is made up', !estimateCarbon('ETS', leg, 2000, at, []).ok && !estimateCarbon('ETS', leg, 2000, at, [px('2026-01-01', 80)]).ok);
ok('no estimate outside the EU', !estimateCarbon('ETS', { from: 'CNSHA', to: 'INNSA' }, 2000, at, [px('2026-05-01', 80)]).ok);
const f = estimateCarbon('FUELEU', leg, 2000, at, []);
const pen = ((1e6 / 91.16) * 0.02 * 2400) / 41000;
ok('FuelEU: zero up to 1.4 times the penalty on the shortfall', f.ok && f.lowEur === 0 && Math.abs(f.highEur - pen * 1.4) < 0.02, JSON.stringify([f, pen]));

// ---------- prices ----------
ok('a price needs a past date, a sensible amount and a source', euaErrors([{ date: '2026-12-01', eur: 80 }], 'Exchange page', NOW).length === 0 && euaErrors([{ date: '2027-01-01', eur: 80 }], 'x page', NOW).length === 1 && euaErrors([{ date: '2026-02-30', eur: 80 }], 'x page', NOW).length === 1 && euaErrors([{ date: '2026-12-01', eur: 0 }], '', NOW).length === 2);
const pe = (eur: number, sample: boolean, i: number) => ({ type: 'EUA_PRICE_SET', actor: 'a', recordedAt: NOW + i, prices: [{ date: '2026-12-01', eur }], via: 'test', ...(sample ? { sample } : {}) });
ok('a practice price never replaces a real one; a later real one does', projectEua([pe(80, false, 1), pe(5, true, 2)])[0].eur === 80 && projectEua([pe(5, true, 1), pe(80, false, 2), pe(81, false, 3)])[0].eur === 81);
ok('only an admin sets prices', roleFor('EUA_PRICE_SET') === 'admin');

// ---------- charge names ----------
ok('surcharge lines are recognised by name', ['EU ETS surcharge', 'Emissions surcharge', 'EUA cost', 'Carbon surcharge'].every((t) => chargeFromText(t) === 'ETS') && ['FuelEU Maritime', 'Fuel EU surcharge'].every((t) => chargeFromText(t) === 'FUELEU'));
ok('other names are not caught', chargeFromText('Bunker / fuel surcharge') === 'FUEL' && chargeFromText('Pallets handling') === 'OTHER' && chargeFromText('Base freight') === 'BASE');

// ---------- the practice case, end to end ----------
let refused = false;
try {
  practiceCarbon({ canSimulate: false, now: NOW, cards: new Map(), events: [] });
} catch {
  refused = true;
}
ok('practice data is refused outside the sandbox', refused);
const evs = practiceCarbon({ canSimulate: true, now: NOW, cards: new Map(), events: [] });
ok('practice events are simulated, dated in the past, with their own ids', evs.every((x) => x.source === 'sim' && x.recordedAt < NOW && x.occurredAt < NOW) && new Set(evs.map((x) => x.id)).size === evs.length);
ok('pressing twice adds nothing', practiceCarbon({ canSimulate: true, now: NOW + 60_000, cards: new Map(), events: evs }).length === 0);
const ships = project(evs as KernelEvent[], NOW);
const P = projectAudit(evs as KernelEvent[], ships, new Map(), undefined, true);
const M = matchInvoices(P);
const contractFor = (sid: string, seq: number): LegContract => legContract(ships.get(sid)!, seq, P.cards, new Map(), P.evidence);
const prices = projectEua(evs);
const lines = carbonLines({ ships, invoices: M.invoices, contractFor, prices });
const ets = lines.filter((x) => x.scheme === 'ETS');
const over = ets.find((x) => x.verdict === 'finding' && !x.outsideEu);
const ask = ets.find((x) => x.verdict === 'question');
const out = ets.find((x) => x.outsideEu);
ok('three invoices with an ETS line each', M.invoices.length === 3 && ets.length === 3, JSON.stringify(ets.map((x) => [x.verdict, x.why])));
ok('the over-billed line is a finding for the part above the contract', !!over && Math.abs(over.ask - (over.billed - over.contract!)) < 0.02 && over.ask > 0);
ok('the line the contract allows but above the estimate is a question', !!ask && ask.contract != null && Math.abs(ask.billed - ask.contract) < 0.02 && ask.estimate.ok && ask.billed > conv(ask.estimate.highEur, 'EUR', ask.ccy) && ask.ask === 0);
ok('the leg outside the EU is flagged, and is a finding because no contract allows it', out?.verdict === 'finding' && out.ask === out.billed && /EU or EEA/.test(out.why));
ok('FuelEU lines within the contract and the range pass', lines.filter((x) => x.scheme === 'FUELEU').length === 2 && lines.filter((x) => x.scheme === 'FUELEU').every((x) => x.verdict === 'ok'));
const found = carbonFindings(lines, true);
ok('findings: only the two outside the contract, never the question', found.length === 2 && !found.some((x) => x.lines[0].invoiceId === ask?.invoiceId));
ok('a finding carries its working and claims nothing from the estimate', found.every((x) => x.evidence.length >= 3 && x.simulated && !/estimate/i.test(x.evidence.join(' '))));
const base = { now: NOW, ships, invoices: M.invoices, cards: P.cards, contractFor, releases: new Map(), fx: [], runs: [], gst: new Map(), clients: [], ledger: { cases: [] }, extra: found, sandbox: true };
ok('the recoveries screen lists them', findAll(base).filter((x) => x.type === 'eu-carbon').length === 2);
const cse = caseFromFinding(found[0]);
ok('a finding opens a valid case', caseErrors(cse).length === 0 && cse.type === 'eu-carbon', caseErrors(cse).join());
ok('once in a case, it is not offered again', findAll({ ...base, ledger: { cases: [{ ...cse, status: 'raised' }] } } as never).filter((x) => x.type === 'eu-carbon').length === 1);
ok('the question is marked as practice and is not a dispute', /do not send/.test(questionDraft(ask!, true)) && /not a dispute/.test(questionDraft(ask!, false)) && !/estimate/i.test(questionDraft(ask!, false)));

// no contract on record: a question, and never a case from the invoice either
{
  const none = projectAudit(evs.filter((x) => x.type !== 'RATECARD_PUBLISHED') as KernelEvent[], ships, new Map(), undefined, true);
  const m = matchInvoices(none);
  const cf = (sid: string, seq: number) => legContract(ships.get(sid)!, seq, none.cards, new Map(), none.evidence);
  const l = carbonLines({ ships, invoices: m.invoices, contractFor: cf, prices });
  ok('with no contract every line is a question', l.length === 5 && l.every((x) => x.verdict === 'question') && carbonFindings(l, true).length === 0);
  const cases = m.invoices.flatMap((i: InvoiceState) => casesFromInvoice(i, ships, { cases: [] }));
  ok('and the invoice offers no case for them', !cases.some((c) => c.evidence.some((t) => /ETS|FuelEU/.test(t))));
}
// totals
const legs = carbonLegs(ships.values(), prices, NOW - 365 * D, NOW);
ok('only legs that touch the EU are estimated', legs.length === 2 && legs.every((x) => /Rotterdam/.test(x.lane)));
const t = euCarbonTotals([{ group: 'a', inr: 100 }, { group: 'a', inr: 50 }], [{ group: 'a', lowInr: 10, highInr: 40, missing: false }, { group: 'b', lowInr: 1, highInr: 2, missing: true }]);
ok('billed and estimated stay apart', t[0].billedInr === 150 && t[0].lowInr === 10 && t[0].highInr === 40 && t[1].billedInr === 0 && t[1].missing === 1);
done();
