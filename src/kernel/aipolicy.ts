// AI off for a client (#487): an admin can switch off AI processing for one client, or for every client, so a client
// that needs its data to stay in India is served by the rule fallbacks only (rule 3). Calls to Claude leave India.
// Pure: no React, no storage. The guard itself sits in kernel/ai.ts, in front of every model call.
//
//   setting     `CLIENT_AI_SET {clientId, ai, note?}`, admin only (roles.ts; on the database once the migration for
//               admin_event_types lands, code session). `clientId` is a client's id, or `'*'` for every client.
//               Latest per client wins; the team-wide switch and a client's own switch are separate, and a client's
//               AI is off when either says off
//   who         a write that switches AI off is honoured from anyone (it only removes processing); one that switches
//               it back on is honoured only from an admin. Where the log names the team's people (TEAM_MEMBER_SET,
//               standalone with Supabase) the writer must be an admin on record at that moment; with no people in the
//               log (the artifact, this browser only) the kernel's own role check stands
//   what        a prompt is held back when it carries the client's data: the client's id, name, short name or GSTIN,
//               or the id or a reference of one of its shipments (references of 5 characters or more). Images cannot
//               be read for names, so image reading stops while any client has AI off. A document that names none of
//               these cannot be told apart from another client's: the team-wide switch covers that case
//   workspaces  a setting holds in the workspace it was written in (rule 6): the live workspace's settings guard the
//               live workspace's data
import type { KernelEvent, ShipmentState } from './types';
import type { FamilyId } from './eventfamily';

export const ALL_CLIENTS = '*';
export type ClientAiEvent = {
  type: 'CLIENT_AI_SET';
  clientId: string;
  ai: boolean;
  note?: string;
};

/** Security-pack family of each ClientAiEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const CLIENT_AI_EVENT_FAMILY: Record<ClientAiEvent['type'], FamilyId> = {
  CLIENT_AI_SET: 'people',
};

export interface AiSwitch {
  clientId: string;
  ai: boolean;
  at: number;
  by: string;
  note?: string;
}
export interface AiSettings {
  /** AI off for every client (team-wide) */
  allOff: boolean;
  /** clients whose own switch is off */
  off: Map<string, AiSwitch>;
  /** every honoured change, newest first */
  log: AiSwitch[];
  /** writes that tried to switch AI back on and were not honoured, newest first */
  refused: AiSwitch[];
}

export function clientAiErrors(e: Partial<ClientAiEvent>): string[] {
  const out: string[] = [];
  if (typeof e.clientId !== 'string' || !e.clientId || e.clientId.length > 40) out.push('Choose a client, or every client.');
  if (typeof e.ai !== 'boolean') out.push('Say whether AI is on or off.');
  if (e.note != null && (typeof e.note !== 'string' || e.note.length > 300)) out.push('Keep the note under 300 characters.');
  return out;
}

/** Roles on record from the team's own log (written by database triggers on the standalone site). */
function adminsOnRecord(events: readonly KernelEvent[]): ((userId: string, at: number) => boolean) | null {
  const changes: { userId: string; admin: boolean; at: number }[] = [];
  for (const e of events) {
    if (e.type === 'TEAM_MEMBER_SET')
      changes.push({
        userId: e.userId,
        admin: e.role === 'admin',
        at: e.recordedAt,
      });
    else if (e.type === 'TEAM_MEMBER_REMOVED') changes.push({ userId: e.userId, admin: false, at: e.recordedAt });
  }
  if (!changes.length) return null;
  changes.sort((a, b) => a.at - b.at);
  return (userId, at) => {
    let admin = false;
    for (const c of changes) if (c.userId === userId && c.at <= at) admin = c.admin;
    return admin;
  };
}

