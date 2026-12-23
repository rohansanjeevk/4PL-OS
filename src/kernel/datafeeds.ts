// The sources that bring data into the OS, and each arrival from them (#1204 and #1205, part of #1203). One list, worked out
// from the log: what a person set up under Connect your data, the connections (#550), and what other routes left on
// record. Feed health (kernel/feedhealth.ts) judges it. Pure: no React, no storage.
//
//   DATA_SOURCE_SET   what a person confirmed about a source: what it holds, which column is which of our fields, and
//                     the answers to what was unclear. Used again for the next file from it.
//   DATA_IMPORTED     one run: what came, what was taken, already there and refused, and the columns it had.
//
// A route that leaves records but no run (EDI, carrier tracking, sensors, mail) is listed with `logged: false` and when its
// data last reached the log. Nothing more is claimed for it.
import { projectConnections, SIM_ERP, syncLog } from './connectors';
import type { FamilyId } from './eventfamily';
import { PARTIES, PARTY } from './ref';
import type { KernelEvent } from './types';

export type DateReading = 'dmy' | 'mdy' | 'iso';
export interface DataSource {
  id: string;
  name: string;
  /** a SheetKind, or 'shipments' */
  holds: string;
  /** our field -> the file's column */
  mapping: Record<string, string>;
  /** what a person settled where the file was unclear, e.g. the order of a date */
  answers: Record<string, string>;
  /** the carrier, where the source is a carrier's own feed */
  partyId?: string;
  /** a practice source, sandbox only */
  sim?: boolean;
}
export type DataFeedEvent =
  /** `confirmed`: a person looked at a change of format and said the match, even if unchanged, is right */
  | { type: 'DATA_SOURCE_SET'; feed: DataSource; confirmed?: boolean } // `feed`: every event already has a `source`
  | {
      type: 'DATA_IMPORTED';
      importId: string;
      sourceId: string;
      holds: string;
      file?: string;
      columns: string[];
      got: number;
      taken: number;
      already: number;
      /** every refused record; `reasons` may be cut short */
      refused: number;
      reasons: { row: number; msg: string }[];
      /** column -> how its dates were read */
      dates?: Record<string, DateReading>;
      unit?: string;
      /** the run failed before any record was read (a scheduled pull) */
      error?: string;
    };

/** Security-pack family of each DataFeedEvent (#487): a new type above does not type-check until it is mapped here. */
export const DATA_FEED_EVENT_FAMILY: Record<DataFeedEvent['type'], FamilyId> = {
  DATA_IMPORTED: 'orders',
  DATA_SOURCE_SET: 'reference',
};

/** One arrival of data from a source. Test runs are left out. */
export interface FeedRun {
  at: number;
  by: string;
  got: number;
  taken: number;
  already: number;
  refused: number;
  reasons: { row: number; msg: string }[];
  columns?: string[];
  dates?: Record<string, DateReading>;
  unit?: string;
  error?: string;
  file?: string;
  importId?: string;
}
export interface FeedSource {
  id: string;
  name: string;
  kind: 'sheet' | 'mail' | 'edi' | 'connection' | 'tracking' | 'sensor';
  holds: string;
  /** our field -> column, as last confirmed */
  mapping?: Record<string, string>;
  /** newest first */
  runs: FeedRun[];
  /** false: nothing records its arrivals one by one, so its health is "not known" */
  logged: boolean;
  simulated?: boolean;
  /** logged: false only: when its data last reached the log */
  lastAt?: number;
  /** when the match was last changed, or confirmed after a change of format */
  matchedAt?: number;
  paused?: boolean;
  partyId?: string;
}

