// The ring round the part of the screen a guide step or a lesson step is about (#118, #542).
import { useEffect, useState } from 'react';
import { findTarget } from './guideTarget';

/** The ring round the part a step is about. It follows the element as the page moves. */
export function Spotlight({ spec, k }: { spec?: string; k: number }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!spec) return void setRect(null);
    let scrolled = false;
    const tick = () => {
      const el = findTarget(spec);
      if (el && !scrolled) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        scrolled = true;
      }
      setRect(el ? el.getBoundingClientRect() : null);
    };
    tick();
    const id = setInterval(tick, 300);
    return () => clearInterval(id);
  }, [spec, k]);
  if (!rect || rect.width === 0) return null;
  const pad = 4;
  return (
    <div
      aria-hidden
      data-testid="guide-spotlight"
      className="pointer-events-none fixed z-[60] rounded-[6px] border-2 border-ai transition-all duration-200"
      style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: Math.min(rect.height + pad * 2, window.innerHeight - rect.top + pad), boxShadow: '0 0 0 4px rgba(99,102,241,0.18)' }}
    />
  );
}

