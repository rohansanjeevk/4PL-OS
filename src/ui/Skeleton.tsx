// What a screen shows while its file is on its way (#1073): the outline of what is coming, so nothing jumps when it
// lands. It appears only after a moment, so a quick screen never flashes grey.
import { cx } from './bits';

export type Shape = 'lines' | 'list' | 'figures' | 'cards' | 'map';

const Bar = ({ className }: { className: string }) => <div className={cx('rounded-label bg-sel', className)} />;
const widths = ['w-3/5', 'w-2/5', 'w-1/2', 'w-1/3', 'w-3/5', 'w-2/5', 'w-1/2', 'w-1/3'];

function Head() {
  return (
    <div className="space-y-2 border-b border-line bg-panel px-5 pb-3 pt-4">
      <Bar className="h-5 w-64 max-w-[70%]" />
      <Bar className="h-3 w-96 max-w-[85%]" />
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

export function Skeleton({ shape = 'lines', label = 'Loading…' }: { shape?: Shape; label?: string }) {
  return (
    <div role="status" className={cx('animate-fade [animation-delay:150ms]', shape !== 'lines' && 'h-full overflow-hidden')}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className={shape === 'map' ? 'h-full' : undefined}>
        {shape === 'lines' ? (
          <div className="space-y-2.5 p-5">
            <Bar className="h-3 w-2/5" />
            <Bar className="h-3 w-3/5" />
            <Bar className="h-3 w-1/3" />
          </div>
        ) : shape === 'map' ? (
          <div className="grid h-full place-items-center bg-panel">
            <div className="aspect-square h-[min(60%,420px)] rounded-full border border-line bg-sel" />
          </div>
        ) : (
          <>
            <Head />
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
          </>
        )}
      </div>
    </div>
  );
}
