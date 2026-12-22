// The lists every new event module adds a line to stay in alphabetical order (#862). Added at the end, two open pull
// requests always conflicted there; in order, they rarely touch the same lines. A failure says which line to move.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';

const src = (f: string) => readFileSync(join(process.cwd(), 'src/kernel', f), 'utf8').split('\n');
const names = (lines: string[], rx: RegExp) => lines.flatMap((l) => rx.exec(l)?.[1] ?? []);
const misplaced = (xs: string[]) => {
  const i = xs.findIndex((x, n) => n > 0 && x.toLowerCase() < xs[n - 1].toLowerCase());
  return i < 0 ? undefined : `'${xs[i]}' comes after '${xs[i - 1]}'; move it to its alphabetical place`;
};

const union = names(src('types.ts'), /^ {2}\| \(Base & import\('\.\/(\w+)'\)/);
const imports = names(src('securitypack.ts'), /^import \{ \w+_EVENT_FAMILY \} from '\.\/(\w+)'/);
const spreads = names(src('securitypack.ts'), /^ {2}\.\.\.(\w+_EVENT_FAMILY),/).filter((n) => n !== 'CORE_EVENT_FAMILY');

ok('the lists are found', union.length > 100 && imports.length > 100 && spreads.length > 100, `${union.length}, ${imports.length}, ${spreads.length}`);
ok('types.ts: the KernelEvent union is in order of module', !misplaced(union), misplaced(union));
ok('securitypack.ts: the family imports are in order of module', !misplaced(imports), misplaced(imports));
ok('securitypack.ts: the families in EVENT_FAMILY are in order of name', !misplaced(spreads), misplaced(spreads));
done();
