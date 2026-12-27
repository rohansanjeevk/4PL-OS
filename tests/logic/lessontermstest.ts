// The ops and process glossary terms the Academy tracks link to, together: every term is unique,
// plainly explained, and its aliases do not collide with another term.
import { ok, done } from './_ok';
import { OPS_TERMS } from '../../src/kernel/lessons/opsterms';
import { PROCESS_TERMS } from '../../src/kernel/lessons/processterms';

const all = [...OPS_TERMS, ...PROCESS_TERMS];
const lower = (s: string) => s.trim().toLowerCase();

ok('both term lists are present', OPS_TERMS.length >= 10 && PROCESS_TERMS.length >= 10, `${OPS_TERMS.length}+${PROCESS_TERMS.length}`);
ok('every term is named once across both lists', new Set(all.map((t) => lower(t.term))).size === all.length);
ok('every term has a plain explanation', all.every((t) => t.plain.trim().length >= 30 && /[.]$/.test(t.plain.trim())));
ok('aliases are non-empty and never repeat the term itself',
  all.every((t) => (t.aka ?? []).every((a) => a.trim() && lower(a) !== lower(t.term))));
const names = new Set(all.map((t) => lower(t.term)));
ok('no alias is another term’s name', all.every((t) => (t.aka ?? []).every((a) => !names.has(lower(a)))));
const aliases = all.flatMap((t) => (t.aka ?? []).map(lower));
ok('no alias is claimed by two terms', new Set(aliases).size === aliases.length);
ok('ops terms cover the road and ocean basics', ['Container', 'Delivery challan', 'Ops room', 'Radar'].every((x) => OPS_TERMS.some((t) => t.term === x)));
ok('process terms cover the planning frameworks', ['IBP', 'S&OP', 'S&OE', 'Three-way match', 'CAPA'].every((x) => PROCESS_TERMS.some((t) => t.term === x)));

done();
