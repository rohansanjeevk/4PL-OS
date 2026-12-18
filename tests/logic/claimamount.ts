import { claimAmount, validClaimAmount } from '../../src/kernel/claimamount';
import { ok, done } from './_ok';

for (const s of ['1234567.89', ' 12,34,567.89 ', '1,234,567.89'])
  ok('read ' + s, claimAmount(s) === 1234567.89);
for (const s of ['', '1e999', '0x20', 'Infinity', '-1', '1,23', '123,45,678', '1.234', '1,,000', '99999999999999999999'])
  ok('reject input [' + s + ']', claimAmount(s, true) === null);
ok('fraction only', claimAmount('.50') === 0.5);
ok('only recovery allows zero', claimAmount('0') === null && claimAmount('0.00', true) === 0);
ok('command guard rejects invalid numbers', [NaN, Infinity, -1, Number.MAX_VALUE].every((n) => !validClaimAmount(n, true)));
done();
