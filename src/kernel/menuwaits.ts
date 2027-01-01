// What waits for a person in the apps the team's menu leaves out (#1406). Hiding an app must never hide a decision, so
// Home lists these whatever path is open. Three sources, none counted a second way: the counts Home already makes
// (NEEDS in paths.ts), the Processes hub's stages with a decision waiting (exechome.ts), and the few queues neither
// of them has, each read from its own module's state.
import { NEEDS, type AppId, type NeedId } from './paths';
import type { DecisionWaiting } from './exechome';
import { noticesDue, type NoticeRecord } from './client';
import { projectGoodsReturns } from './returns';
import { projectBrandReturns } from './brandreturns';
import { projectOutreach } from './outreach';
import type { ClientInvoiceState } from './billing';
import type { KernelEvent, ShipmentState } from './types';

export interface HiddenWait {
  key: string;
  label: string;
  n: number;
  app: AppId;
  tab?: string;
  /** what to press after the app opens, as the Processes hub does */
  click?: string[];
}

/** Hub stages that count what a line of NEEDS already counts. */
const SAME_AS_NEED = new Set(['control-tower:detect', 'control-tower:plan', 'freight-audit:receive', 'procure-to-pay:audit', 'order-to-cash:bill', 'order-to-delivery:book']);

export interface WaitFacts {
  now: number;
  events: KernelEvent[];
  shipments: ShipmentState[];
  notices: NoticeRecord[];
  clientInvoices: ClientInvoiceState[];
}
/** The queues that neither NEEDS nor the Processes hub counts. */
export function otherQueues(x: WaitFacts): HiddenWait[] {
  const clients = [...new Set(x.shipments.map((s) => s.plan.clientId))];
  const asked = (rs: Iterable<{ status: string }>) => [...rs].filter((r) => r.status === 'requested').length;
  return [
    { key: 'notices', label: 'Delay notices to approve', app: 'clients', tab: 'notices', n: clients.reduce((a, c) => a + noticesDue(x.shipments, c, x.notices).length, 0) },
    { key: 'credits', label: 'Client credit notes to approve', app: 'audit', tab: 'billing', n: x.clientInvoices.reduce((a, i) => a + i.credits.filter((c) => c.status === 'draft').length, 0) },
    { key: 'returns', label: 'Returns to authorise', app: 'orders', tab: 'returns', n: asked(projectGoodsReturns(x.events, x.now).returns) },
    { key: 'brandreturns', label: 'Brand returns to book', app: 'orders', tab: 'brandreturns', n: asked(projectBrandReturns(x.events).returns) },
    { key: 'outreach', label: 'Messages to carriers to approve', app: 'intake', tab: 'email', n: [...projectOutreach(x.events).chases.values()].filter((c) => c.status === 'drafted').length },
  ];
}

export type HiddenWaitQueue = 'several' | 'one' | 'all';
/**
 * The waiting queues in one queue (#2100), by the same count each line states: several waiting
 * (more than one in that queue) or one waiting. The two partition the list.
 */
export function filterHiddenWaits<T extends { n: number }>(waits: readonly T[], queue: HiddenWaitQueue): T[] {
  if (queue === 'all') return [...waits];
  return waits.filter((w) => (queue === 'several' ? w.n > 1 : w.n === 1));
}

/** Everything waiting in a hidden app, most first. */
export function hiddenWaits(hidden: readonly AppId[], needs: Record<NeedId, number>, stages: readonly DecisionWaiting[], other: readonly HiddenWait[]): HiddenWait[] {
  const off = (a: string) => (hidden as readonly string[]).includes(a);
  return [
    ...(Object.keys(NEEDS) as NeedId[]).map((id) => ({ key: id, label: NEEDS[id].label, app: NEEDS[id].app, tab: NEEDS[id].tab, n: needs[id] })),
    ...stages.filter((s) => !SAME_AS_NEED.has(`${s.processId}:${s.stageId}`)).map((s) => ({ key: `${s.processId}:${s.stageId}`, label: `${s.process}: ${s.stage[0].toLowerCase()}${s.stage.slice(1)}`, app: s.route as AppId, click: s.click, n: s.waiting })),
    ...other,
  ]
    .filter((w) => w.n > 0 && off(w.app))
    .sort((a, b) => b.n - a.n);
}
