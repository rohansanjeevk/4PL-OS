import type { ExceptionState, KernelEvent, Mode, Severity, ShipmentState } from './types';
import { CLIENT, LOC, MILESTONE_LABEL } from './ref';
import { exceptionHours, MODE_SLA, clientLateH, legSla, podHours, shipLaneOverride } from './sla';
import { H } from './ids';
import { active } from './config';
import { SENSOR_RULE, SENSOR_RULE_NAME, sensorHits, type SensorMetric } from './sensors';

// Rules engine. Each rule is versioned and pure: (shipment, now) -> hits.
// Exceptions are derived, so SLA breaches are always correct whenever anyone looks.
export interface RuleHit {
  legSeq: number;
  openedAt: number;
  severity: Severity;
  title: string;
  detail: string;
  /** the fact behind the rule was recorded anew then, so an answer given before it does not settle this (#1220) */
  since?: number;
  /** the radar incident behind this hit, when one warning raised it on several shipments (#510) */
  incidentId?: string;
}
export interface Rule {
  id: string;
  version: number;
  name: string;
  evaluate(s: ShipmentState, now: number): RuleHit[];
}

const fmtH = (h: number) => (Math.abs(h) >= 48 ? `${(h / 24).toFixed(1)} d` : `${Math.round(h)} h`);
const primaryMode = (s: ShipmentState): Mode =>
  s.modes.includes('ocean') ? 'ocean' : s.modes.includes('air') ? 'air' : s.modes.includes('road') ? 'road' : 'warehouse';

/** exceptions raised outside the fixed rule set: by self-written code and by the disruption radar */
export const DERIVED_RULES: { id: string; name: string }[] = [
  { id: 'RADAR', name: 'Radar early warning' },
  { id: 'EVOLVED', name: 'Self-written early warning' },
  { id: 'FREE_TIME', name: 'Container free time' },
  { id: 'DOC_MISMATCH', name: 'Document differs from the booking' },
  { id: 'PIECES_SHORT', name: 'Pieces missing at a hand-over' },
  { id: 'DAMAGE', name: 'Damage seen on a driver photo' },
  { id: 'SUPPLIER_RISK', name: 'Disruption at a supplier up the chain' },
];
export const ruleName = (id: string): string => RULES.find((r) => r.id === id)?.name ?? DERIVED_RULES.find((r) => r.id === id)?.name ?? id;

