// AI off for a client (#487): an admin's CLIENT_AI_SET switches AI off for one client or every client, and the guard
// in kernel/ai.ts then holds back every call to Claude that carries that client's data, so the screens use their
// rule-based answers (rule 3). Claude is a stand-in here that counts calls: a held-back call never reaches it.
import { ok, done } from './_ok';
import { AiError, createClaudeDoc, imagesAvailable, sampleJson, setAiBlock, setSampleProvider } from '../../src/kernel/ai';
import { reportSummary } from '../../src/kernel/aitasks';
import { ALL_CLIENTS, NO_BLOCK, aiBlock, aiOffFor, clientAiErrors, heldBack, projectAiSettings } from '../../src/kernel/aipolicy';
import { allows, roleFor } from '../../src/kernel/roles';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

(globalThis as { window?: unknown }).window ??= {};

let n = 0;
const ev = (o: Record<string, unknown>, at: number, actor = 'u-admin') =>
  ({
    id: `e${at}`,
    aggregateId: '_ai:x',
    shipmentId: '_ai',
    occurredAt: at,
    recordedAt: at,
    source: 'manual',
    actor,
    ...o,
  }) as unknown as KernelEvent;
const set = (clientId: string, ai: boolean, at: number, actor?: string) => ev({ type: 'CLIENT_AI_SET', clientId, ai }, at, actor);
const ship = (id: string, clientId: string, ref: string, refs: Record<string, string> = {}) => ({ id, plan: { clientId, ref, refs } }) as unknown as ShipmentState;
const CLIENTS: Record<string, { name: string; short: string; gstin?: string }> = {
  VEL: { name: 'Velo Auto Parts', short: 'Velo', gstin: '27AAACV1234A1Z5' },
  KES: { name: 'Kestrel Home Appliances', short: 'Kestrel' },
};
const code = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return 'none';
  } catch (e) {
    return e instanceof AiError ? e.code : `other: ${String(e)}`;
  }
};

