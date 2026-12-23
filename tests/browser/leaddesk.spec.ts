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