export const RULES: Rule[] = [
  {
    id: 'ETA_DRIFT',
    version: 1,
    name: 'Delivery ETA drift',
    evaluate(s) {
      if (s.actualDelivery) return [];
      const lim = clientLateH(s) ?? shipLaneOverride(s)?.etaDriftH ?? active().rules.etaDriftH[primaryMode(s)] ?? MODE_SLA[primaryMode(s)].etaDriftH;
      if (s.driftH <= lim) return [];
      const sev: Severity = s.driftH > lim * 6 ? 'critical' : s.driftH > lim * 3 ? 'high' : 'medium';
      return [
        {
          legSeq: 0,
          openedAt: s.lastEventAt,
          severity: sev,
          title: `Delivery running ${fmtH(s.driftH)} late`,
          detail: `Predicted delivery is ${fmtH(s.driftH)} behind plan (threshold ${fmtH(lim)} for ${primaryMode(s)}).`,
        },
      ];
    },
  },
  {
    id: 'MILESTONE_OVERDUE',
    version: 1,
    name: 'Planned milestone not reported',
    evaluate(s, now) {
      if (s.actualDelivery) return [];
      // index of the last reported milestone across all legs, counted without flattening (#1472)
      let lastAct = -1;
      let seen = 0;
      for (const l of s.legs) for (const m of l.milestones) { if (m.act != null) lastAct = seen; seen++; }
      seen = 0;
      for (const l of s.legs) {
        for (const m of l.milestones) {
          const at = seen++;
          if (m.act != null) continue;
          if (at < lastAct) continue; // a later milestone was reported: that's a data gap, not a delay
          const grace = legSla(l).milestoneGraceH * H;
          if (m.est != null && m.est > now) return [];
          if (now <= m.plannedAt + grace) return [];
          const lateH = (now - m.plannedAt) / H;
          return [
            {
              legSeq: l.seq,
              openedAt: m.plannedAt + grace,
              severity: lateH > (grace / H) * 4 ? 'high' : 'medium',
              title: `${MILESTONE_LABEL[m.code]} overdue at ${LOC[m.locationId]?.name ?? m.locationId}`,
              detail: `Planned ${new Date(m.plannedAt).toUTCString().slice(5, 22)} UTC, nothing reported for ${fmtH(lateH)}.`,
            },
          ];
        }
      }
      return [];
    },
  },
  {
    id: 'SILENT_LEG',
    version: 1,
    name: 'Road leg has gone silent',
    evaluate(s, now) {
      const l = s.legs.find((x) => x.seq === s.currentLeg);
      if (!l || l.mode !== 'road' || s.actualDelivery) return [];
      const dep = l.milestones.find((m) => m.code === 'DEPARTED' || m.code === 'PICKED_UP');
      const arr = l.milestones[l.milestones.length - 1];
      if (dep?.act == null || arr.act != null) return [];
      const lim = (MODE_SLA.road.silenceH ?? 6) * H;
      if (now - s.lastEventAt <= lim) return [];
      return [
        {
          legSeq: l.seq,
          openedAt: s.lastEventAt + lim,
          severity: 'high',
          title: `No update from truck for ${fmtH((now - s.lastEventAt) / H)}`,
          detail: `Road leg ${LOC[l.from]?.name} → ${LOC[l.to]?.name} departed but has sent nothing since ${new Date(s.lastEventAt).toUTCString().slice(5, 22)} UTC.`,
        },
      ];
    },
  },
  {
    id: 'CUSTOMS_DWELL',
    version: 1,
    name: 'Customs clearance taking too long',
    evaluate(s, now) {
      const hits: RuleHit[] = [];
      if (s.actualDelivery) return hits;
      let lastAct = -1;
      let seen = 0;
      for (const l of s.legs) for (const m of l.milestones) { if (m.act != null) lastAct = seen; seen++; }
      seen = 0;
      for (const l of s.legs) {
        const base = seen;
        seen += l.milestones.length;
        const ccAt = l.milestones.findIndex((m) => m.code === 'CUSTOMS_CLEARED');
        const cc = ccAt >= 0 ? l.milestones[ccAt] : undefined;
        if (!cc || cc.act != null) continue;
        // a later step was reported, so the goods were released: the missing clearance is a data gap
        // (the missing-milestone rule's business), not goods still held
        if (base + ccAt < lastAct) continue;
        const arr = l.milestones.find((m) => m.code === 'DISCHARGED' && m.act != null) ?? l.milestones.find((m) => m.code === 'ARRIVED' && m.act != null);
        if (!arr?.act) continue;
        const lim = (legSla(l).customsH ?? 48) * H;
        if (now - arr.act <= lim) continue;
        hits.push({
          legSeq: l.seq,
          openedAt: arr.act + lim,
          severity: now - arr.act > lim * 2 ? 'critical' : 'high',
          title: `In customs for ${fmtH((now - arr.act) / H)} at ${LOC[l.to]?.name}`,
          detail: `Arrived ${new Date(arr.act).toUTCString().slice(5, 22)} UTC; clearance target is ${fmtH(lim / H)}.`,
        });
      }
      return hits;
    },
  },
  {
    id: 'EWAY_EXPIRY',
    version: 1,
    name: 'E-way bill expires before arrival',
    evaluate(s, now) {
      const hits: RuleHit[] = [];
      for (const l of s.legs) {
        const exp = l.details.ewayExpiresAt;
        if (l.mode !== 'road' || typeof exp !== 'number') continue;
        const arr = l.milestones[l.milestones.length - 1];
        if (arr.act != null) continue;
        const shift = s.predictedEta - s.plannedEta;
        const eta = arr.est ?? arr.plannedAt + shift;
        if (eta <= exp) continue;
        hits.push({
          legSeq: l.seq,
          since: l.ewaySetAt,
          openedAt: Math.min(now, Math.max(s.lastEventAt, exp - 24 * H)),
          severity: now > exp ? 'high' : 'medium',
          title: now > exp ? 'E-way bill has expired in transit' : 'E-way bill expires before arrival',
          detail: `E-way bill ${l.details.ewayBill ?? ''} valid until ${new Date(exp).toUTCString().slice(5, 22)} UTC; truck expected ${new Date(eta).toUTCString().slice(5, 22)} UTC. Extend it before expiry.`,
        });
      }
      return hits;
    },
  },
  {
    id: 'MISSING_MILESTONE',
    version: 1,
    name: 'Milestone skipped in carrier data',
    evaluate(s, now) {
      if (s.actualDelivery && now - s.actualDelivery > 7 * 24 * H) return []; // old history: not worth chasing
      // the first unreported milestone that a later reported one jumps over, counted in place
      // rather than flattening every leg into fresh objects on each pass (#1472)
      let missing: { m: ShipmentState['legs'][number]['milestones'][number]; l: ShipmentState['legs'][number] } | null = null;
      for (const l of s.legs) {
        for (const m of l.milestones) {
          if (m.act == null) {
            if (!missing) missing = { m, l };
            continue;
          }
          if (!missing) continue;
          const { m: gap, l: gapLeg } = missing;
          return [
            {
              legSeq: gapLeg.seq,
              openedAt: m.actRecordedAt ?? m.act!,
              severity: 'low',
              title: `${MILESTONE_LABEL[gap.code]} never reported by ${gapLeg.mode === 'road' ? 'the transporter' : 'the carrier'}`,
              detail: `${MILESTONE_LABEL[m.code]} arrived but ${MILESTONE_LABEL[gap.code]} at ${LOC[gap.locationId]?.name ?? gap.locationId} is missing. Ask the carrier to resend it, or confirm it manually so plan-vs-actual reporting stays complete.`,
            },
          ];
        }
      }
      return [];
    },
  },
  {
    id: 'POD_MISSING',
    version: 1,
    name: 'Proof of delivery missing',
    evaluate(s, now) {
      if (!s.actualDelivery || s.podUploaded) return [];
      const lim = podHours(s.plan.clientId, CLIENT[s.plan.clientId]?.sla ?? 'standard') * H;
      if (now - s.actualDelivery <= lim) return [];
      return [
        {
          legSeq: s.legs[s.legs.length - 1].seq,
          openedAt: s.actualDelivery + lim,
          severity: 'low',
          title: 'Proof of delivery not received',
          detail: `Delivered ${new Date(s.actualDelivery).toUTCString().slice(5, 22)} UTC; no POD after ${fmtH(lim / H)}. Billing is blocked until it arrives.`,
        },
      ];
    },
  },
];

