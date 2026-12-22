// Errors inside the page (#488) against the local Supabase: the errors function keeps a scrubbed error and answers
// the monitor with counts; nobody signed in, nor any member, can read or write page_errors directly.
import { createClient } from '@supabase/supabase-js';
import { describe, expect, test } from 'vitest';
import { handleErrors } from '../../server/errors/edge';
import type { Env } from '../../server/ai/handler';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;

describe.skipIf(!(URL && ANON && SERVICE))('page errors counted for the uptime record', () => {
  const env: Env = { SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE };
  // a digit in the tag makes the scrubber replace it with '#' every run (a tag of letters only was kept, about 1 run in 7)
  const tag = `7${Math.random().toString(36).slice(2, 7)}`;

  test('a page error is kept scrubbed and counted', async () => {
    const before = (await (await handleErrors(new Request('http://fn.test/errors'), env)).json()).lastHour as number;
    const r = await handleErrors(new Request('http://fn.test/errors', { method: 'POST', headers: { 'x-forwarded-for': `10.0.0.${tag.length}` }, body: JSON.stringify({ kind: 'error', message: `Boom ${tag} for a@b.co`, screen: '/ops' }) }), env);
    expect(r.status).toBe(202);
    const after = (await (await handleErrors(new Request('http://fn.test/errors'), env)).json()).lastHour as number;
    expect(after).toBe(before + 1);
    const admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const { data } = await admin.from('page_errors').select('message, screen, sender').order('id', { ascending: false }).limit(1);
    expect(data![0].message).toBe('Boom # for [email]');
    expect(data![0].sender).toMatch(/^[0-9a-f]{32}$/);
  });

  test('the table is closed to the public key', async () => {
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect((await anon.from('page_errors').select('id')).data ?? []).toEqual([]);
    expect((await anon.from('page_errors').insert({ kind: 'error', message: 'x' })).error).not.toBeNull();
  });
});
