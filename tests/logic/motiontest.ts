// Motion (#1073): a figure counts only between two values of the same figure, and always lands on the true one.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { countStep } from '../../src/ui/count';
import { addRecent, recents, remember, type Recent } from '../../src/ui/recent';
import { ok, done } from './_ok';

const at = (a: string, b: string, p: number) => countStep(a, b)?.(p);
ok('a plain count steps between', at('10', '20', 0.5) === '15', at('10', '20', 0.5));
ok('it starts on the old text and lands on the new one', at('82%', '85%', 0) === '82%' && at('82%', '85%', 1) === '85%');
ok('Indian grouping is kept', at('₹99,000', '₹1,01,000', 0.75) === '₹1,00,500', at('₹99,000', '₹1,01,000', 0.75));
ok('Western grouping is kept', at('1,000,000', '3,000,000', 0.5) === '2,000,000', at('1,000,000', '3,000,000', 0.5));
ok('decimals and the unit are kept', at('3.2 h', '4.0 h', 0.5) === '3.6 h', at('3.2 h', '4.0 h', 0.5));
ok('counting down works', at('20', '10', 0.5) === '15');
for (const [why, a, b] of [
  ['a date', '24 Dec', '26 Dec'],
  ['a range', '70 to 80%', '72 to 84%'],
  ['two units', '2h 10m', '3h 20m'],
  ['a change of unit', '₹9 L', '₹2 Cr'],
  ['a change of sign', '−3 h', '+4 h'],
  ['a reference', 'SHP-104', 'SHP-220'],
  ['a missing figure', '—', '12'],
  ['the same figure', '12', '12'],
])
  ok(`${why} changes at once`, countStep(a, b) === null, `${a} to ${b}`);

// the script's 320 ms and the token are one length, and the durations stay short
const css = readFileSync(resolve('src/index.css'), 'utf8');
const ms = (n: string) => Number(new RegExp(`--t-${n}: (\\d+)ms`).exec(css)?.[1]);
ok('Figure counts for --t-slow', readFileSync(resolve('src/ui/bits.tsx'), 'utf8').includes(`/ ${ms('slow')}; // --t-slow`));
ok('no step is longer than a third of a second', ms('quick') < ms('base') && ms('base') < ms('slow') && ms('slow') <= 333);
ok('no entrance leaves a transform behind', !/animation:[^;]*\b(forwards|both)\b/.test(css));
ok('reduced motion turns every animation off', /prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{ animation: none !important; transition: none !important; \} \}/.test(css));

// the palette's recent items: newest first, each once, never a long list
const ship = (id: string): Recent => ({ kind: 'ship', id });
const twice = addRecent(addRecent(addRecent([], ship('a')), { kind: 'app', id: 'a' }), ship('a'));
ok('opened again, it moves to the top and is not listed twice', JSON.stringify(twice) === JSON.stringify([ship('a'), { kind: 'app', id: 'a' }]), JSON.stringify(twice));
const many = Array.from({ length: 40 }, (_, i) => ship(String(i))).reduce(addRecent, [] as Recent[]);
ok('the list is capped', many.length === 12 && many[0].id === '39', String(many.length));

// nothing but a kind and an id reaches browser storage, whatever a caller passes or an older list holds
const kept = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
kept.set('fourpl.recent.live', JSON.stringify([{ kind: 'ship', id: 'old', label: 'Overbilled 48,200' }, { kind: 'bill', id: 'x' }, 'junk']));
remember('live', { kind: 'ship', id: 's1', label: 'SHP-1', hint: 'margin 12,400' } as Recent);
const written = JSON.parse(kept.get('fourpl.recent.live')!) as object[];
ok('only the kind and the id are written', written.length === 2 && written.every((x) => Object.keys(x).sort().join() === 'id,kind'), JSON.stringify(written));
ok('one workspace does not see the other', recents('sandbox').length === 0 && recents('live')[0].id === 's1');
done();