// Cargo sensors (#186): one rule per measure, so a temperature and a shock exception on the same leg are two
RULES.push(
  ...(['temp', 'humidity', 'shock', 'door'] as SensorMetric[]).map((m): Rule => ({
    id: SENSOR_RULE[m],
    version: 1,
    name: SENSOR_RULE_NAME[m],
    evaluate: (s, now) => sensorHits(s, m, now),
  })),
);

export function excId(shipmentId: string, rule: string, legSeq: number) {
  return `exc:${shipmentId}:${rule}:${legSeq}`;
}

function deadlines(clientId: string, severity: Severity, opened: number) {
  const { ackH, resolveH, clockSource } = exceptionHours(clientId, CLIENT[clientId]?.sla ?? 'standard', severity);
  return { ackDueAt: opened + ackH * H, resolveDueAt: opened + resolveH * H, clockSource };
}

export function deriveExceptions(
  shipments: Map<string, ShipmentState>,
  events: KernelEvent[],
  now: number,
  asOf = Infinity,
  extra: { shipmentId: string; rule: string; hit: RuleHit }[] = [],
): ExceptionState[] {
  const t = Math.min(now, asOf);
  // workflow events per exception
  const flow = new Map<string, KernelEvent[]>();
  for (const e of events) {
    if (e.recordedAt > asOf) continue;
    if (e.type === 'EXC_ACK' || e.type === 'EXC_ASSIGN' || e.type === 'EXC_COMMENT' || e.type === 'EXC_RESOLVE' || e.type === 'AI_DRAFT') {
      let a = flow.get(e.exceptionId);
      if (!a) flow.set(e.exceptionId, (a = []));
      a.push(e);
    }
  }
  const out = new Map<string, ExceptionState>();
  const since = new Map<string, number>();
  for (const s of shipments.values()) {
    for (const r of RULES) {
      for (const h of r.evaluate(s, t)) {
        const id = excId(s.id, r.id, h.legSeq);
        if (h.since != null) since.set(id, h.since);
        // a clock cannot start before the shipment was in the system: freight registered part-way
        // through its journey must not arrive already past its SLA
        const opened = Math.max(h.openedAt, s.createdAt);
        out.set(id, {
          id,
          shipmentId: s.id,
          rule: r.id,
          title: h.title,
          detail: h.detail,
          severity: h.severity,
          legSeq: h.legSeq,
          incidentId: h.incidentId,
          openedAt: opened,
          ...deadlines(s.plan.clientId, h.severity, opened),
          state: 'open',
          comments: [],
        });
      }
    }
  }
  for (const x of extra) {
    const s = shipments.get(x.shipmentId);
    if (!s) continue;
    const h = x.hit;
    const id = excId(s.id, x.rule, h.legSeq);
    if (out.has(id)) continue;
    out.set(id, { id, shipmentId: s.id, rule: x.rule, title: h.title, detail: h.detail, severity: h.severity, legSeq: h.legSeq, incidentId: h.incidentId, openedAt: h.openedAt, ...deadlines(s.plan.clientId, h.severity, h.openedAt), state: 'open', comments: [] });
  }
  // exceptions people worked on whose condition has since cleared stay visible as "cleared"
  for (const [id, evs] of flow) {
    if (out.has(id)) continue;
    const parts = id.split(':');
    const shipmentId = parts[1];
    if (!shipments.has(shipmentId)) continue;
    out.set(id, {
      id,
      shipmentId,
      rule: parts[parts.length - 2],
      title: ruleName(parts[parts.length - 2]),
      detail: 'The condition that raised this exception is no longer true.',
      severity: 'low',
      legSeq: Number(parts[parts.length - 1]),
      openedAt: evs[0].recordedAt,
      ackDueAt: evs[0].recordedAt,
      resolveDueAt: evs[0].recordedAt,
      state: 'cleared',
      comments: [],
    });
  }
  for (const [id, evs] of flow) {
    const x = out.get(id);
    if (!x) continue;
    for (const e of evs) {
      if (e.type === 'EXC_ACK') {
        if (x.state === 'open') x.state = 'acknowledged';
        x.ackedAt ??= e.recordedAt;
        x.ackedBy ??= e.actor;
      } else if (e.type === 'EXC_ASSIGN') {
        x.assignee = e.assignee;
        if (x.state === 'open') x.state = 'acknowledged';
        x.ackedAt ??= e.recordedAt;
        x.ackedBy ??= e.actor;
      } else if (e.type === 'EXC_RESOLVE' && e.recordedAt < (since.get(id) ?? -Infinity)) {
        // resolved for the bill before this one: the renewed bill runs out on its own account
        if (e.text) x.comments.push({ at: e.recordedAt, by: e.actor, text: e.text });
      } else if (e.type === 'EXC_COMMENT') x.comments.push({ at: e.recordedAt, by: e.actor, text: e.text });
      else if (e.type === 'AI_DRAFT') x.comments.push({ at: e.recordedAt, by: e.actor, text: `Escalation drafted with AI: “${e.subject}”${e.gmailDraftId ? ' (saved to Gmail drafts)' : ''}` });
      else if (e.type === 'EXC_RESOLVE') {
        x.state = 'resolved';
        x.resolvedAt = e.recordedAt;
        x.resolvedBy = e.actor;
        x.reason = e.reason;
        if (e.text) x.comments.push({ at: e.recordedAt, by: e.actor, text: e.text });
      }
    }
  }
  // a resolved exception whose condition is still live and got worse re-opens? Keep it resolved:
  // the person made a call; the audit trail records it.
  const sevRank: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  return [...out.values()].sort(
    (a, b) => slaDue(a) - slaDue(b) || sevRank[a.severity] - sevRank[b.severity],
  );
}

export function slaDue(x: ExceptionState) {
  return x.state === 'open' ? x.ackDueAt : x.resolveDueAt;
}

export function isBreached(x: ExceptionState, now: number) {
  if (x.state === 'resolved' || x.state === 'cleared') return false;
  return now > slaDue(x);
}
