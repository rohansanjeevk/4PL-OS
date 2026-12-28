// The picture above a carrier invoice (#1506), in a look that has one. The price steps and the lines under it are the same in
// every look and hold the same figures, so when the scene cannot be drawn they are simply all there is.
import type { InvoiceState } from '@/kernel/audit';
import { OrElse, sceneFile, useLookName, useScene } from './scenes/load';

const WATER = sceneFile<{ inv: InvoiceState }>(() => import('./scenes/WaterInvoice'));

export function InvoiceScene({ inv }: { inv: InvoiceState }) {
  // The Mix has The Waterline everywhere but here, where it is Engraved Ledger; a credit note is not a bill
  const has = useLookName() === 'waterline' && inv.total > 0;
  const Scene = useScene(WATER, has, false);
  if (!has || Scene === 'none') return null;
  if (Scene === 'waiting') return <div data-testid="water-invoice-space" className="h-[241px] border-b border-line sm:h-[224px]" />;
  return (
    <OrElse instead={null}>
      <Scene inv={inv} />
    </OrElse>
  );
}
