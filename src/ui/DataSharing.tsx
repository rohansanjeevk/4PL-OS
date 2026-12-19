// Data sharing (#545), under the team settings in Sim & data: an admin switches each of four uses on or off, reads
// the terms of each, and sees the anonymised rows that would leave the team before agreeing. Others read it.
// Nothing is sent from here: the rows go to `sources.sharing`, which is off until the pooled store exists (#546).
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC } from '@/kernel/ref';
import { RULES } from '@/kernel/rules';
import { REASON_LABEL } from '@/kernel/precedent';
import { sources } from '@/kernel/sources';
import { COLUMNS, DISCOUNT, HISTORY_DAYS, NEVER_SHARED, TERMS, TERMS_DATE, TERMS_VERSION, USES, activeUses, cleanUses, handOff, previewRows, projectSharing, sharingErrors, type SharedRow, type SharingUse, type UseSwitches } from '@/kernel/datasharing';
import type { ResolutionCode } from '@/kernel/types';
import { MODE_LABEL } from '@/kernel/ref';
import { Btn, cx } from './bits';
import { abs } from './format';

const PREVIEW_ROWS = 12;
const ruleName = (id: string) => RULES.find((r) => r.id === id)?.name ?? id;
const cell = (use: SharingUse, key: string, v: string | number | undefined) => {
  if (v == null) return '—';
  if (use === 'lessons' && key === 'rule') return ruleName(String(v));
  if (use === 'lessons' && key === 'reason') return REASON_LABEL[v as ResolutionCode] ?? String(v);
  if (typeof v === 'number') return v.toLocaleString('en-IN');
  return v;
};

