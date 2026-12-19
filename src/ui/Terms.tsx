// Lesson text with its glossary links (#542): a linked term is underlined with dots; clicking it shows what it
// means in plain words, under the text.
import { useState } from 'react';
import { splitTerms, type Term } from '@/kernel/glossary';
import { cx } from './bits';

export function Terms({ text, className }: { text: string; className?: string }) {
  const [open, setOpen] = useState<Term | null>(null);
  const parts = splitTerms(text);
  return (
    <span className={className}>
      {parts.map((p, i) =>
        p.term ? (
          <button
            key={i}
            type="button"
            onClick={() => setOpen(open?.term === p.term!.term ? null : p.term!)}
            title={p.term.plain}
            aria-expanded={open?.term === p.term.term}
            className={cx('cursor-help underline decoration-dotted underline-offset-2 hover:text-ai', open?.term === p.term.term && 'text-ai')}
          >
            {p.text}
          </button>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
      {open && (
        <span role="note" aria-label={`What “${open.term}” means`} className="mt-1 block rounded-[4px] border border-line bg-raise px-2 py-1 text-[12px] leading-[1.4]">
          <span className="font-semibold">{open.term}:</span> {open.plain}
        </span>
      )}
    </span>
  );
}
