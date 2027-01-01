// The stamp the database adds up for the limit all agents share (#1464): guardShared says what a document adds,
// stampShared puts it on one part of a split batch, and the database names the same steps taken alone as the kernel.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { sharedAt } from './_shared';
import { alone, guardShared, sharedSpent, stampShared } from '../../src/kernel/sharedlimit';
import { SPENDS } from '../../src/kernel/agents/registry';
import { fitDoc } from '../../src/kernel/compaction';
import type { KernelEvent } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 21, 6);
let serial = 0;
const ev = (type: string, body: object, actor = 'system') =>
  ({ id: `${type}_${serial++}`, aggregateId: 'x', shipmentId: `s${serial}`, type, occurredAt: NOW, recordedAt: NOW, source: 'manual', actor, ...body }) as unknown as KernelEvent;
const move = (inr: number, actor = 'system') => ev('MITIGATION', { kind: 'HOT_BOX', legSeq: 1, costInr: inr, planId: 'P' }, actor);

// ---------- what guardShared returns ----------
const log = [sharedAt(NOW, 1e6)];
const one = [move(700)];
const adds = guardShared(one, () => log, NOW, 'sandbox');
ok('a step taken alone returns what it adds to the day', adds > 0 && adds === sharedSpent([...log, ...one], NOW) - sharedSpent(log, NOW), `adds ${adds}`);
ok('what a person approved adds nothing', guardShared([move(700, 'ann')], () => log, NOW, 'sandbox') === 0);
ok('a document with no step taken alone adds nothing', guardShared([ev('NOTE_ADDED', { text: 'x' }, 'ann')], () => log, NOW, 'sandbox') === 0);
ok('a step already on record adds nothing again', guardShared(one, () => [...log, ...one], NOW, 'sandbox') === 0);

// ---------- the stamp ----------
const single = stampShared([{ path: 'events/a', data: { kind: 'event', event: move(5) } as Record<string, unknown> }], 5);
ok('a live document with a step taken alone carries what it adds', single[0].data.aloneInr === 5);
const note = stampShared([{ path: 'events/n', data: { kind: 'event', event: ev('NOTE_ADDED', {}, 'ann') } as Record<string, unknown> }], 0);
ok('a document with none carries no stamp', !('aloneInr' in note[0].data));
// a batch too big for one document: the amount goes on one part only, so it is counted once
const pad = 'x'.repeat(4000);
const big = { kind: 'batch', source: 'agent', label: 'x', events: [...Array.from({ length: 200 }, () => ev('NOTE_ADDED', { text: pad }, 'ann')), move(300), move(200), ...Array.from({ length: 200 }, () => ev('NOTE_ADDED', { text: pad }, 'ann'))] };
const parts = stampShared(fitDoc('events/live_big', big as unknown as Record<string, unknown>), 500);
const stamped = parts.filter((p) => 'aloneInr' in p.data);
ok('a big batch goes as several parts', parts.length > 1, `${parts.length} parts`);
ok('the whole amount is on one part, the others with a step say zero', stamped.reduce((a, p) => a + (p.data.aloneInr as number), 0) === 500 && stamped.filter((p) => p.data.aloneInr === 500).length === 1);
ok('every part with a step taken alone carries a stamp, so the database accepts it', parts.every((p) => !(p.data.events as KernelEvent[]).some(alone) || typeof p.data.aloneInr === 'number'));

// ---------- the database names the same steps ----------
const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20270101090000_shared_limit_check.sql'), 'utf8');
const fn = sql.slice(sql.indexOf('function public.alone_step'), sql.indexOf('$$;', sql.indexOf('function public.alone_step')));
ok('every spending type is a step taken alone in the database too', [...SPENDS].every((t) => fn.includes(`'${t}'`)), [...SPENDS].filter((t) => !fn.includes(`'${t}'`)).join(', '));
ok('and the agents’ own records of acting alone', ['AGENT_DONE', 'AGENT_BOOKING_MADE', 'OPS_ACTED_ALONE', 'OPS_PLAN_DECIDED'].every((t) => fn.includes(`'${t}'`)));
ok('the kernel counts the same steps', alone(move(1)) && !alone(move(1, 'ann')) && alone(ev('AGENT_DONE', { alone: true })) && alone(ev('OPS_ACTED_ALONE', { approved: ['m'] })) && !alone(ev('OPS_ACTED_ALONE', { approved: [] })) && alone(ev('OPS_PLAN_DECIDED', { auto: true, approved: ['m'] })));

done();
