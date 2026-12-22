// One site on the live map (#847): what waits there, what arrives in the next two days, its dock slots today where
// docks are set up, and the delay the radar measures there against that place's own normal. A place with no dock
// setup says so: no capacity is ever assumed.
import { useMemo, type ReactNode } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC } from '@/kernel/ref';
import { dayView, projectDocks } from '@/kernel/docks';
import { DUE_H, siteLoad, type LiveShip } from '@/kernel/livemap';
import type { Level } from '@/kernel/radar';
import { sources } from '@/kernel/sources';
import { Btn, cx } from './bits';
import { openTab } from './paths';
import { day, rel } from './format';

const KIND = { port: 'Port', airport: 'Airport', dc: 'Distribution centre', plant: 'Plant', customer: 'Customer site' } as const;
const hours = (h: number) => (Math.abs(h) >= 48 ? `${(h / 24).toFixed(1)} days` : `${Math.round(h)} h`);

/** What is measured, not the incident it would be if it were flagged; a port is measured at two steps. */
const measured = (v: Level) => ({ port: v.code === 'DISCHARGED' ? 'Unloading at the port' : 'Ships arriving', roll: 'Ships departing', customs: 'Customs clearance', aircap: 'Flights departing', road: 'Trucks arriving' })[v.kind];
const against = (h: number) => (Math.abs(h) < 0.5 ? 'on time' : `${hours(Math.abs(h))} ${h < 0 ? 'early' : 'late'}`);

function Fact({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: string }) {
  return (
    <div className="border-b border-line2 py-1.5">
      <div className="flex items-baseline gap-2 text-[13px]">
        <span className="text-muted">{label}</span>
        <span className={cx('tnum ml-auto text-right font-medium', tone)}>{value}</span>
      </div>
      {note && <div className="text-[12px] text-muted">{note}</div>}
    </div>
  );
}

/** `at`: the time looked ahead to, or null for now. Docks and measured delay are about now, so they are left out then. */
export function LiveSite({ id, ships, at, onBack, row }: { id: string; ships: LiveShip[]; at: number | null; onBack: () => void; row: (x: LiveShip, right?: string) => ReactNode }) {
  const k = useKernel();
  const l = LOC[id];
  const minute = Math.floor(k.now / 6e4) * 6e4;
  const load = useMemo(() => siteLoad(ships, (x) => k.shipments.get(x), id, at ?? minute), [ships, k.shipments, id, at, minute]);
  const hereTitle = at ? `Expected there ${day(at)}` : 'Waiting now';
  const dueTitle = at ? `Arriving in the ${DUE_H} hours after` : `Arriving in ${DUE_H} hours`;
  const docks = useMemo(() => dayView(projectDocks(k.events, k.shipments, minute, k.archived), id, minute), [k.events, k.shipments, k.archived, id, minute]);
  const levels = (k.radar?.levels ?? []).filter((x) => x.loc === id).sort((a, b) => b.excessH - a.excessH);
  const inland = l && l.kind !== 'port' && l.kind !== 'airport';
  const clients = new Set([...load.here, ...load.due.map((d) => d.x)].map((x) => x.clientId));
  if (!l) return null;
  return (
    <div data-testid="livemap-site-panel">
      <div className="space-y-2 px-4 py-3">
        <button className="text-[12.5px] text-ai underline" onClick={onBack}>
          ← Back to the list
        </button>
        <div>
          <h2 className="text-[15px] font-semibold leading-snug">{l.name}</h2>
          <div className="text-[12px] text-muted">
            {KIND[l.kind]} · <span className="mono">{l.code}</span>
            {clients.size > 0 && ` · for ${[...clients].map((c) => CLIENT[c]?.short ?? c).join(', ')}`}
          </div>
        </div>
        <div className="border-t border-line2">
          <Fact label={hereTitle} value={load.here.length} />
          <Fact label={dueTitle} value={load.due.length} />
          {at ? (
            <p className="py-1.5 text-[12px] text-muted">Dock slots and measured delay are shown for now only.</p>
          ) : docks ? (
            <Fact label="Dock slots taken today" value={docks.total ? `${docks.total - docks.free} of ${docks.total}` : 'None open'} note={`${docks.rows.length} dock${docks.rows.length === 1 ? '' : 's'}, by appointments booked${k.canSimulate ? ' (practice data)' : ''}`} />
          ) : (
            inland && <Fact label="Dock slots taken today" value="Not known" note="No docks are set up for this site." />
          )}
          {!at && levels.map((v) => (
            <Fact
              key={`${v.kind}${v.code}`}
              label={measured(v)}
              tone={v.flagged ? 'text-red' : undefined}
              value={v.flagged ? `${hours(v.excessH)} over normal` : 'Within normal'}
              note={`Now ${against(v.nowH)}, normally ${against(v.normalH)} (${v.n} shipment${v.n === 1 ? '' : 's'}${k.canSimulate && sources.network.simulated ? ', simulated network' : ''})`}
            />
          ))}
        </div>
        {inland && (
          <Btn kind="line" onClick={() => openTab('network', 'docks')}>
            Open docks
          </Btn>
        )}
      </div>
      {(
        [
          [hereTitle, load.here.map((x) => ({ x, right: undefined as string | undefined }))],
          [dueTitle, load.due.map((d) => ({ x: d.x, right: rel(d.at, k.now) }))],
        ] as const
      ).map(
        ([title, xs]) =>
          xs.length > 0 && (
            <section key={title} aria-label={title}>
              <h3 className="border-y border-line bg-panel px-4 py-1.5 text-[12px] font-medium text-muted">{title}</h3>
              <ul>{xs.slice(0, 40).map((r) => row(r.x, r.right))}</ul>
              {xs.length > 40 && <div className="px-4 py-2 text-[12px] text-muted">and {xs.length - 40} more</div>}
            </section>
          ),
      )}
      {!load.here.length && !load.due.length && <div className="px-4 pb-4 text-[13px] text-muted">Nothing waiting, and nothing expected in the next {DUE_H} hours.</div>}
    </div>
  );
}
