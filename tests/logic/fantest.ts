// Engraved Ledger's shipment scene (#1506): one line for each arrival the chart draws, ending at its own moment, and as many late.
import { DOTS } from '@/kernel/journey';
import { fan } from '@/ui/viz/fanLayout';
import { ok, done } from './_ok';

const D = 24 * 3600_000;
const now = Date.UTC(2026, 11, 28, 6);
const box = { from: 200, y: 77, top: 28, bottom: 126 };
for (const [name, first, spread, lateAt] of [['far off', 20, 4, 21], ['any moment now', 0.01, 3, 1], ['already late', 0.1, 5, -1], ['all at one time', 6, 0, 7]] as const) {
  const times = Array.from({ length: DOTS }, (_, i) => now + (first + (i / (DOTS - 1)) * spread) * D);
  const lateFrom = now + lateAt * D;
  const x = (t: number) => 200 + ((t - now) / D) * 12;
  const f = fan({ times, lateFrom }, x, box);
  ok(`${name}: one line for each arrival, as many late as the chart has`, f.length === DOTS && f.filter((l) => l.late).length === times.filter((t) => t > lateFrom).length);
  ok(`${name}: each ends at its own moment`, f.every((l, i) => Math.abs(l.x - x(times[i])) < 1e-9 && l.d.endsWith(`H${l.x.toFixed(1)}`)));
  ok(`${name}: the ends make a stair, one lane each`, f.every((l, i) => !i || (l.x >= f[i - 1].x && l.y - f[i - 1].y >= 5)));
  ok(`${name}: all start where the shipment is, and none turns past its own end`, f.every((l) => l.d.startsWith('M200.0 77.0C') && Number(/ ([\d.]+) [\d.]+H/.exec(l.d)![1]) <= l.x + 0.05));
}
ok('too little history: no fan', fan(null, (t) => t, box).length === 0);
done();
