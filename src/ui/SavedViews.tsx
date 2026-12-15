import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { cleanFilter, sameFilter, type ViewPage } from '@/kernel/views';
import { Btn } from './bits';

/** A person's saved filters for a page: pick one to apply it, save the current filter under a name, or remove one. */
export function SavedViews({ page, current, apply }: { page: ViewPage; current: Record<string, string | undefined>; apply: (f: Record<string, string>) => void }) {
  const k = useKernel();
  const mine = k.views.filter((v) => v.page === page);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const cur = cleanFilter(current);
  const active = mine.find((v) => sameFilter(v.filter, cur));
  const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';
  return (
    <span className="flex items-center gap-1.5">
      {mine.length > 0 && (
        <select
          className={sel}
          value={active?.name ?? ''}
          onChange={(e) => {
            const v = mine.find((x) => x.name === e.target.value);
            if (v) apply(v.filter);
          }}
          aria-label="Saved views"
        >
          <option value="">{active ? active.name : 'My saved views'}</option>
          {mine.map((v) => (
            <option key={v.name} value={v.name}>
              {v.name}
            </option>
          ))}
        </select>
      )}
      {active && (
        <button className="text-[12px] text-muted hover:text-ink" onClick={() => k.saveView(page, active.name, active.filter, true)} title="Remove this saved view">
          Remove view
        </button>
      )}
      {naming ? (
        <form
          className="flex items-center gap-1"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            await k.saveView(page, name, cur);
            setNaming(false);
            setName('');
          }}
        >
          <input autoFocus className="h-7 w-36 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" placeholder="Name this view" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setNaming(false)} aria-label="View name" />
          <Btn kind="line" type="submit" disabled={!name.trim()}>
            Save
          </Btn>
        </form>
      ) : (
        !active && Object.keys(cur).length > 0 && k.canWrite && (
          <button className="text-[12px] text-muted hover:text-ink" onClick={() => setNaming(true)}>
            Save view
          </button>
        )
      )}
    </span>
  );
}
