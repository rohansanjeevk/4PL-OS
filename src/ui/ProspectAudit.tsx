// Free invoice audit for a prospect (#486), in Freight audit: the check itself is InvoiceCheck.tsx, which the public page uses too
// (#1621); here it speaks of the prospect, and offers the sample files in the sandbox. Nothing is written: the prospect's files
// stay in this page and reach no event, store or server.
import { useKernel } from '@/kernel/kernel';
import { InvoiceCheck, type CheckWords } from './InvoiceCheck';
import { Intro, PageHead } from './bits';

const WORDS: CheckWords = {
  head: (
      <PageHead
        title="Free invoice audit for a prospect"
        sub={
          <Intro className="" more="The report lists what was billed above the contract, billed twice, billed with no contract basis or taxed wrongly, with the evidence for each line, and what could not be checked and why. Reloading or closing the page clears the files.">
            Load about six months of a prospect’s carrier invoices and rate cards to get a recovery report. Their files stay in this browser: nothing is saved to your workspace or sent anywhere.
          </Intro>
        }
      />
  ),
  area: 'Prospect audit',
  who: { label: 'Prospect', hint: 'Their company name, for the report', name: 'Prospect name', none: 'the prospect' },
  sample: 'Try the sample prospect',
  clear: 'Clear their files',
  made: 'Sample prospect: every carrier, invoice and rate in it is made up for practice.',
  needs: 'Needs the invoices and the rate cards; the shipment export is optional.',
  failed: 'The audit could not finish. Check the file problems shown and try again. If it still cannot finish, ask your administrator for help.',
};

// a team that ships its own goods checks its own bills (#1624)
const OWN: CheckWords = {
  ...WORDS,
  head: (
    <PageHead
      title="Check your freight invoices"
      sub="Choose your carriers’ invoices and the rates you agreed. The report lists what was billed above them, billed twice or not agreed at all. Your files stay in this browser: nothing is saved to your workspace or sent anywhere."
    />
  ),
  area: 'Your company and files',
  who: { label: 'Your company', hint: 'For the report, if you like', name: 'Your company’s name', none: 'your company' },
  sample: 'Try the sample company',
  clear: 'Clear the files',
  made: 'Sample company: every carrier, invoice and rate in it is made up for practice.',
  shipments: 'One row per shipment and carrier, from your own system. With it, the check also covers billing before delivery, missing proof of delivery and demurrage against the port dates.',
  rateSheet: 'Agreed rates',
};

export function ProspectAudit({ runSample }: { runSample?: number }) {
  const k = useKernel();
  return (
    <div className="scroll-y h-full">
      <InvoiceCheck now={k.now} samples={k.canSimulate ? 'all' : 'none'} words={k.teamKind === 'shipper' ? OWN : WORDS} runSample={runSample} />
    </div>
  );
}
