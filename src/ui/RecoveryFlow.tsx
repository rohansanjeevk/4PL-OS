// Freight audit → Recoveries → Where it went (#1076): money asked back from carriers, by type, and what came of it.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { recoveryFlow } from '@/kernel/moneyflow';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { PARTY } from '@/kernel/ref';
import { STATUS_LABEL, typeLabel, type RecoveryState } from '@/kernel/recovery';
import { Empty } from './bits';
import { FlowChart, FlowList, FlowTable, inrText, type Pick } from './FlowChart';

const TONE = { raised: 'var(--amber)', acknowledged: 'var(--amber)', agreed: 'var(--s1)', realised: 'var(--ok)', short: 'var(--faint)', rejected: 'var(--red)', 'written-off': 'var(--faint)' };
const UNIT: [string, string] = ['case', 'cases'];

export function RecoveryFlow({ cases, onOpen }: { cases: RecoveryState[]; onOpen: (caseId: string) => void }) {
  const k = useKernel();
  const f = useMemo(() => recoveryFlow(cases), [cases]);
  const byId = useMemo(() => new Map(cases.map((c) => [c.id, c])), [cases]);
  const [pick, setPick] = useState<Pick>({});
  if (!f.bands.length)
    return (
      <Empty title="Nothing asked back yet">
        <p>Once a case is opened, this shows what was asked back by type and what came of it. Open cases from the Ledger.</p>
      </Empty>
    );
  const back = f.targets.find((t) => t.id === 'realised')?.inr ?? 0;
  return (
    <div className="max-w-[1180px] space-y-5 px-5 pb-8 pt-4" data-testid="recovery-flow">
      <div>
        <h2 className="text-section font-semibold">
          {inrText(back)} of {inrText(f.inr)} asked has come back
        </h2>
        <p className="mt-0.5 text-body text-muted" title={OTHER_DEFINITIONS.moneyFlow.definition}>
          Every case since the start{k.workspace === 'sandbox' ? ', simulated in the sandbox' : ''}, in rupees at the rate on the day.
        </p>
      </div>
      <FlowChart flow={f} tone={TONE} heads={['Asked back, by type', 'What came of it']} unit={UNIT} name="Money asked back from carriers, from its type to what came of it" pick={pick} onPick={setPick} />
      <FlowList
        key={`${pick.from}>${pick.to}`}
        flow={f}
        pick={pick}
        title="Largest amounts asked back"
        unit={UNIT}
        onOpen={onOpen}
        row={(id) => {
          const c = byId.get(id);
          return c ? { name: PARTY[c.partyId]?.name ?? c.partyId, ref: c.ref ?? c.id, note: `${typeLabel(c.type)}, ${STATUS_LABEL[c.status].toLowerCase()}` } : null;
        }}
      />
      <FlowTable flow={f} head="Type" total={{ label: 'Asked back', inr: f.inr }} />
    </div>
  );
}
