// Cargo-insurance operator summary (#1829): recorded simulated quotes, policies and claims only.
import { ok, done } from './_ok';
import { OTHER_DEFINITIONS, cargoInsuranceSummary } from '../../src/kernel/metrics';

const D = 864e5, now = 100 * D;
let s = cargoInsuranceSummary([], now);
ok('nothing recorded: zeroes', s.liveQuotes === 0 && s.policies === 0 && s.inForce === 0 && s.claimsSent === 0);
s = cargoInsuranceSummary([
  { quotes: [{ validTo: now + D }], claims: [] },
  { quotes: [{ validTo: now - D }], claims: [] },
  { quotes: [{ validTo: now + D }], policy: { coverInr: 500000, premiumInr: 1500, from: now - D, to: now + 59 * D }, claims: [{ amountInr: 20000 }] },
  { quotes: [], policy: { coverInr: 300000, premiumInr: 900, from: now - 70 * D, to: now - 10 * D }, claims: [{ amountInr: 5000 }, { amountInr: -1 }] },
], now);
ok('live unbound quotes, in-force and ended policies', s.liveQuotes === 1 && s.policies === 2 && s.inForce === 1 && s.ended === 1);
ok('cover and premium totals are over policies in force only', s.coverInr === 500000 && s.premiumInr === 1500);
ok('claims sent counted with bad amounts left out', s.claimsSent === 3 && s.claimsSentInr === 25000);
s = cargoInsuranceSummary([{ quotes: [{ validTo: now + D }], claims: [] }], Number.NaN);
ok('no clock: nothing called live or in force', s.liveQuotes === 0 && s.inForce === 0 && s.ended === 0);
ok('the summary is defined in the catalogue', /simulated partner/.test(OTHER_DEFINITIONS.cargoInsuranceSummary.definition) && /never underwrites/.test(OTHER_DEFINITIONS.cargoInsuranceSummary.definition));
done();
