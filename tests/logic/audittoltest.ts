// Freight audit tolerance (#483): the fixed rupee part is capped at a share of the line, so a small
// line billed 10% or more over the contract no longer passes on the fixed amount alone.
import { ok, done } from './_ok';
import { toleranceFor } from '../../src/kernel/audit';

// the issue's examples now flag: the variance is beyond the tolerance
ok('base freight ₹2,268 billed ₹2,522 (11% over) is beyond tolerance', 2522 - 2268 > toleranceFor('BASE', 2268), String(toleranceFor('BASE', 2268)));
ok('fuel ₹43 billed ₹170 is beyond tolerance', 170 - 43 > toleranceFor('FUEL', 43), String(toleranceFor('FUEL', 43)));
// small variances inside the capped tolerance still pass
ok('base freight 4% over on a small line still passes', 2268 * 0.04 <= toleranceFor('BASE', 2268));
ok('base freight 1% over passes on the percentage alone', 100000 * 0.01 <= toleranceFor('BASE', 100000));
// large lines are unchanged: the full fixed amount, or the percentage when that is larger
ok('a large line keeps the full ₹500 fixed tolerance', toleranceFor('BASE', 20000) === 500, String(toleranceFor('BASE', 20000)));
ok('a very large line is governed by the percentage', toleranceFor('BASE', 100000) === 2000, String(toleranceFor('BASE', 100000)));
ok('fuel, whose percentage equals the cap, is 5% at every size', toleranceFor('FUEL', 4000) === 200 && toleranceFor('FUEL', 10000) === 500);
// the cap itself: never more than 5% of the line from the fixed part
ok('the fixed part is capped at 5% of the line', toleranceFor('BASE', 2268) === 2268 * 0.05 && toleranceFor('DO', 1000) === 50);
// codes with no tolerance stay at zero; tax pass-through is untouched
ok('OTHER has no tolerance and TAX passes through', toleranceFor('OTHER', 5000) === 0 && toleranceFor('TAX', 5000) === 5000);
done();
