// The made-up example was asked for while a person's own files are open (#2160): asked in place before theirs are replaced. It comes to
// the person and has the focus; when they keep theirs, the focus goes to the next control, which is their own file's.
import { useEffect, useRef } from 'react';
import { Btn } from './bits';

/** `of`: counted up with each press, so a second press brings the question back into view. */
export function OwnOpen({ of, ask, keep, made, onKeep, onMade }: { of: number; ask: string; keep: string; made: string; onKeep: () => void; onMade: () => void }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    at.current?.scrollIntoView({ block: 'center' });
    at.current?.focus({ preventScroll: true });
  }, [of]);
  const kept = () => {
    const el = at.current;
    const after = [...document.querySelectorAll<HTMLElement>('main :is(button, input, a, summary, select):not(:disabled)')].find((x) => el && !el.contains(x) && el.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
    after?.focus({ preventScroll: true });
    onKeep();
  };
  return (
    <div ref={at} tabIndex={-1} role="group" aria-labelledby="own-open" className="rounded-card border border-line bg-amberbg px-4 py-3 outline-none" data-testid="own-open">
      <p id="own-open" className="text-body font-medium">{ask}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn kind="solid" className="max-sm:!min-h-11" onClick={kept}>{keep}</Btn>
        <Btn kind="line" className="max-sm:!min-h-11" onClick={onMade}>{made}</Btn>
      </div>
    </div>
  );
}
