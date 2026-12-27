import { useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { clearingNow, CUSTOMS_FN, type Clearing } from '@/kernel/evocustoms';
import { SEED } from '@/kernel/evolve';
import { LOC } from '@/kernel/ref';
import { runModule } from '@/kernel/sandbox';
import { cx } from './bits';

const SHOWN = 8;
const HOUR = 3_600_000;
const hours = (x: number) => (x < 1 ? 'under 1 h' : `${Math.round(x).toLocaleString('en-IN')} h`);

interface Row extends Clearing {
  expectedH: number;
}
interface Result {
  workspace: string;
  title: string;
  rows: Row[];
  /** the version did not run at all, so every row carries the plan's hours */
  failed: boolean;
  /** rows where the version ran but gave no number */
  planned: number;
}

/** Shipments that have arrived and wait for customs, with how long each is expected to take (#844). */
export function EvoCustoms() {
  const k = useKernel();
  const live = k.evo.active.customs ?? SEED.customs;
  const { workspace } = k;
  const [res, setRes] = useState<Result | null>(null);
  useEffect(() => {
    let dead = false;
    void (async () => {
      const list = clearingNow(k.shipments.values(), [...k.shipments.values(), ...k.archived.values()], k.now);
      const r = list.length ? await runModule<unknown>(live.code, CUSTOMS_FN, list.map((c) => c.f), 5000) : null;
      if (dead) return;
      const failed = !!r && (!r.ok || !r.out);
      let planned = 0;
      const rows = list.map((c, i): Row => {
        const o = r?.ok ? r.out?.[i] : undefined;
        if (o?.ok && typeof o.v === 'number' && Number.isFinite(o.v)) return { ...c, expectedH: Math.max(0, Math.min(720, o.v)) };
        planned++;
        return { ...c, expectedH: c.plannedH };
      });
      setRes({ workspace, title: live.title, rows, failed, planned });
    })();
    return () => {
      dead = true;
    };
    // when another version goes live, when shipments change, and every five minutes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.id, k.shipments, workspace, Math.floor(k.now / 300_000)]);

  // a result from the other workspace is never shown in this one
  const now = res?.workspace === workspace ? res : null;
  const rows = (now?.rows ?? [])
    .map((r) => {
      const waited = Math.max(0, (k.now - r.arrivedAt) / HOUR);
      return { ...r, waited, over: waited - r.expectedH };
    })
    .sort((a, b) => b.over - a.over);

  return (
    <section className="px-5 py-4" aria-label="At customs now" data-testid="at-customs">
      <h3 className="mb-1 text-section font-semibold">At customs now</h3>
      {!now ? (
        <p className="text-body text-muted">Working it out…</p>
      ) : !rows.length ? (
        <p className="text-body text-muted">Nothing is waiting for customs.</p>
      ) : (
        <>
          <ul className="max-w-[960px]">
            {rows.slice(0, SHOWN).map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-line2 py-2 text-body">
                <span className="min-w-0 flex-1 basis-[180px]">
                  <span className="break-words font-medium">{r.ref}</span>
                  <span className="block text-small text-muted">{LOC[r.place]?.name ?? r.place}</span>
                </span>
                <span className="tnum min-w-0 text-small text-muted">
                  Waited {hours(r.waited)}, expected {hours(r.expectedH)} in all
                </span>
                <span className={cx('tnum', r.over > 0 && 'text-red')}>{r.over > 0 ? `${hours(r.over)} over` : r.over > -1 ? 'under 1 h to go' : `about ${hours(-r.over)} to go`}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 max-w-[70ch] text-small text-muted">
            {rows.length > SHOWN && `Showing ${SHOWN} of ${rows.length.toLocaleString('en-IN')}, furthest past the expected time first. `}
            {now.failed
              ? `“${now.title}” did not run, so the plan’s hours are shown instead. `
              : `Expected hours are estimates from “${now.title}”, not confirmed times. ${now.planned ? `It gave no number for ${now.planned.toLocaleString('en-IN')} of these, so the plan’s hours are used there. ` : ''}`}
            {workspace === 'sandbox' && 'These are practice shipments.'}
          </p>
        </>
      )}
    </section>
  );
}
