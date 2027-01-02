// The client-notice projection (#2123): the kernel reads the notices already approved or skipped
// on the first screen, so it lives here rather than in client.ts with the tracking view, delay
// notices and weekly summary that only their screens show. client.ts re-exports it unchanged.
import type { FamilyId } from './eventfamily';

export type NoticeEvent =
  | { type: 'CLIENT_NOTICE_APPROVED'; clientId: string; kind: 'delay' | 'weekly'; subject: string; body: string; driftH?: number; periodFrom?: number; periodTo?: number; by: 'claude' | 'rules' }
  | { type: 'CLIENT_NOTICE_SKIPPED'; clientId: string; driftH: number; note?: string };

/** Security-pack family of each NoticeEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const NOTICE_EVENT_FAMILY: Record<NoticeEvent['type'], FamilyId> = {
  CLIENT_NOTICE_APPROVED: 'exceptions',
  CLIENT_NOTICE_SKIPPED: 'exceptions',
};

export interface NoticeRecord {
  shipmentId: string;
  clientId: string;
  kind: 'delay' | 'weekly' | 'skipped';
  at: number;
  actor: string;
  driftH?: number;
  subject?: string;
  body?: string;
  periodFrom?: number;
  periodTo?: number;
  note?: string;
}
export function projectNotices(events: { type: string; recordedAt: number; actor: string }[]): NoticeRecord[] {
  const out: NoticeRecord[] = [];
  for (const e0 of events) {
    const e = e0 as typeof e0 & Record<string, any>;
    if (e.type === 'CLIENT_NOTICE_APPROVED') out.push({ shipmentId: e.shipmentId, clientId: e.clientId, kind: e.kind, at: e.recordedAt, actor: e.actor, driftH: e.driftH, subject: e.subject, body: e.body, periodFrom: e.periodFrom, periodTo: e.periodTo });
    else if (e.type === 'CLIENT_NOTICE_SKIPPED') out.push({ shipmentId: e.shipmentId, clientId: e.clientId, kind: 'skipped', at: e.recordedAt, actor: e.actor, driftH: e.driftH, note: e.note });
  }
  return out.sort((a, b) => b.at - a.at);
}
