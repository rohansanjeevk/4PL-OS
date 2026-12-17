// The daily briefing (#185): what changed since the person last read it, what waits on a decision today, and
// what the OS did on its own, written for the person's role.
//
// Pure, no events of its own. Every figure is counted from the log and the projected state the screens already
// use (exceptions, shipments, plans, invoices, claims, notices), and every item names the screen it came from,
// so a figure in the briefing can always be opened where it lives. The prose is written by rules here; Claude
// may rewrite it (kernel/ai.ts `briefingProse`), and a rewrite that brings in a number the facts do not hold is
// refused (`newNumbers`).
import type { ExceptionState, KernelEvent, ShipmentState } from './types';
import { onTime } from './analytics';
import { shipSla } from './sla';
import { dueAt } from './work';
import { noticesDue, type NoticeRecord } from './client';

const H = 36e5;

export type BriefRole = 'ops' | 'account' | 'admin';
export const BRIEF_ROLE_LABEL: Record<BriefRole, string> = { ops: 'Operations', account: 'Account manager', admin: 'Admin' };

/** The screens a briefing item can open (the shell's routes, kept as strings so the kernel does not import the UI). */
export type BriefRoute = 'exceptions' | 'shipments' | 'mywork' | 'ops' | 'intake' | 'orders' | 'audit' | 'clients' | 'radar' | 'analytics';

export interface BriefItem {
  key: string;
  /** the figure */
  n: number;
  /** what it counts, in plain words, read after the figure ("exceptions opened") */
  label: string;
  /** the screen to open, and where on it */
  route: BriefRoute;
  where: string;
  /** shipments to filter the list to, when the route is the shipment list */
  ids?: string[];
  tone?: 'warn' | 'ok';
}

export interface Briefing {
  role: BriefRole;
  from: number;
  to: number;
  changed: BriefItem[];
  decide: BriefItem[];
  alone: BriefItem[];
}

export interface BriefInput {
  role: BriefRole;
  from: number;
  now: number;
  me: string;
  events: KernelEvent[];
  shipments: Iterable<ShipmentState>;
  exceptions: ExceptionState[];
  plans: { createdAt: number; decided?: unknown }[];
  staging: { status: string }[];
  tendersSent: number;
  handoversUnread: number;
  notices: NoticeRecord[];
  carrierInvoices: { status: string }[];
  clientInvoices: { status: string; credits: { status: string }[] }[];
  claims: { status: string }[];
  rfqsOpen: number;
}

/** Where the "since" of a briefing starts: the person's last reading if it was between 2 hours and 3 days ago, else 16 hours back. */
export function briefingFrom(now: number, lastRead: number | null | undefined): { from: number; sinceLastRead: boolean } {
  if (lastRead && now - lastRead >= 2 * H && now - lastRead <= 72 * H) return { from: lastRead, sinceLastRead: true };
  return { from: now - 16 * H, sinceLastRead: false };
}

/** The role a person's briefing opens on: admins get the admin briefing, everyone else the operations one. */
export const defaultBriefRole = (role: 'viewer' | 'contributor' | 'admin'): BriefRole => (role === 'admin' ? 'admin' : 'ops');

const live = (x: ExceptionState) => x.state === 'open' || x.state === 'acknowledged';
const isLateNow = (s: ShipmentState) => !s.actualDelivery && s.driftH > shipSla(s).etaDriftH;
const inWin = (t: number | undefined, from: number, to: number) => t !== undefined && t > from && t <= to;

