// Freight audit → Invoices → Where the money goes (#1076). Loads when it is opened.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { invoiceFlow } from '@/kernel/moneyflow';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { PARTY } from '@/kernel/ref';
import { FlowChart, FlowList, FlowTable, inrText, shareText, type Pick } from './FlowChart';

const TONE = { open: 'var(--amber)', dispute: 'var(--s1)', credit: 'var(--ok)', cut: 'var(--ok)', approved: 'var(--faint)' };
const UNIT: [string, string] = ['invoice', 'invoices'];

export function MoneyFlow({ onOpen }: { onOpen: (invoiceId: string) => void }) {
  const k = useKernel();
  const f = useMemo(() => invoiceFlow(k.invoices), [k.invoices]);
  const byId = useMemo(() => new Map(k.invoices.map((i) => [i.id, i])), [k.invoices]);
  const [pick, setPick] = useState<Pick>({});
  const q = f.questioned;
  const open = q.targets.find((t) => t.id === 'open')?.inr ?? 0;
  return (
    <div className="max-w-[1180px] space-y-5 px-5 pb-8 pt-4" data-testid="money-flow">
      <div>
        <h2 className="text-section font-semibold">
          {q.bands.length ? `${inrText(q.inr)} of ${inrText(f.billedInr)} billed was questioned` : `All ${inrText(f.billedInr)} billed matches the contract or was accepted`}
        </h2>
        <p className="mt-0.5 text-body text-muted" title={OTHER_DEFINITIONS.moneyFlow.definition}>
          {q.bands.length ? (Math.abs(open - q.inr) < 0.5 ? 'All of it is still open. ' : open >= 0.5 ? `${inrText(open)} of it is still open. ` : 'None of it is still open. ') : ''}
          {f.invoices} carrier invoice{f.invoices === 1 ? '' : 's'}{f.simulated ? `, ${f.simulated === f.invoices ? 'all' : f.simulated} simulated` : ''}. Other currencies are in rupees at the app’s exchange rates.
        </p>
      </div>
      {q.bands.length > 0 && (
        <>
          <FlowChart flow={q} tone={TONE} whole={{ inr: f.billedInr, label: 'Billed', rest: 'Not questioned' }} heads={['Why it was questioned', 'Where it stands']} unit={UNIT} name="Questioned freight, from the reason to where it stands" pick={pick} onPick={setPick} />
          <FlowList
            key={`${pick.from}>${pick.to}`}
            flow={q}
            pick={pick}
            title="Largest questioned amounts"
            unit={UNIT}
            onOpen={onOpen}
            row={(id) => {
              const i = byId.get(id);
              return i ? { name: PARTY[i.partyId]?.name ?? i.partyId, ref: i.number, note: i.status } : null;
            }}
          />
        </>
      )}
      <FlowTable
        flow={q}
        head="Why it was questioned"
        extra={f.settled.sources.map((s) => ({ label: s.label, inr: s.inr, note: f.settled.bands.filter((b) => b.from === s.id).map((b) => `${inrText(b.inr)} ${f.settled.targets.find((t) => t.id === b.to)!.label.toLowerCase()}`).join(', ') }))}
        total={{ label: 'Billed', inr: f.billedInr }}
      />
      {q.bands.length > 0 && (
        <p className="max-w-[90ch] text-small text-muted">
          Of the questioned money, {inrText(f.overbilledInr)} is overbilling caught ({shareText(f.overbilledInr, f.billedInr)} of what was billed); the rest lacked evidence or a shipment. Approved as billed means nothing came off. Money asked back after that is followed under Recoveries.
        </p>
      )}
    </div>
  );
}
