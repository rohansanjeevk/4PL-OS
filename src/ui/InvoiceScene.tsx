// The picture above a carrier invoice (#1506), in a look that has one. The price steps and the lines under it are the same in
// every look and hold the same figures, so when the scene cannot be drawn they are simply all there is.
import type { InvoiceState } from '@/kernel/audit';
import { OrElse, sceneFile, useLookName, useScene } from './scenes/load';
import { rulings, sceneHeight } from './viz/rulingLayout';

type Props = { inv: InvoiceState };
const WATER = sceneFile<Props>(() => import('./scenes/WaterInvoice'));
const ENGRAVED = sceneFile<Props>(() => import('./scenes/EngravedInvoice'));

export function InvoiceScene({ inv }: Props) {
  const look = useLookName();
  const bill = inv.total > 0; // a credit note is not a bill
  if (bill && look === 'waterline') return <Shown key="water" file={WATER} inv={inv} space="h-[265px] sm:h-[227px]" />;
  // The Mix has The Waterline everywhere but here, where a bill is checked the way money is printed
  if (bill && (look === 'engraved' || look === 'mix')) return <Shown key="engraved" file={ENGRAVED} inv={inv} space="h-[var(--narrow)] sm:h-[var(--wide)]" />;
  return null;
}

function Shown({ file, inv, space }: Props & { file: typeof WATER; space: string }) {
  const Scene = useScene(file, true, false);
  if (Scene === 'none') return null;
  if (Scene === 'waiting') {
    const rows = rulings(inv).rows.length;
    return <div data-testid="invoice-space" className={`border-b border-line ${space}`} style={{ '--narrow': `${sceneHeight(rows, true)}px`, '--wide': `${sceneHeight(rows, false)}px` } as React.CSSProperties} />;
  }
  return (
    <OrElse instead={null}>
      <Scene inv={inv} />
    </OrElse>
  );
}