export function feedSources(events: readonly KernelEvent[]): FeedSource[] {
  const out = new Map<string, FeedSource>();
  const settled = new Map<string, string>(); // the match last on record, to tell a change from a repeat
  const match = (s: FeedSource, mapping: Record<string, string>, answers: unknown, at: number, confirmed?: boolean) => {
    const key = JSON.stringify([Object.entries(mapping).filter(([, c]) => c).sort(), answers]);
    if (settled.get(s.id) !== key || confirmed) s.matchedAt = at;
    settled.set(s.id, key);
    s.mapping = mapping;
  };
  const unlogged = (id: string, at: number, x: Omit<FeedSource, 'id' | 'runs' | 'logged' | 'lastAt'>) => {
    const s = out.get(id);
    if (!s) out.set(id, { id, runs: [], logged: false, lastAt: at, ...x });
    else {
      if (at > (s.lastAt ?? 0)) s.lastAt = at;
      if (s.name === id || s.partyId == null) Object.assign(s, { name: x.name, partyId: x.partyId });
    }
  };
  const connected = projectConnections(events);

  for (const e of events) {
    if (e.type === 'DATA_SOURCE_SET') {
      const { feed: d, confirmed, recordedAt } = e;
      if (!d?.id) continue;
      const s = out.get(d.id) ?? { id: d.id, name: d.name, kind: 'sheet' as const, holds: d.holds, runs: [], logged: true };
      Object.assign(s, { name: d.name, holds: d.holds, partyId: d.partyId, simulated: d.sim || undefined });
      match(s, d.mapping ?? {}, d.answers, recordedAt, confirmed);
      out.set(d.id, s);
    } else if (e.type === 'DATA_IMPORTED') {
      const r = e;
      const s = out.get(r.sourceId) ?? { id: r.sourceId, name: r.file ?? r.sourceId, kind: 'sheet' as const, holds: r.holds, runs: [], logged: true };
      s.runs.push({ at: r.recordedAt, by: r.actor, got: r.got, taken: r.taken, already: r.already, refused: r.refused, reasons: r.reasons ?? [], columns: r.columns, dates: r.dates, unit: r.unit, error: r.error, file: r.file, importId: r.importId });
      s.logged = true; // a route that starts logging its runs is judged from then on
      if (r.sourceId.startsWith('edi:')) s.kind = 'edi';
      else if (r.sourceId.startsWith('tracking:')) s.kind = 'tracking';
      else if (r.sourceId.startsWith('sensor:')) s.kind = 'sensor';
      else if (r.sourceId.startsWith('mail:')) s.kind = 'mail';
      out.set(r.sourceId, s);
    } else if (e.type === 'CONNECTION_SET') {
      const c = connected.has(e.connection?.id) ? e.connection : null; // one the connectors screen refuses is not a feed
      if (!c) continue;
      const s = out.get(c.id) ?? { id: c.id, name: c.name, kind: 'connection' as const, holds: c.entity, runs: [], logged: true };
      Object.assign(s, { name: c.name, paused: c.paused || undefined, simulated: c.connectorId === SIM_ERP.id || undefined });
      match(s, c.mapping, null, e.recordedAt, e.confirmed);
      out.set(c.id, s);
    } else if (e.type === 'SENSOR_READINGS') {
      const sample = e.provider === 'sample';
      unlogged(`sensor:${e.provider}`, e.recordedAt, { name: sample ? 'Sample trackers' : `${e.provider} trackers`, kind: 'sensor', holds: 'readings', simulated: sample || undefined });
    } else if (e.type === 'MILESTONE') {
      if (e.source === 'sim' || e.source === 'manual') continue;
      if (e.source === 'edi') {
        const party = e.actor.startsWith('edi:') ? e.actor.slice(4) : '';
        unlogged(`edi:${party || 'other'}`, e.recordedAt, { name: party ? `${PARTY[party]?.name ?? party} EDI` : 'EDI files', kind: 'edi', holds: 'milestones', partyId: party || undefined });
      } else if (e.actor.startsWith('carrier:')) {
        const scac = e.actor.slice(8);
        const party = PARTIES.find((p) => p.code === scac);
        unlogged(`tracking:${scac}`, e.recordedAt, { name: `${party?.name ?? scac} tracking`, kind: 'tracking', holds: 'milestones', partyId: party?.id });
      } else if (e.source === 'email') unlogged('mail:intake', e.recordedAt, { name: 'Mail read in Intake', kind: 'mail', holds: 'milestones' });
      else if (e.source === 'csv' || e.source === 'document') unlogged(`sheet:intake-${e.source}`, e.recordedAt, { name: e.source === 'csv' ? 'Files read in Intake' : 'Documents read in Intake', kind: 'sheet', holds: 'milestones' });
    }
  }
  for (const r of syncLog(events)) {
    const s = out.get(r.connectionId);
    if (!s || r.test) continue;
    s.runs.push({ at: r.at, by: r.by, got: r.fetched, taken: r.taken, already: r.already, refused: r.refusedCount ?? r.refused.length, reasons: r.refused.map((x) => ({ row: x.row, msg: x.msg })), columns: r.columns, dates: r.dates, error: r.error });
  }
  for (const s of out.values()) s.runs.sort((a, b) => b.at - a.at);
  return [...out.values()];
}