async function main() {
  // ---------- the setting ----------
  ok('only an admin may switch AI off or on for a client', roleFor('CLIENT_AI_SET') === 'admin' && !allows('contributor', 'CLIENT_AI_SET') && allows('admin', 'CLIENT_AI_SET'));
  ok(
    'a setting needs a client and on or off',
    clientAiErrors({ ai: false }).length === 1 && clientAiErrors({ clientId: 'VEL' }).length === 1 && !clientAiErrors({ clientId: 'VEL', ai: false }).length,
  );
  let s = projectAiSettings([set('VEL', false, 1)]);
  ok('switching a client off is projected', aiOffFor(s, 'VEL') && !aiOffFor(s, 'KES') && !s.allOff);
  s = projectAiSettings([set('VEL', false, 1), set('VEL', true, 2)]);
  ok('the latest setting for a client wins', !aiOffFor(s, 'VEL') && s.log.length === 2);
  s = projectAiSettings([set(ALL_CLIENTS, false, 1)]);
  ok('switching every client off covers any client', s.allOff && aiOffFor(s, 'KES') && aiOffFor(s, 'ANY'));
  s = projectAiSettings([set(ALL_CLIENTS, false, 1), set('VEL', true, 2)]);
  ok('a client switched on stays off while every client is off', aiOffFor(s, 'VEL'));
  const team = [ev({ type: 'TEAM_MEMBER_SET', userId: 'u-admin', role: 'admin' }, 0, 'system'), ev({ type: 'TEAM_MEMBER_SET', userId: 'u-con', role: 'contributor' }, 0, 'system')];
  s = projectAiSettings([...team, set('VEL', false, 1, 'u-con'), set('VEL', true, 2, 'u-con')]);
  ok('where the log names the team, switching AI back on needs an admin on record', aiOffFor(s, 'VEL') && s.refused.length === 1);
  s = projectAiSettings([...team, set('VEL', false, 1, 'u-con'), set('VEL', true, 3, 'u-admin')]);
  ok('an admin on record can switch it back on', !aiOffFor(s, 'VEL'));
  ok('a malformed setting is ignored', !aiOffFor(projectAiSettings([ev({ type: 'CLIENT_AI_SET', clientId: 'VEL' }, 1)]), 'VEL'));

  // ---------- what marks a client's data ----------
  s = projectAiSettings([set('VEL', false, 1)]);
  const ships = [ship('s-vel-1', 'VEL', 'VEL-0042', { container: 'MSKU1234567', po: 'PO9' }), ship('s-kes-1', 'KES', 'KES-0007')];
  const b = aiBlock(s, ships, (id) => CLIENTS[id]);
  const marks = b.clients[0]?.markers ?? [];
  ok(
    'the client’s id, names, GSTIN and shipment references mark its data',
    ['VEL', 'Velo Auto Parts', 'Velo', '27AAACV1234A1Z5', 's-vel-1', 'VEL-0042', 'MSKU1234567'].every((m) => marks.includes(m)),
    marks.join(', '),
  );
  ok('a reference shorter than 5 characters is not a marker', !marks.includes('PO9'));
  ok('another client’s references are not markers', !marks.includes('KES-0007'));
  ok('a prompt naming the client is held back', heldBack(b, 'Delay for velo auto parts on lane X')?.clientId === 'VEL');
  ok('a prompt with one of its container numbers is held back', heldBack(b, 'Container MSKU1234567 departed')?.clientId === 'VEL');
  ok('a word that merely contains the name is not', heldBack(b, 'We develop a report for Kestrel') === null);
  ok('a bare id matches only in capitals', heldBack(b, 'the vel of it') === null && heldBack(b, 'client VEL') !== null);
  ok('images are held back while any client has AI off', heldBack(b, '', true) !== null);
  ok('nothing is held back with no client off', heldBack(NO_BLOCK, 'Velo Auto Parts VEL') === null && aiBlock(projectAiSettings([]), ships, (id) => CLIENTS[id]).clients.length === 0);

  // ---------- the guard in front of Claude ----------
  const stand = Object.assign(
    async () => {
      n++;
      return { text: 'Claude text' };
    },
    {
      json: async () => {
        n++;
        return { ok: true };
      },
      limits: async () => ({ images: true }),
    },
  );
  setSampleProvider(async () => stand);
  setAiBlock(b);
  n = 0;
  ok('a JSON call carrying the client’s data fails with "client_ai_off"', (await code(() => sampleJson('Summarise shipment VEL-0042'))) === 'client_ai_off');
  ok('a text call carrying the client’s data fails the same way', (await code(() => reportSummary('Monthly report for Velo Auto Parts'))) === 'client_ai_off');
  ok('an image call fails while any client has AI off', (await code(() => sampleJson('read this', { images: [new Blob(['x'])] }))) === 'client_ai_off');
  ok('a Claude Doc with the client’s data is not created', (await code(() => createClaudeDoc('Report', 'Velo Auto Parts: 3 late'))) === 'client_ai_off');
  ok('none of those calls reached Claude', n === 0, String(n));
  ok('image reading is not offered while any client has AI off', (await imagesAvailable()) === false);
  ok('a call about another client still goes to Claude', (await code(() => sampleJson('Summarise shipment KES-0007'))) === 'none' && n === 1);
  try {
    await sampleJson('Velo Auto Parts');
  } catch (e) {
    ok('the message says the rule-based answer is used and nothing was sent', e instanceof AiError && /rule-based answer/.test(e.message) && /Nothing was sent/.test(e.message));
  }

  setAiBlock(aiBlock(projectAiSettings([set(ALL_CLIENTS, false, 1)]), ships, (id) => CLIENTS[id]));
  n = 0;
  ok(
    'with every client off, any call fails with "client_ai_off"',
    (await code(() => sampleJson('anything at all'))) === 'client_ai_off' && (await code(() => reportSummary('facts'))) === 'client_ai_off' && n === 0,
  );

  setAiBlock(NO_BLOCK);
  ok('with AI back on, calls reach Claude again', (await code(() => sampleJson('Velo Auto Parts'))) === 'none' && n === 1);
  ok('and images are offered again', (await imagesAvailable()) === true);
  setSampleProvider(null);
  done();
}
await main();
