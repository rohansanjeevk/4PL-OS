// What a person types into a number box (#1545).
import { ok, done } from './_ok';
import { typedNumber } from '../../src/kernel/typednumber';

const reads = (t: string, v: number | null) => ok(`“${t}” reads as ${v}`, typedNumber(t) === v, String(typedNumber(t)));
reads('52000.75', 52000.75);
reads('52000.', 52000);
reads('.5', 0.5);
reads('-120.50', -120.5);
reads('52,000.75', 52000.75);
reads('1,00,000', 100000);
reads(' 4.62 ', 4.62);
for (const t of ['', '-', '.', 'abc', '12abc', '52,75', '1,2', '5.2.1', '1e5']) reads(t, null);
done();
