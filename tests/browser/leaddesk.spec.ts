// The Tower lead on Exceptions (#1182), over its practice case: silent in shadow mode, and once it may propose, a stale
// status, a false delay and a real one each get the right card, with what needs judgement first.
import { test, expect, type App } from './fixtures';
import { leadThree } from '../../src/kernel/lessons/leadcases';

const KEY = 'fourpl-os-local-v1';
function docs(mode?: 'propose') {
  const now = Date.now();
  const c = leadThree({ learner: 'u', lessonId: 'l', attempt: 1, now });
  const d: Record<string, unknown> = { 'events/case': { kind: 'batch', source: 'sim', label: 'Practice case', events: c.events } };
  if (mode) d['events/mode'] = { kind: 'event', event: { id: 'mode', aggregateId: '_agents', shipmentId: '_agents', occurredAt: now - 1000, recordedAt: now - 1000, source: 'manual', actor: 'an-admin', type: 'AGENT_MODE_SET', duty: 'lead.exceptions', mode } };
  return { d, f: c.facts };
}
async function start(app: App, mode?: 'propose') {
  const { d, f } = docs(mode);
  await app.page.addInitScript(([key, v]) => {
    localStorage.setItem('fourpl.autoSim', '0');
    if (!localStorage.getItem(key)) localStorage.setItem(key, v);
  }, [KEY, JSON.stringify(d)] as const);
  await app.open('exceptions');
  await expect(app.page.getByRole('listbox', { name: 'Exceptions' })).toBeVisible();
  return f;
}

test('in shadow mode it shows no answer', async ({ app }) => {
  await start(app);
  const { page } = app;
  const line = page.getByTestId('lead-line');
  await expect(line).toContainText('In shadow mode');
  await line.getByRole('button', { name: 'Look now' }).click();
  await expect(line.getByRole('status')).toHaveText('Looked.');
  await expect(page.getByTestId('lead-card')).toHaveCount(0);
  await expect(page.getByText(/Needs judgement|Proposal ready/)).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('once it may propose, the three kinds are told apart and a person decides', async ({ app }) => {
  const f = await start(app, 'propose');
  const { page } = app;
  const line = page.getByTestId('lead-line');
  await line.getByRole('button', { name: 'Look now' }).click();
  await expect(line).toContainText('your judgement');
  const rows = page.getByRole('listbox', { name: 'Exceptions' }).getByRole('option');
  await expect(rows.first()).toContainText('Needs judgement');
  await expect(rows.first()).toContainText(String(f.realRef));
  const card = page.getByTestId('lead-card');
  const open = (ref: unknown, title: RegExp) => rows.filter({ hasText: String(ref) }).filter({ hasText: title }).getByRole('button').click();

  // the other exceptions on the false delay's shipment wait on it, last in the queue
  await expect(rows.last()).toContainText(String(f.heldRef));
  await rows.last().getByRole('button').click();
  await expect(page.locator('[data-exception]')).toContainText('may settle this one too');

  // the real delay: a brief for a person, who takes it
  await open(f.realRef, /Delivery running/);
  await expect(card).toContainText('Likely cause');
  await expect(card).toContainText('To decide');
  await card.getByRole('button', { name: 'Take it' }).click();
  await expect(card).toContainText('Taken by a person');

  // the stale status: a message to the carrier, drafted and not sent
  await open(f.staleRef, /No update from truck/);
  await expect(card).toContainText('Nothing is sent until a person approves it');
  await card.getByRole('button', { name: 'Draft the message' }).click();
  await expect(card).toContainText('Chase drafted');

  // the false delay: cleared on the broker's record, and it says why
  await open(f.heldRef, /In customs/);
  await expect(card).toContainText('simulated broker');
  await card.getByRole('button', { name: 'Clear it' }).click();
  await expect(rows.filter({ hasText: String(f.heldRef) }).filter({ hasText: 'In customs' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Resolved & cleared/ }).click();
  await expect(rows.filter({ hasText: String(f.heldRef) }).first()).toBeVisible();
  await expect(page.locator('[data-exception]')).toContainText('False alarm.');
  expect(app.errors).toEqual([]);
});

test('late deliveries that lost time at the same step are one brief, with every shipment listed', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  const H = 3600_000;
  const ship = (id: string, ago: number) => {
    const base = (at: number) => ({ aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, source: 'sim', actor: 'sim' });
    const ms = (code: string, h: number, locationId: string) => ({ code, plannedAt: now + h * H, locationId });
    const legs = [{ seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'INNSA', to: 'NLRTM', details: {}, milestones: [ms('DEPARTED', -ago - 60, 'INNSA'), ms('ARRIVED', 400, 'NLRTM'), ms('DELIVERED', 460, 'NLRTM')] }];
    return [
      { ...base(now - 900 * H), id: `${id}-c`, type: 'SHIPMENT_CREATED', plan: { ref: `REF-${id}`, clientId: 'KES', origin: 'INNSA', destination: 'NLRTM', incoterm: 'DAP', refs: {}, legs, weightKg: 1000, pieces: 10 } },
      { ...base(now - ago * H), id: `${id}-d`, type: 'MILESTONE', classifier: 'ACT', code: 'DEPARTED', legSeq: 1, at: now - ago * H, locationId: 'INNSA' },
    ];
  };
  const mode = { id: 'mode', aggregateId: '_agents', shipmentId: '_agents', occurredAt: now, recordedAt: now, source: 'manual', actor: 'an-admin', type: 'AGENT_MODE_SET', duty: 'lead.exceptions', mode: 'propose' };
  const d = { 'events/a': { kind: 'batch', source: 'sim', label: 'three', events: [...ship('A', 10), ...ship('B', 20), ...ship('C', 30)] }, 'events/m': { kind: 'event', event: mode } };
  await page.addInitScript(([key, v]) => {
    localStorage.setItem('fourpl.autoSim', '0');
    if (!localStorage.getItem(key)) localStorage.setItem(key, v);
  }, [KEY, JSON.stringify(d)] as const);
  await app.open('exceptions');
  await page.getByRole('button', { name: 'Look now' }).click();
  await expect(page.getByTestId('lead-line')).toContainText('1 brief needs your judgement (3 exceptions)');
  const rows = page.getByRole('listbox', { name: 'Exceptions' }).getByRole('option');
  await expect(rows).toHaveCount(3); // nothing leaves the list
  await expect(rows.first()).toContainText('read with 2 others');
  const card = page.getByTestId('lead-card');
  const listed = card.getByRole('list', { name: 'Exceptions in this brief' }).getByRole('listitem');
  await expect(listed).toHaveCount(3);
  await listed.filter({ hasText: 'REF-B' }).getByRole('button').click();
  await expect(page.locator('[data-exception="exc:B:ETA_DRIFT:0"]')).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await card.getByRole('button', { name: 'Take all 3' }).click();
  await expect(card).toContainText('Taken by a person');
  await page.getByRole('button', { name: /^Mine 3/ }).click();
  await expect(rows).toHaveCount(3);
  expect(app.errors).toEqual([]);
});
