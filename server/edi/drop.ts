// The file drop (issue #105): each run, the scheduled worker reads what is waiting in a team's inbox folder of
// the Storage bucket "edi", writes what the files say, and moves each file to processed/ or rejected/. Every
// file is logged in edi_files with its hash, so a file dropped twice is read once. Files are never deleted.
// An invoice file counts as an invoice audit import under the team's plan (src/kernel/plans.ts, #495): once the plan's
// imports are used, the file is rejected with the plan's reason. That row is logged under `<hash>:plan`, not the bare
// hash, so the same file dropped again after the team moves to a larger plan is read.
import { planRefusal, planUsage, projectPlan } from '../../src/kernel/plans';
import { project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';
import type { StagingItem } from '../../src/kernel/intake';
import { ingest as readFile, type FileResult } from './ingest';

/** The reader, replaceable in tests. */
export const readers = { ingest: readFile };
const ingest: typeof readFile = (...a) => readers.ingest(...a);

export interface EdiLogRow {
  team_id: string;
  name: string;
  path: string;
  sha256: string;
  format: string;
  status: 'ok' | 'rejected';
  reason?: string;
  milestones: number;
  staged: number;
  ignored: number;
  known: number;
  invoices: number;
  event_ids: string[];
  staging_id?: string;
}

export interface EdiStore {
  /** paths waiting in <team>/inbox/, oldest first */
  inbox(teamId: string, max: number): Promise<string[]>;
  read(path: string): Promise<Uint8Array<ArrayBuffer>>;
  seen(teamId: string, sha256: string): Promise<boolean>;
  move(from: string, to: string): Promise<void>;
  log(row: EdiLogRow): Promise<void>;
  insertEvents(teamId: string, events: KernelEvent[]): Promise<void>;
  insertStaging(teamId: string, item: StagingItem & { ws: 'live' }): Promise<void>;
}

export interface DropResult {
  files: number;
  events: KernelEvent[];
  errors: string[];
}

/** The largest file read; the bucket refuses bigger uploads too (…_access_rules.sql). */
export const MAX_EDI_BYTES = 5 * 1024 * 1024;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** Read a team's inbox. `events` are the team's live events (with anything written earlier in this run). */
export async function processDrop(store: EdiStore, teamId: string, events: KernelEvent[], now: number, max = 20): Promise<DropResult> {
  const out: DropResult = { files: 0, events: [], errors: [] };
  let all = events;
  let ships: ReturnType<typeof project> | null = null;
  let changed = false;
  for (const path of await store.inbox(teamId, max)) {
    const name = path.split('/').pop()!;
    try {
      const bytes = await store.read(path);
      const sha = hex(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
      const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
      if (bytes.byteLength > MAX_EDI_BYTES) {
        const dest = `${teamId}/rejected/${stamp}-${name}`;
        await store.log({ team_id: teamId, name, path: dest, sha256: sha, format: 'unknown', status: 'rejected', reason: `The file is over ${MAX_EDI_BYTES / 1024 / 1024} MB.`, milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0, event_ids: [] });
        await store.move(path, dest);
        out.files++;
        continue;
      }
      if (await store.seen(teamId, sha)) {
        // read before: put it with the processed files and do nothing else
        await store.move(path, `${teamId}/processed/${stamp}-duplicate-${name}`);
        continue;
      }
      const text = new TextDecoder('utf-8').decode(bytes);
      if (!ships || changed) {
        ships = project(all, now);
        changed = false;
      }
      let r: FileResult;
      try {
        r = ingest(name, text, ships, now, sha);
      } catch (e) {
        // a file the readers choke on is rejected, not left to block the inbox
        r = { format: 'unknown', status: 'rejected', reason: `Could not read the file: ${String((e as Error)?.message ?? e).slice(0, 200)}`, events: [], staging: null, counts: { milestones: 0, staged: 0, ignored: 0, known: 0, invoices: 0 } };
      }
      let key = sha;
      if (r.status === 'ok' && r.counts.invoices > 0) {
        // the same check the page makes before an import (kernel addInvoices), on the live log as it is now
        const why = planRefusal(projectPlan(all), planUsage(all, [], now), 'auditImport');
        if (why) {
          r = { ...r, status: 'rejected', reason: `${why} Then drop the file in the inbox again.`, events: [], staging: null, counts: { ...r.counts, invoices: 0 } };
          key = `${sha}:plan`;
        }
      }
      if (r.events.length) {
        await store.insertEvents(teamId, r.events);
        out.events.push(...r.events);
        all = [...all, ...r.events].sort((a, b) => a.recordedAt - b.recordedAt);
        changed = true;
      }
      if (r.staging) await store.insertStaging(teamId, r.staging);
      const dest = `${teamId}/${r.status === 'ok' ? 'processed' : 'rejected'}/${stamp}-${name}`;
      // logged before the move: if the move fails, the next run finds the hash and only moves the file
      await store.log({ team_id: teamId, name, path: dest, sha256: key, format: r.format, status: r.status, reason: r.reason?.slice(0, 500), ...r.counts, event_ids: r.events.map((e) => e.id), staging_id: r.staging?.id });
      await store.move(path, dest);
      out.files++;
    } catch (e) {
      const msg = `${name}: ${String((e as Error)?.message ?? e).slice(0, 120)}`;
      out.errors.push(msg);
    }
  }
  return out;
}
