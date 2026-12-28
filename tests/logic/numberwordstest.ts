import { ok, done } from './_ok';
import { compactInr, legCount, scaleStart, wholeInr } from '../../src/ui/numberwords';

ok('a negative rupee amount has the sign before the currency symbol', wholeInr(-3731) === '−₹3,731' && compactInr(-3731) === '−₹3,731');
ok('positive values, zero and rounding keep their familiar display', wholeInr(3731) === '₹3,731' && wholeInr(0) === '₹0' && wholeInr(-0.1) === '₹0');
ok('compact negative lakh figures keep the sign before rupees', compactInr(-125000) === '−₹1.3 lakh' && compactInr(125000) === '₹1.3 lakh');
ok('leg counts use singular only for one', legCount(0) === '0 legs' && legCount(1) === '1 leg' && legCount(2) === '2 legs');
ok('a zero or rounded negative zero scale never says it is not zero', scaleStart('₹0', '₹0') === 'The scale starts at ₹0.' && scaleStart('-₹0', '₹0') === 'The scale starts at ₹0.');
ok('a nonzero scale says where it starts and why', scaleStart('₹1,000', '₹0') === 'The scale starts at ₹1,000, rather than zero, so the differences can be seen.');
done();
