import { useState } from 'react';
import { DOC_LABEL, FIELD_LABEL, type Doc } from '@/kernel/docs';
import { hasUnresolvedHs } from '@/kernel/docEvidence';
import { compareDocumentSet, filterDifferences, suggestHs, type DifferenceQueue } from '@/kernel/exporter';
import { dutyOn } from '@/kernel/landed';
import { LOC } from '@/kernel/ref';
import { dutyTable } from '@/kernel/sources';
import { tariffBook, tariffDate } from '@/kernel/tariff';
import type { ShipmentState } from '@/kernel/types';
import { useKernel } from '@/kernel/kernel';
import { cx } from './bits';

/** A read-only working pack; the classification is chosen by a person and is not saved to the shipment. */
export function ExporterPack({ s, docs }: { s: ShipmentState; docs: Doc[] }) {
  const k = useKernel();
  const [description, setDescription] = useState('');
  const [selected, setSelected] = useState('');
  const [assessable, setAssessable] = useState('');
  const [queue, setQueue] = useState<DifferenceQueue>('all');
  const live = k.workspace === 'live';
  const book = tariffBook(k.events, live);
  const table = dutyTable({ events: k.events, live });
  const suggestions = suggestHs(description, book.current);
  const differences = compareDocumentSet(docs);
  const shown = filterDifferences(differences, queue);
  const missing = (['INVOICE', 'PACKING_LIST', 'SHIPPING_BILL'] as const).filter((kind) => !docs.some((d) => d.kind === kind)).map((kind) => DOC_LABEL[kind]);
  if (!docs.some((d) => d.kind === 'BL' || d.kind === 'AWB')) missing.push('Bill of lading or air waybill');
  const origin = LOC[s.plan.origin]?.country;
  const destination = LOC[s.plan.destination]?.country;
  const into = origin && destination && origin !== destination ? destination : null;
  const needsHsReview = hasUnresolvedHs(docs);
  const rate = selected && into && !needsHsReview && (!live || !table.simulated) ? table.rate(selected, into) : null;
  const amount = Number(assessable);
  const estimated = rate && assessable.trim() && Number.isFinite(amount) && amount > 0 ? dutyOn(amount, rate) : null;
  const money = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;
  return (
    <section aria-label="Exporter document pack" className="space-y-2 rounded-[5px] border border-line px-3 py-2 text-[12.5px]">
      <h3 className="font-semibold">Exporter document pack</h3>
      {missing.length > 0 && <p className="text-muted">Not attached: {missing.join(', ')}. Only fields read with passages can be compared.</p>}
      {docs.length < 2 ? <p className="text-muted">Attach at least two documents to compare them.</p> : differences.length === 0 ? <p className="text-muted">No differences found among fields with passages in both documents. Missing fields were not checked.</p> : (
        <>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['quantity', 'Quantity', 'Queue: document differences about quantity'],
                ['terms', 'Value and terms', 'Queue: document differences about value and terms'],
                ['parties', 'Parties', 'Queue: document differences about the parties'],
                ['hs', 'HS codes', 'Queue: document differences about HS codes'],
                ['all', 'All differences', 'Queue: every document difference'],
              ] as const
            ).map(([v, label, aria]) => (
              <button key={v} type="button" aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-raise' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted">
              {shown.length} of {differences.length} shown
            </span>
          </div>
          <ul className="space-y-2">
            {shown.map((d, i) => <li key={i} className="rounded border border-line2 p-2"><strong>{FIELD_LABEL[d.field]}</strong><p>{DOC_LABEL[d.first.kind]} ({d.first.document}): {d.first.value} — “{d.first.evidence}”</p><p>{DOC_LABEL[d.second.kind]} ({d.second.document}): {d.second.value} — “{d.second.evidence}”</p></li>)}
            {!shown.length && <li className="text-muted">No differences in this queue.</li>}
          </ul>
        </>
      )}
      <label className="block">Goods description for a classification suggestion
        <input className="mt-1 block w-full rounded border border-line bg-bg p-1" value={description} onChange={(e) => { setDescription(e.target.value); setSelected(''); }} />
      </label>
      {!book.current ? <p className="text-muted">Import a tariff schedule with descriptions to find suggestions.</p> : <p className="text-muted">{book.current.sample ? 'Simulated tariff, made up for practice. ' : ''}Suggestions search the imported Indian tariff ({book.current.source}, {tariffDate(book.current.asOf)}). Keyword match is not a probability or a customs classification; a person must check it.</p>}
      {suggestions.length > 0 && <ul className="space-y-1">{suggestions.map((x) => <li key={x.code}><button type="button" className="underline" onClick={() => setSelected(x.code)} aria-pressed={selected === x.code}>{x.code}</button> — {x.description} ({x.confidence} keyword match: {x.terms.join(', ')})</li>)}</ul>}
      {description.trim() && book.current && !suggestions.length && <p className="text-muted">No description in the imported tariff matched those words.</p>}
      {selected && <div className="space-y-1"><p>Selected for this estimate: {selected}. This does not save a code to the shipment.</p>
        {needsHsReview ? <p className="text-muted">A document has HS codes that need review. No duty is estimated from a partial list.</p> : !into ? <p className="text-muted">Origin or destination is unknown, or both are in the same country. No import duty is estimated.</p> : !rate ? <p className="text-muted">No connected duty rate for this code into {destination}. The imported Indian tariff is not a foreign duty schedule.</p> : <>
          <p>Estimated rate for {destination}: basic duty {pct(rate.bcd)}, surcharge {pct(rate.sws)} of basic duty, IGST {pct(rate.igst)}. {table.label}. {rate.note ?? ''}</p>
          <label>Assessable value in INR, entered for this estimate <input className="ml-2 w-36 rounded border border-line bg-bg p-1" inputMode="decimal" value={assessable} onChange={(e) => setAssessable(e.target.value)} /></label>
          {estimated && <p>Estimated basic duty {money(estimated.bcdInr)}, surcharge {money(estimated.swsInr)}, IGST {money(estimated.igstInr)}. Other duties, reliefs and specific rates may not be covered; check the tariff and obtain professional advice.</p>}
        </>}
      </div>}
      <p className="text-muted">No customs filing or automatic classification. The compliance check on this page remains separate.</p>
    </section>
  );
}

