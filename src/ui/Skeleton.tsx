// What a screen shows while its file is on its way (#1073): the outline of what is coming, so nothing jumps when it
// lands, around the app's one sign for waiting (Waiting, #469), which says it in words. A small panel uses Waiting alone.
// The outline appears only after a moment, so a quick screen never flashes grey.
import { cx, Waiting } from './bits';

export type Shape = 'list' | 'figures' | 'cards' | 'map';

const Bar = ({ className }: { className: string }) => <div className={cx('rounded-label bg-sel', className)} />;
const widths = ['w-3/5', 'w-2/5', 'w-1/2', 'w-1/3', 'w-3/5', 'w-2/5', 'w-1/2', 'w-1/3'];

function Head() {
  return (
    <div className="flex h-[70px] items-center border-b border-line bg-panel px-5">
      <Waiting>Loading…</Waiting>
    </div>
  );
}

function Rows({ n }: { n: number }) {
  return (
    <div>
      {widths.slice(0, n).map((w, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-line2 px-5 py-3">
          <Bar className="h-3 w-16 shrink-0" />
          <div className="flex-1">
            <Bar className={cx('h-3', w)} />
          </div>
          <Bar className="h-3 w-12 shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function Skeleton({ shape }: { shape: Shape }) {
  if (shape === 'map')
    return (
      <div className="relative grid h-full animate-fade place-items-center bg-panel [animation-delay:150ms]">
        <div aria-hidden="true" className="absolute aspect-square h-[min(60%,420px)] rounded-full border border-line bg-bg" />
        <Waiting className="relative">Loading…</Waiting>
      </div>
    );
  return (
    <div className="h-full animate-fade overflow-hidden [animation-delay:150ms]">
      <Head />
      <div aria-hidden="true">
        {shape === 'figures' && (
          <div className="stat-row border-b border-line bg-panel">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-2 py-3.5 pl-5">
                <Bar className="h-3 w-20" />
                <Bar className="h-6 w-14" />
              </div>
            ))}
          </div>
        )}
        {shape === 'cards' ? (
          <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="space-y-3 rounded-card border border-line bg-raise p-4">
                <Bar className="h-4 w-1/2" />
                <Bar className="h-3 w-4/5" />
                <Bar className="h-3 w-3/5" />
              </div>
            ))}
          </div>
        ) : (
          <Rows n={shape === 'list' ? 8 : 5} />
        )}
      </div>
    </div>
  );
}
