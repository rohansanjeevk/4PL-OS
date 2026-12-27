import { useEffect, useState } from 'react';

/** The width of an element as it changes, for a drawing laid out in real pixels so its text keeps its size (#1079). */
export function useWidth<T extends HTMLElement = HTMLDivElement>(start = 900) {
  const [el, ref] = useState<T | null>(null);
  const [w, setW] = useState(start);
  useEffect(() => {
    if (!el) return;
    const read = () => el.clientWidth && setW(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, w] as const;
}
