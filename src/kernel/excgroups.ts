// Grouping exceptions for the list (#510). One radar warning raises one exception per shipment it
// touches — deliberately: each keeps its own owner, SLA clock, playbook and client, and counts on its
// own everywhere figures are defined. Only the list (and the open-count badge) fold the exceptions one
// incident raised into a single row. Pure: the caller passes the already-filtered, already-sorted rows,
// and a group takes the place of its first member, so the nearest SLA clock still leads.
import type { ExceptionState, Severity } from './types';
import { slaDue } from './rules';

export interface ExceptionGroup {
  incidentId: string;
  /** the warning itself, without the per-shipment prefix radarHits puts on each exception's title */
  title: string;
  members: ExceptionState[];
  /** distinct shipments covered (one exception per shipment today, but the label says shipments) */
  shipments: number;
  /** the worst severity among the members */
  severity: Severity;
  /** the member whose SLA clock runs out first; its clock is the one the group row shows */
  nearest: ExceptionState;
  /** when the first of these exceptions opened */
  openedAt: number;
  /** members nobody has acknowledged yet */
  unacked: number;
}

export type ExceptionRow = { kind: 'single'; x: ExceptionState } | { kind: 'group'; group: ExceptionGroup };

const SEV_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const PREFIXES = ['Carrier risk: ', 'Heading into trouble: '];

const warningTitle = (title: string) => {
  for (const p of PREFIXES) if (title.startsWith(p)) return title.slice(p.length);
  return title;
};

/** Fold exceptions raised by the same radar incident into one group row. Exceptions with no incident,
 *  and incidents touching a single exception in this list, stay single rows exactly as before. */
export function groupExceptions(rows: ExceptionState[]): ExceptionRow[] {
  const byIncident = new Map<string, ExceptionState[]>();
  for (const x of rows) if (x.incidentId) byIncident.set(x.incidentId, [...(byIncident.get(x.incidentId) ?? []), x]);
  const out: ExceptionRow[] = [];
  const placed = new Set<string>();
  for (const x of rows) {
    const members = x.incidentId ? byIncident.get(x.incidentId)! : null;
    if (!members || members.length < 2) {
      out.push({ kind: 'single', x });
      continue;
    }
    if (placed.has(x.incidentId!)) continue;
    placed.add(x.incidentId!);
    out.push({
      kind: 'group',
      group: {
        incidentId: x.incidentId!,
        title: warningTitle(members[0].title),
        members,
        shipments: new Set(members.map((m) => m.shipmentId)).size,
        severity: members.reduce((worst, m) => (SEV_RANK[m.severity] < SEV_RANK[worst] ? m.severity : worst), members[0].severity),
        nearest: members.reduce((a, m) => (slaDue(m) < slaDue(a) ? m : a), members[0]),
        openedAt: Math.min(...members.map((m) => m.openedAt)),
        unacked: members.filter((m) => m.state === 'open').length,
      },
    });
  }
  return out;
}

/** How many rows the list shows for these exceptions: one radar warning counts once (#510). */
export const groupedCount = (rows: ExceptionState[]) => groupExceptions(rows).length;
