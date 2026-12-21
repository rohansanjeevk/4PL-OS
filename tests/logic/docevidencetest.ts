import { ok, done } from './_ok';
import { hsSupported, valueSupported } from '../../src/kernel/docEvidence';

ok('a compact HS code must appear in the quoted passage', hsSupported('84713010', 'HS code 84713010') && !hsSupported('84713010', 'HS code 62010000'));
ok('dotted and space-separated HS formats match the same code', hsSupported('84713010', 'HS 8471.30.10') && hsSupported('84713010', 'HS 8471 30 10'));
ok('each of several HS codes needs its own evidence', hsSupported('847130, 620100', 'HS 847130; HS 620100') && !hsSupported('847130, 620100', 'HS 847130'));
ok('a prefix of a longer code and malformed codes are not evidence', !hsSupported('847130', 'HS 84713010') && !hsSupported('847130', 'HS 847130-10') && !hsSupported('84713099', 'HS 847130') && !hsSupported('84ABC130', 'HS 847130'));
ok('a complete declared currency and decimal amount is accepted', valueSupported('USD 48,200.10', 'Total invoice value: USD 48,200.10.') && valueSupported('INR 1200', 'Total ₹1,200.00'));
ok('changing the currency or decimal is refused', !valueSupported('USD 100.10', 'Total INR 100.10') && !valueSupported('USD 100.10', 'Total USD 100.99'));
ok('an unqualified dollar sign does not establish USD', !valueSupported('USD 100', 'Total $100') && !valueSupported('USD 100', 'Total AUD $100') && !valueSupported('USD 100', 'Total AUS$100') && valueSupported('USD 100', 'Total US$100'));
ok('an amount cannot be taken from part of a larger number', !valueSupported('USD 100', 'Total USD 100,000') && !valueSupported('USD 100.12', 'Total USD 100.123') && !valueSupported('USD 1', 'Total USD 1e3'));
ok('a malformed or missing amount is refused', !valueSupported('USD 100.123', 'Total USD 100.12') && !valueSupported('USD 100', 'Total not stated'));
done();
