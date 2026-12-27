import { useEffect, useRef, useState } from 'react';
import { Spin } from '../bits';

export function FreightView({ yard }: { yard: boolean }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const host = useRef<HTMLDivElement>(null);
  const name = yard ? 'yard' : 'dock';
  useEffect(() => {
    const el = host.current;
    if (!open || !el) return;
    let active = true;
    let close: (() => void) | undefined;
    setMessage('Loading models…');
    void import('./view').then(({ showFreight }) => {
      if (active) close = showFreight(el, yard, setMessage);
    }).catch(() => {
      if (active) setMessage('This browser could not open the 3D view.');
    });
    return () => {
      active = false;
      close?.();
    };
  }, [open, yard]);
  return (
    <div className="my-2 text-[12px]">
      <button className="rounded border border-line px-2 py-1 hover:bg-hover" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Close' : 'Show'} simulated 3D {name}
      </button>
      {open && (
        <>
          <p className="my-1 text-muted">Simulated example. This layout does not show live positions. Drag to turn and scroll to zoom.</p>
          <div role="status" className="flex items-center gap-2">
            {message.endsWith('…') && <Spin />}
            {message}
          </div>
          <div ref={host} role="img" aria-label={'Simulated ' + name} className="h-[360px] w-full cursor-grab overflow-hidden rounded" />
        </>
      )}
    </div>
  );
}
