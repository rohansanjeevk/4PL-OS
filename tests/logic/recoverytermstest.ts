import { recoveryTermsErrors } from '../../src/kernel/recoveryterms';
import { ok, done } from './_ok';

const tiers = (list: { from: number; discountPct: number }[]) => ({
  volumeTiers: { unit: 'shipments' as const, period: 'month' as const, tiers: list },
});

ok('a card with no recovery terms has no errors', recoveryTermsErrors({}).length === 0);
ok(
  'the service guarantee boundaries pass',
  recoveryTermsErrors({ serviceCredit: { lateH: 1, creditPct: 100 } }).length === 0 &&
    recoveryTermsErrors({ serviceCredit: { lateH: 720, creditPct: 0.01 } }).length === 0,
);
ok(
  'service guarantee hours outside 1 to 720 fail',
  [0, 721, Number.NaN].every((lateH) => recoveryTermsErrors({ serviceCredit: { lateH, creditPct: 10 } }).length === 1),
);
ok(
  'a service credit must be above 0 and no more than 100%',
  [0, -1, 100.01, Number.NaN].every((creditPct) => recoveryTermsErrors({ serviceCredit: { lateH: 24, creditPct } }).length === 1),
);
ok(
  'volume tiers at the boundaries pass',
  recoveryTermsErrors(tiers([{ from: 1, discountPct: 0.01 }, { from: 100, discountPct: 99.99 }])).length === 0,
);
ok(
  'an empty volume tier list fails',
  recoveryTermsErrors(tiers([])).length === 1,
);
ok(
  'volume tier shipment counts must be whole numbers from 1',
  [0, -1, 1.5, Number.NaN].every((from) => recoveryTermsErrors(tiers([{ from, discountPct: 2 }])).length === 1),
);
ok(
  'a volume discount must be between 0 and 100%, exclusive',
  [0, -1, 100, 100.01, Number.NaN].every((discountPct) => recoveryTermsErrors(tiers([{ from: 10, discountPct }])).length === 1),
);
ok(
  'one bad tier fails the whole list',
  recoveryTermsErrors(tiers([{ from: 10, discountPct: 2 }, { from: 20, discountPct: 100 }])).length === 1,
);
const both = recoveryTermsErrors({
  serviceCredit: { lateH: 0, creditPct: 10 },
  ...tiers([{ from: 0, discountPct: 2 }]),
});
ok(
  'both invalid term kinds report both errors, in order',
  both.length === 2 && both[0].startsWith('A service guarantee') && both[1].startsWith('Each volume tier'),
  JSON.stringify(both),
);

done();