export function buildBriefing(i: BriefInput): Briefing {
  const { from, now: to } = i;
  const ships = [...i.shipments];
  const exc = i.exceptions;
  const at = (key: string, n: number, label: string, route: BriefRoute, where: string, extra: Partial<BriefItem> = {}): BriefItem => ({ key, n, label, route, where, ...extra });

  // ---- what changed in the window
  const opened = exc.filter((x) => x.state !== 'cleared' && inWin(x.openedAt, from, to));
  const openedHot = opened.filter((x) => x.severity === 'critical' || x.severity === 'high');
  const resolved = exc.filter((x) => x.state === 'resolved' && inWin(x.resolvedAt, from, to));
  const delivered = ships.filter((s) => inWin(s.actualDelivery, from, to));
  const deliveredLate = delivered.filter((s) => !onTime(s));
  const created = ships.filter((s) => inWin(s.createdAt, from, to));
  const estimates = new Set(i.events.filter((e) => e.type === 'MILESTONE' && e.classifier === 'EST' && inWin(e.recordedAt, from, to)).map((e) => e.shipmentId));
  const changed: BriefItem[] = [
    at('excOpened', opened.length, opened.length === 1 ? 'exception opened' : 'exceptions opened', 'exceptions', 'Exceptions', openedHot.length ? { tone: 'warn' } : {}),
    at('excOpenedHot', openedHot.length, 'of them high or critical', 'exceptions', 'Exceptions', { tone: 'warn' }),
    at('excResolved', resolved.length, resolved.length === 1 ? 'exception resolved' : 'exceptions resolved', 'exceptions', 'Exceptions', { tone: 'ok' }),
    at('delivered', delivered.length, delivered.length === 1 ? 'shipment delivered' : 'shipments delivered', 'shipments', 'Shipments', { ids: delivered.map((s) => s.id) }),
    at('deliveredLate', deliveredLate.length, 'of them late', 'shipments', 'Shipments', { ids: deliveredLate.map((s) => s.id), tone: 'warn' }),
    at('created', created.length, created.length === 1 ? 'new shipment booked' : 'new shipments booked', 'shipments', 'Shipments', { ids: created.map((s) => s.id) }),
    at('estimates', estimates.size, estimates.size === 1 ? 'shipment with a new arrival estimate' : 'shipments with a new arrival estimate', 'shipments', 'Shipments', { ids: [...estimates] }),
  ].filter((x) => x.n > 0);

  // ---- what waits on a decision today, for the role
  const open = exc.filter(live);
  const mine = open.filter((x) => x.assignee === i.me);
  const unowned = open.filter((x) => !x.assignee);
  const pastClock = [...mine, ...unowned].filter((x) => dueAt(x) < to);
  const dueToday = [...mine, ...unowned].filter((x) => dueAt(x) >= to && dueAt(x) < to + 24 * H);
  const plansWaiting = i.plans.filter((p) => !p.decided && to - p.createdAt < 72 * H).length;
  const intake = i.staging.filter((x) => x.status === 'pending').length;
  const lateNow = ships.filter(isLateNow);
  const lateClients = new Set(lateNow.map((s) => s.plan.clientId)).size;
  const clientIds = [...new Set(ships.map((s) => s.plan.clientId))];
  const notices = clientIds.reduce((a, c) => a + noticesDue(ships, c, i.notices).length, 0);
  const claimsOpen = i.claims.filter((c) => c.status === 'Open' || c.status === 'Notice given' || c.status === 'Filed').length;
  const carrierInv = i.carrierInvoices.filter((x) => x.status === 'Review' || x.status === 'Disputed').length;
  const clientInv = i.clientInvoices.filter((x) => x.status === 'draft').length;
  const credits = i.clientInvoices.reduce((a, x) => a + x.credits.filter((c) => c.status === 'draft').length, 0);

  const pastItem = at('pastClock', pastClock.length, pastClock.length === 1 ? 'exception past its clock, yours or unowned' : 'exceptions past their clock, yours or unowned', 'mywork', 'My work', { tone: 'warn' });
  const dueItem = at('dueToday', dueToday.length, dueToday.length === 1 ? 'exception due within 24 hours, yours or unowned' : 'exceptions due within 24 hours, yours or unowned', 'mywork', 'My work');
  const plansItem = at('plansWaiting', plansWaiting, plansWaiting === 1 ? 'ops room plan waiting for approval' : 'ops room plans waiting for approval', 'ops', 'Ops room');
  const lateItem = at('lateNow', lateNow.length, `${lateNow.length === 1 ? 'shipment' : 'shipments'} running late, for ${lateClients} ${lateClients === 1 ? 'client' : 'clients'}`, 'shipments', 'Shipments', { ids: lateNow.map((s) => s.id), tone: 'warn' });
  const byRole: Record<BriefRole, BriefItem[]> = {
    ops: [
      pastItem,
      dueItem,
      plansItem,
      at('intake', intake, intake === 1 ? 'intake item waiting to be checked' : 'intake items waiting to be checked', 'intake', 'Intake'),
      at('tenders', i.tendersSent, i.tendersSent === 1 ? 'tender sent and waiting for the carrier' : 'tenders sent and waiting for the carrier', 'orders', 'Orders'),
      at('handovers', i.handoversUnread, i.handoversUnread === 1 ? 'shift handover not yet read' : 'shift handovers not yet read', 'mywork', 'My work'),
    ],
    account: [
      at('notices', notices, notices === 1 ? 'client delay update to approve or skip' : 'client delay updates to approve or skip', 'clients', 'Client updates', notices ? { tone: 'warn' } : {}),
      lateItem,
      at('claims', claimsOpen, claimsOpen === 1 ? 'claim open with a next step' : 'claims open with a next step', 'audit', 'Audit, Claims'),
      at('clientInvoices', clientInv, clientInv === 1 ? 'client invoice in draft' : 'client invoices in draft', 'audit', 'Audit, Billing'),
    ],
    admin: [
      at('clientInvoices', clientInv, clientInv === 1 ? 'client invoice waiting for approval' : 'client invoices waiting for approval', 'audit', 'Audit, Billing'),
      at('credits', credits, credits === 1 ? 'credit note waiting for approval' : 'credit notes waiting for approval', 'audit', 'Audit, Billing'),
      at('carrierInvoices', carrierInv, carrierInv === 1 ? 'carrier invoice to review or settle' : 'carrier invoices to review or settle', 'audit', 'Audit, Invoices'),
      at('rfqs', i.rfqsOpen, i.rfqsOpen === 1 ? 'lane tender open for an award' : 'lane tenders open for an award', 'analytics', 'Analytics, Tenders'),
      plansItem,
      pastItem,
    ],
  };
  const decide = byRole[i.role].filter((x) => x.n > 0);

  // ---- what the OS did on its own in the window (system writes, not the simulator and not a person)
  const sys = i.events.filter((e) => e.actor === 'system' && inWin(e.recordedAt, from, to));
  const count = (t: string) => sys.filter((e) => e.type === t).length;
  const autoPlans = i.events.filter((e) => e.type === 'OPS_PLAN_DECIDED' && (e as { auto?: boolean }).auto && inWin(e.recordedAt, from, to)).length;
  const radar = count('RADAR_RAISED');
  const booked = count('LOAD_BOOKED');
  const tendered = count('TENDER_SENT');
  const reviews = count('OPS_REVIEWED');
  const named = new Set(['RADAR_RAISED', 'LOAD_BOOKED', 'TENDER_SENT', 'OPS_REVIEWED', 'OPS_PLAN_DECIDED']);
  const other = sys.filter((e) => !named.has(e.type)).length;
  const alone: BriefItem[] = [
    at('radar', radar, radar === 1 ? 'early warning raised by the radar' : 'early warnings raised by the radar', 'radar', 'Radar'),
    at('autoPlans', autoPlans, autoPlans === 1 ? 'ops room plan applied within its limits' : 'ops room plans applied within their limits', 'ops', 'Ops room'),
    at('booked', booked, booked === 1 ? 'load booked on autopilot' : 'loads booked on autopilot', 'orders', 'Orders'),
    at('tendered', tendered, tendered === 1 ? 'tender sent on autopilot' : 'tenders sent on autopilot', 'orders', 'Orders'),
    at('reviews', reviews, reviews === 1 ? 'review of a decided plan recorded' : 'reviews of decided plans recorded', 'ops', 'Ops room'),
    at('otherSystem', other, other === 1 ? 'other automatic step' : 'other automatic steps', 'analytics', 'Analytics'),
  ].filter((x) => x.n > 0);

  return { role: i.role, from, to, changed, decide, alone };
}

