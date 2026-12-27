// Opens the receipt of one thing an agent did or proposed: an everyday proposal (#1383), a carrier booking or an ops room move (#1451).
import { lazy, Suspense, useState } from 'react';
import type { ReceiptFor } from './Receipt';
import { Btn } from './bits';

const Receipt = lazy(() => import('./Receipt').then((m) => ({ default: m.Receipt })));

export function ReceiptButton({ of, title, plain }: { of: ReceiptFor; title: string; plain?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {plain ? (
        <button type="button" aria-label={`Receipt: ${title}`} className="text-ai hover:underline" onClick={() => setOpen(true)}>
          Receipt
        </button>
      ) : (
        <Btn onClick={() => setOpen(true)}>
          Receipt<span className="sr-only">: {title}</span>
        </Btn>
      )}
      {open && (
        <Suspense fallback={null}>
          <Receipt of={of} title={title} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
