// The database refuses admin-only events from anyone else (supabase/migrations/…_access_rules.sql), from its own list
// in `admin_event_types`. This keeps that list and ADMIN_ONLY in src/kernel/roles.ts the same: a type added to one
// needs a migration that adds it to the other.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADMIN_ONLY } from '../../src/kernel/roles';
import { ok, done } from './_ok';

const dir = join(import.meta.dirname, '../../supabase/migrations');
const inDb = new Set<string>();
for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) {
  const sql = readFileSync(join(dir, f), 'utf8');
  for (const m of sql.matchAll(/insert into public\.admin_event_types\s*\(type\)\s*values([^;]*);/g)) for (const t of m[1].matchAll(/'([A-Z_]+)'/g)) inDb.add(t[1]);
  for (const m of sql.matchAll(/delete from public\.admin_event_types where type in \(([^)]*)\)/g)) for (const t of m[1].matchAll(/'([A-Z_]+)'/g)) inDb.delete(t[1]);
}

const missing = [...ADMIN_ONLY].filter((t) => !inDb.has(t));
const extra = [...inDb].filter((t) => !ADMIN_ONLY.has(t));
ok('the migrations seed admin-only event types', inDb.size > 0);
ok('every admin-only type in roles.ts is refused by the database for non-admins', missing.length === 0, missing.join(', '));
ok('the database refuses no type that roles.ts lets a contributor write', extra.length === 0, extra.join(', '));
done();