const fig = (x: BriefItem) => `${x.n} ${x.label}`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const get = (b: Briefing, k: string) => [...b.changed, ...b.decide, ...b.alone].find((x) => x.key === k);

/** The briefing in a few sentences, written by rules from the items alone. `since` is how the window is named ("since 9:10 pm yesterday"). */
export function briefingByRules(b: Briefing, since: string, simulated: boolean): string {
  const out: string[] = [];
  const ch: string[] = [];
  const o = get(b, 'excOpened'),
    hot = get(b, 'excOpenedHot'),
    r = get(b, 'excResolved'),
    d = get(b, 'delivered'),
    dl = get(b, 'deliveredLate'),
    c = get(b, 'created');
  if (o) ch.push(`${fig(o)}${hot ? ` (${hot.n} high or critical)` : ''}`);
  if (r) ch.push(fig(r));
  if (d) ch.push(`${fig(d)}${dl ? ` (${dl.n} late)` : ''}`);
  if (c) ch.push(fig(c));
  out.push(ch.length ? `${since[0].toUpperCase()}${since.slice(1)}: ${list(ch)}.` : `Nothing changed ${since}.`);
  if (b.decide.length) {
    const n = b.decide.length;
    out.push(`${n === 1 ? 'One thing waits' : `${n} things wait`} on a decision today: ${list(b.decide.slice(0, 4).map(fig))}${n > 4 ? `, and ${n - 4} more below` : ''}.`);
  } else out.push('Nothing waits on a decision today.');
  if (b.alone.length) out.push(`On its own, the OS logged ${list(b.alone.slice(0, 3).map(fig))}.`);
  if (simulated) out.push('These figures come from the sandbox and are simulated.');
  return out.join(' ');
}

/** The facts handed to Claude: every figure with what it counts, nothing else. */
export function briefingFacts(b: Briefing, since: string, simulated: boolean): string {
  const sec = (title: string, xs: BriefItem[]) => `${title}:\n${xs.length ? xs.map((x) => `- ${fig(x)} (screen: ${x.where})`).join('\n') : '- none'}`;
  return [
    `Briefing for: ${BRIEF_ROLE_LABEL[b.role]}`,
    `Period: ${since}`,
    simulated ? 'Data: sandbox, simulated figures (say so).' : 'Data: live workspace.',
    sec('What changed', b.changed),
    sec('Waiting on a decision today', b.decide),
    sec('Done by the OS on its own', b.alone),
  ].join('\n\n');
}

/** Numbers in a rewrite that the facts do not contain. A rewrite with any is refused and the rule-written text is shown. */
export function newNumbers(facts: string, rewrite: string): string[] {
  const have = new Set(facts.match(/\d+(?:\.\d+)?/g) ?? []);
  return [...new Set(rewrite.match(/\d+(?:\.\d+)?/g) ?? [])].filter((n) => !have.has(n));
}