function PreviewTable({ use, rows, simulated }: { use: SharingUse; rows: SharedRow[]; simulated: boolean }) {
  const cols = COLUMNS[use];
  if (!rows.length) return <p className="mt-1 text-[12px] text-muted">No rows yet: no group in the last {HISTORY_DAYS} days is large enough to hide a single client.</p>;
  return (
    <div className="mt-1 overflow-x-auto">
      <table className="w-full text-[12px]" data-testid={`sharing-preview-${use}`}>
        <thead>
          <tr className="text-left text-[11.5px] text-muted">
            <th className="py-1 pr-2 font-medium">Week</th>
            <th className="py-1 pr-2 font-medium">Mode</th>
            {use !== 'lessons' && <th className="py-1 pr-2 font-medium">Lane (regions)</th>}
            {cols.map((c) => (
              <th key={c.key} className="py-1 pr-2 font-medium">
                {c.label}
              </th>
            ))}
            <th className="py-1 text-right font-medium">Records</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, PREVIEW_ROWS).map((r, i) => (
            <tr key={i} className="border-t border-line2">
              <td className="tnum py-1 pr-2">{r.week}</td>
              <td className="py-1 pr-2">{MODE_LABEL[r.mode]}</td>
              {use !== 'lessons' && (
                <td className="py-1 pr-2">
                  {r.from} → {r.to}
                </td>
              )}
              {cols.map((c) => (
                <td key={c.key} className="tnum py-1 pr-2">
                  {cell(use, c.key, r.values[c.key])}
                </td>
              ))}
              <td className="tnum py-1 text-right">{r.n}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[11.5px] text-muted">
        {rows.length > PREVIEW_ROWS ? `First ${PREVIEW_ROWS} of ${rows.length} rows. ` : `${rows.length} row${rows.length === 1 ? '' : 's'}. `}
        {simulated ? 'Simulated: these rows come from the sandbox and could never be shared.' : 'From the live workspace.'}
      </p>
    </div>
  );
}

export function DataSharing() {
  const k = useKernel();
  const agreement = useMemo(() => projectSharing(k.events), [k.events]);
  const canEdit = k.can('DATA_SHARING_SET') && k.canWrite;
  const [draft, setDraft] = useState<UseSwitches | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState<SharingUse | null>(null);
  const shown: UseSwitches = draft ?? (agreement.stale ? cleanUses({}) : agreement.switches);
  // consent is a real-world act: judged on the wall clock, not the sandbox's simulated clock
  const wall = Math.max(Date.now(), k.now);
  const live = activeUses(agreement, wall);
  const simulated = k.workspace !== 'live';
  const preview = useMemo(
    () => previewRows({ shipments: k.list, loads: k.loads.values(), invoices: k.invoices, exceptions: k.exceptions, place: (id) => LOC[id], now: k.now }),
    // the preview moves with the data, not with every clock tick
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [k.list, k.loads, k.invoices, k.exceptions, Math.floor(k.now / 36e5)],
  );
  const leaving = handOff(agreement, preview, { ws: k.workspace, now: wall });
  const dirty = !!draft && USES.some((u) => draft[u] !== agreement.switches[u] || agreement.stale);

  const save = async () => {
    if (!draft) return;
    const e = { type: 'DATA_SHARING_SET' as const, uses: draft, termsVersion: TERMS_VERSION };
    const errs = sharingErrors(e);
    if (errs.length) return setMsg(errs.join(' '));
    setBusy(true);
    setMsg(null);
    try {
      await k.record(e, 'sharing', `${USES.map((u) => (draft[u] ? 1 : 0)).join('')}:${Date.now()}`);
      setDraft(null);
      setMsg('Saved. The change takes effect now and is in the log below.');
    } catch (x) {
      setMsg(`That didn't work: ${(x as { message?: string })?.message ?? String(x)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border-t border-line bg-bg p-5" data-testid="data-sharing">
      <h2 className="text-[14px] font-semibold">Data sharing</h2>
      <p className="mt-1 max-w-[80ch] text-muted">
        Share some of the team's data, anonymised, to build pooled benchmarks, marketplace matching, better models and lessons for every team, in return for a lower price. Each use is switched on separately. Terms version {TERMS_VERSION}, {TERMS_DATE}.
      </p>
      <p className="mt-2 max-w-[80ch] rounded-[4px] bg-raise px-3 py-2" data-testid="sharing-discount">
        <b>Your plan:</b> {DISCOUNT.text} {live.length ? `Sharing is on for ${live.length} of ${USES.length} uses.` : 'Sharing is off.'}
      </p>
      <p className="mt-2 max-w-[80ch] text-[12.5px] text-muted">
        Nothing is sent from this app today ({sources.sharing.label.toLowerCase()}).
        {simulated ? ' This is the sandbox: consent recorded here applies to the sandbox only, and its rows are simulated, so they could never be shared. Only the live workspace\u2019s agreement counts.' : leaving.length ? ` Once the pooled store is connected, ${leaving.reduce((a, b) => a + b.rows.length, 0)} rows from the live workspace would go to it under the current settings.` : ''}
      </p>
      {agreement.stale && <p className="mt-2 rounded-[4px] bg-amberbg px-3 py-2 text-amber">The terms have changed since consent was last given (version {agreement.termsVersion}). Nothing is shared until an admin agrees to version {TERMS_VERSION}.</p>}
      {!canEdit && <p className="mt-2 text-[12.5px] text-muted">Only an admin can change these settings. You can read them and the preview.</p>}

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {USES.map((u) => {
          const t = TERMS[u];
          const rows = preview.rows.filter((r) => r.use === u);
          const held = preview.dropped.find((d) => d.use === u);
          return (
            <div key={u} className="rounded-[4px] border border-line p-3" data-testid={`sharing-use-${u}`}>
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={shown[u]} disabled={!canEdit || busy} onChange={(e) => setDraft({ ...shown, [u]: e.target.checked })} className="h-4 w-4 accent-[var(--ink)]" aria-label={t.label} />
                {t.label}
                <span data-testid={`sharing-state-${u}`} className={cx('ml-auto text-[11.5px] font-normal', live.includes(u) ? 'text-ok' : 'text-muted')}>{live.includes(u) ? 'On' : 'Off'}</span>
              </label>
              <p className="mt-1 text-[12.5px]">{t.purpose}</p>
              <div className="mt-2 text-[12px]">
                <div className="font-medium">What is shared</div>
                <ul className="list-disc pl-5">
                  {t.shared.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <div className="mt-1 font-medium">How it is anonymised</div>
                <ul className="list-disc pl-5">
                  {t.how.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
              <button type="button" className="mt-2 text-[12px] underline" onClick={() => setOpen(open === u ? null : u)}>
                {open === u ? 'Hide' : 'Show'} what would be shared ({rows.length} row{rows.length === 1 ? '' : 's'})
              </button>
              {open === u && (
                <>
                  <PreviewTable use={u} rows={rows} simulated={simulated} />
                  {!!held?.groups && (
                    <p className="text-[11.5px] text-muted">
                      Held back: {held.groups} group{held.groups === 1 ? '' : 's'} ({held.records} record{held.records === 1 ? '' : 's'}) too small to hide a single client.
                    </p>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3 max-w-[80ch] text-[12.5px]">
        <div className="font-medium">Never shared, whatever is switched on</div>
        <ul className="list-disc pl-5">
          {NEVER_SHARED.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <p className="mt-1 text-muted">Switching a use off stops sharing for it from that moment. Rows already in the pooled store are removed from future pooled figures by the store.</p>
      </div>

      {canEdit && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Btn kind="solid" disabled={!dirty || busy} onClick={save}>
            Agree to terms version {TERMS_VERSION} and save
          </Btn>
          {draft && (
            <Btn kind="line" disabled={busy} onClick={() => setDraft(null)}>
              Cancel
            </Btn>
          )}
        </div>
      )}
      {msg && <p className="mt-2 text-[12.5px]">{msg}</p>}

      <h3 className="mt-4 text-[13px] font-semibold">Changes</h3>
      {agreement.history.length ? (
        <table className="mt-1 w-full max-w-[80ch] text-[12px]" data-testid="sharing-history">
          <tbody>
            {[...agreement.history].reverse().map((h, i) => (
              <tr key={i} className="border-t border-line2">
                <td className="py-1 pr-2 text-muted">{abs(h.at)}</td>
                <td className="py-1 pr-2">{k.nameOf(h.by)}</td>
                <td className="py-1 pr-2">
                  {[...h.on.map((u) => `${TERMS[u].label} on`), ...h.off.map((u) => `${TERMS[u].label} off`)].join(', ') || 'Agreed again, no change'}
                </td>
                <td className="py-1 text-right text-muted">terms {h.termsVersion}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mt-1 text-[12px] text-muted">No consent given yet: nothing is shared.</p>
      )}
    </section>
  );
}
