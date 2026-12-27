// One line at the top of a screen that rests on a feed which has gone quiet, changed or failed (#1205), so stale data is
// never shown as if it were fresh. Loaded only when a feed is on record (ui/Shell.tsx).
import { staleOn } from '@/kernel/feedhealth';
import { useKernel } from '@/kernel/kernel';
import { rel } from './format';
import { useFeedHealth } from './useFeedHealth';

export function StaleNote({ route, onOpen }: { route: string; onOpen: () => void }) {
  const k = useKernel();
  const stale = staleOn(useFeedHealth(), route);
  if (!stale.length) return null;
  const f = stale[0];
  return (
    <div role="status" data-testid="stale-note" className="border-b border-line bg-amberbg px-5 py-1.5 text-body text-amber">
      Some of this may be out of date. {f.source.name}
      {f.source.simulated && ' (simulated)'}: {f.state === 'quiet' || f.state === 'failing' ? `last data ${f.lastAt == null ? 'never' : rel(f.lastAt, k.now)}` : 'some of the latest records were not taken'}
      {stale.length > 1 && `, and ${stale.length - 1} more feed${stale.length === 2 ? '' : 's'}`}.{' '}
      <button className="font-medium underline" onClick={onOpen}>
        See feeds
      </button>
    </div>
  );
}
