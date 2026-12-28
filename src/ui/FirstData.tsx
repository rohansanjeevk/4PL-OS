// What fills an empty screen (#1549). The simulator, the demo data and practice history exist only in the sandbox, so Live
// names what works there: bring in shipments, or wait for them to deliver.
import { useKernel } from '@/kernel/kernel';
import { Btn } from './bits';
import { openTab } from './paths';
import { useUi } from './Shell';

export function FirstData({ practice, widen }: { /** said in the sandbox */ practice: React.ReactNode; /** the range control on this screen, when it has one: "Widen the window" */ widen?: string }) {
  const k = useKernel();
  const ui = useUi();
  if (k.canSimulate) return <>{practice}</>;
  if (k.list.length + k.archived.size) return <>{widen ? `${widen}, or wait: this` : 'This'} fills in as your shipments deliver.</>;
  return (
    <>
      No shipments have been brought in yet.
      <span className="mt-3 block">
        <Btn kind="solid" onClick={() => (openTab('intake', 'connect'), ui.go('intake'))}>
          Connect your data
        </Btn>
      </span>
    </>
  );
}