export function projectAiSettings(events: readonly KernelEvent[]): AiSettings {
  const isAdmin = adminsOnRecord(events);
  const sets = events.filter((e): e is Extract<KernelEvent, { type: 'CLIENT_AI_SET' }> => e.type === 'CLIENT_AI_SET' && !clientAiErrors(e).length).sort((a, b) => a.recordedAt - b.recordedAt);
  const latest = new Map<string, AiSwitch>();
  const log: AiSwitch[] = [];
  const refused: AiSwitch[] = [];
  for (const e of sets) {
    const s: AiSwitch = {
      clientId: e.clientId,
      ai: e.ai,
      at: e.recordedAt,
      by: e.actor,
      ...(e.note ? { note: e.note } : {}),
    };
    // switching AI back on needs an admin on record, where the log names the team's people
    if (s.ai && isAdmin && e.actor !== 'system' && !isAdmin(e.actor, e.recordedAt)) {
      refused.unshift(s);
      continue;
    }
    latest.set(s.clientId, s);
    log.unshift(s);
  }
  const off = new Map<string, AiSwitch>();
  for (const [id, s] of latest) if (!s.ai && id !== ALL_CLIENTS) off.set(id, s);
  return { allOff: latest.get(ALL_CLIENTS)?.ai === false, off, log, refused };
}

/** Is AI off for this client, by its own switch or the team-wide one? */
export const aiOffFor = (s: AiSettings, clientId: string) => s.allOff || s.off.has(clientId);

/** The queues the AI-per-client list filters by (#1980): the same own-switch and team-wide facts each row
 *  states. AI off and AI on partition the list; a client off only by the team-wide switch is not in the
 *  own-switch queue. */
export type AiClientQueue = 'off' | 'own' | 'on' | 'all';
export function filterAiClients<T extends { id: string }>(clients: T[], settings: AiSettings, queue: AiClientQueue): T[] {
  if (queue === 'all') return clients;
  if (queue === 'own') return clients.filter((c) => settings.off.has(c.id));
  if (queue === 'off') return clients.filter((c) => aiOffFor(settings, c.id));
  return clients.filter((c) => !aiOffFor(settings, c.id));
}

/** What the guard in ai.ts holds back: everything, or prompts that carry one of these clients' data. */
export interface AiBlock {
  all: boolean;
  clients: { id: string; name: string; markers: string[] }[];
}
export const NO_BLOCK: AiBlock = { all: false, clients: [] };

const MIN_REF = 5;
/** The guard's view of the settings: for each client with AI off, the words that mark its data in a prompt. */
export function aiBlock(s: AiSettings, ships: Iterable<ShipmentState>, client: (id: string) => { name?: string; short?: string; gstin?: string } | undefined): AiBlock {
  if (s.allOff) return { all: true, clients: [] };
  if (!s.off.size) return NO_BLOCK;
  const marks = new Map<string, Set<string>>();
  for (const id of s.off.keys()) {
    const c = client(id);
    marks.set(id, new Set([id, c?.name, c?.short, c?.gstin].filter((x): x is string => !!x && x.trim().length >= 2)));
  }
  for (const sh of ships) {
    const m = marks.get(sh.plan.clientId);
    if (!m) continue;
    for (const r of [sh.id, sh.plan.ref, ...Object.values(sh.plan.refs ?? {})]) if (typeof r === 'string' && r.trim().length >= MIN_REF) m.add(r.trim());
  }
  return {
    all: false,
    clients: [...marks].map(([id, m]) => ({
      id,
      name: client(id)?.name ?? id,
      markers: [...m],
    })),
  };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole words or references only, so "Velo" does not match "develop"; case is ignored except for a bare client id. */
function mentions(text: string, marker: string, caseSensitive: boolean): boolean {
  return new RegExp(`(^|[^A-Za-z0-9])${esc(marker)}($|[^A-Za-z0-9])`, caseSensitive ? '' : 'i').test(text);
}

/** Why a prompt may not go to Claude, or null when it may. */
export function heldBack(b: AiBlock, text: string, hasImages = false): { clientId: string; name: string } | null {
  if (b.all) return { clientId: ALL_CLIENTS, name: 'every client' };
  if (!b.clients.length) return null;
  if (hasImages) return { clientId: b.clients[0].id, name: b.clients[0].name };
  for (const c of b.clients) for (const m of c.markers) if (mentions(text, m, m === c.id)) return { clientId: c.id, name: c.name };
  return null;
}
