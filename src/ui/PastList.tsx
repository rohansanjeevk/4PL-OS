// A prospect's shipment list in the app (#1405): the check itself is LateCheck.tsx, which takes no kernel so that a public page can
// use it too. This gives it the time, the made-up list where that may be used, and the way on to the tracking updates.
import { useKernel } from '@/kernel/kernel';
import { PageHead } from './bits';
import { LateCheck, type LateWords } from './LateCheck';

const WORDS: LateWords = {
  head: <PageHead title="Which shipments came after the promised day" sub="From one list with a row for each shipment. The file stays in this browser: nothing is saved to your workspace or sent anywhere." />,
  who: { label: 'Company, for the report', hint: 'Their name, if you like' },
  sample: 'Try a made-up list',
  updates: 'Add your tracking updates to see that',
};

export function PastList({ onUpdates }: { onUpdates: () => void }) {
  const k = useKernel();
  return <LateCheck now={k.now} samples={k.canSimulate} words={WORDS} onUpdates={onUpdates} />;
}
