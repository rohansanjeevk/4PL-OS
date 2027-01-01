import { rateMoney } from '@/kernel/intl';
import { describe, example } from '@/kernel/freetime';
import { useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { AiError, getSample } from '@/kernel/ai';
import { readContractWithClaude, readPdf } from '@/kernel/aitasks';
import { SAMPLE_CONTRACT, draftCards, filterTerms, readByRules, verify, type Reading, type Term, type TermQueue } from '@/kernel/contract';
import { LOC, LOCATIONS, PARTIES, PARTY } from '@/kernel/ref';
import { Btn, cx, Waiting } from './bits';

const toDay = (t?: number) => (t == null ? '' : new Date(t).toISOString().slice(0, 10));
const fromDay = (v: string, end = false) => (v ? Date.parse(`${v}T00:00:00Z`) + (end ? 864e5 - 1 : 0) : undefined);
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';

/** Read a carrier contract into terms, show each beside its passage, and publish rate cards only once a person approves. */
export function ContractReader({ onClose }: { onClose: () => void }) {
  const k = useKernel();
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [reading, setReading] = useState<Reading | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [queue, setQueue] = useState<TermQueue>('all');
  const [choose, setChoose] = useState<{ partyId?: string; from?: string; to?: string; validFrom?: number; validTo?: number }>({});
  const [done, setDone] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async (f: File) => {
    setBusy('Opening the file…');
    setReading(null);
    setNote(null);
    try {
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        const r = await readPdf(f, (s) => setBusy(s));
        if (!r.text.trim()) {
          setNote('This PDF is a scanned image. The reader needs the contract as text so that every term can be checked against its passage; paste the text below or use a PDF with selectable text.');
          setText('');
        } else setText(r.text);
      } else setText(await f.text());
      setName(f.name);
    } catch {
      setNote('The file could not be opened. Paste the text of the contract below instead.');
    } finally {
      setBusy(null);
    }
  };
  const read = async (how: 'claude' | 'rules') => {
    if (!text.trim()) return;
    setDone(null);
    setOff(new Set());
    setQueue('all');
    setChoose({});
    if (how === 'claude') {
      setBusy('Claude is reading the contract…');
      try {
        if (!(await getSample())) throw new AiError('unavailable', '');
        setReading(await readContractWithClaude(text));
        setNote(null);
        return;
      } catch (e) {
        setNote(`Claude could not read it here (${e instanceof AiError && e.code === 'unavailable' ? 'no AI in this environment' : 'the request failed'}), so the rule-based reader was used.`);
      } finally {
        setBusy(null);
      }
    }
    setReading(verify(text, readByRules(text)));
  };
  const terms = useMemo(() => (reading ? reading.terms.filter((t) => !off.has(t.id)) : []), [reading, off]);
  const shownTerms = reading ? filterTerms(reading.terms, queue) : [];
  const draft = useMemo(() => draftCards(terms, choose, k.rateCards), [terms, choose, k.rateCards]);
  const found = {
    partyId: terms.find((t) => t.kind === 'carrier')?.partyId,
    from: terms.find((t) => t.kind === 'lane')?.lane?.from ?? terms.find((t) => t.kind === 'pol')?.place,
    to: terms.find((t) => t.kind === 'lane')?.lane?.to ?? terms.find((t) => t.kind === 'pod')?.place,
    validity: terms.find((t) => t.kind === 'validity'),
  };

  return (
    <section className="border-b-2 border-ink bg-panel" aria-label="Contract reader">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line px-4 py-3">
        <h2 className="text-[15px] font-semibold">Read a carrier contract</h2>
        <span className="max-w-[90ch] text-[12.5px] text-muted">Each term is shown beside the passage it came from. A clause that leaves an amount open is listed, never turned into a number. Nothing is published until you approve it.</span>
        <Btn className="ml-auto" onClick={onClose}>
          Close
        </Btn>
      </div>

      <div className="space-y-2 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept=".pdf,.txt,application/pdf,text/plain" className="hidden" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} aria-label="Contract file" />
          <Btn kind="line" onClick={() => fileRef.current?.click()}>
            Choose a PDF or text file
          </Btn>
          {k.canSimulate && (
            <Btn
              onClick={() => {
                setText(SAMPLE_CONTRACT);
                setName('Sample service contract');
                setReading(null);
                setNote(null);
              }}
            >
              Use the sample contract
            </Btn>
          )}
          {name && <span className="text-[12.5px] text-muted">{name}</span>}
          {busy && <Waiting inline tone="ai" className="text-[12.5px]">{busy}</Waiting>}
        </div>
        <details className="text-[12px] text-muted"><summary>How to enter free time by equipment</summary>
          One clause per line. Day 1 is the first charged day. State import or export, demurrage or detention, port code and equipment. Use included or excluded for weekends and holidays. List excluded dates in port time. Example
          <div className="mono">{example}</div>
        </details>
        <textarea value={text} onChange={(e) => (setText(e.target.value), setReading(null))} rows={reading ? 4 : 9} placeholder="Or paste the contract text here" className="mono w-full rounded-[4px] border border-line bg-raise p-2 text-[16px] sm:text-[12px]" aria-label="Contract text" />
        <div className="flex flex-wrap items-center gap-2">
          <Btn kind="solid" disabled={!text.trim() || !!busy} onClick={() => read('claude')}>
            Read with Claude
          </Btn>
          <Btn kind="line" disabled={!text.trim() || !!busy} onClick={() => read('rules')}>
            Read with rules only
          </Btn>
          <span className="text-[12px] text-muted">Claude's reading is checked: a quoted passage that is not in the text, or an amount not in its passage, is rejected.</span>
        </div>
        {note && <p className="rounded-[4px] bg-amberbg px-3 py-1.5 text-[12.5px] text-amber">{note}</p>}
      </div>

      {reading && (
        <div className="border-t border-line px-4 py-3">
          {reading.injection && (
            <p className="mb-2 rounded-[4px] bg-redbg px-3 py-1.5 text-[12.5px] text-red">
              The document contains text addressed to an automated reader, which was not followed: “{reading.injection.slice(0, 160)}”
            </p>
          )}
          <h3 className="text-[13px] font-semibold">
            {reading.terms.length} terms read {reading.by === 'claude' ? 'by Claude, each checked against the text' : 'by the rule-based reader'}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            {(
              [
                ['money', 'Money', 'Queue: contract terms about money'],
                ['freetime', 'Free time', 'Queue: contract terms about free time'],
                ['parties', 'Who, where and when', 'Queue: contract terms about who, where and when'],
                ['all', 'All terms', 'Queue: every contract term read'],
              ] as [TermQueue, string, string][]
            ).map(([v, label, aria]) => (
              <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted">
              Showing {shownTerms.length} of {reading.terms.length}
            </span>
          </div>
          {!shownTerms.length ? (
            <p className="mt-1.5 text-[12.5px] text-muted">No terms in this queue.</p>
          ) : (
          <div className="overflow-x-auto">
          <table className="mt-1.5 w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="text-[11.5px] text-muted">
                <th className="w-8 border-b border-line px-2 py-1 text-left font-medium">Use</th>
                <th className="w-[34%] border-b border-line px-2 py-1 text-left font-medium">Term</th>
                <th className="border-b border-line px-2 py-1 text-left font-medium">Where it says so</th>
              </tr>
            </thead>
            <tbody>
              {shownTerms.map((t) => (
                <tr key={t.id} className={cx('align-top', off.has(t.id) && 'opacity-50')}>
                  <td className="border-b border-line2 px-2 py-1.5">
                    <input type="checkbox" checked={!off.has(t.id)} onChange={(e) => setOff((s) => { const n = new Set(s); if (e.target.checked) n.delete(t.id); else n.add(t.id); return n; })} aria-label={`Use ${t.label}`} className="h-4 w-4 accent-[var(--ink)]" />
                  </td>
                  <td className="border-b border-line2 px-2 py-1.5 font-medium">{t.label}</td>
                  <td className="border-b border-line2 px-2 py-1.5">
                    <Passage text={text} t={t} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          )}
          {reading.unclear.length > 0 && (
            <>
              <h3 className="mt-3 text-[13px] font-semibold">Not turned into terms ({reading.unclear.length})</h3>
              <p className="text-[12px] text-muted">These passages carry an amount or a condition that could not be read with confidence. Settle them with the carrier, or enter them on the card by hand after publishing.</p>
              <ul className="mt-1 space-y-1 text-[12.5px]">
                {reading.unclear.map((u, i) => (
                  <li key={i} className="rounded-[4px] border border-line bg-raise px-2.5 py-1.5">
                    <span className="mono text-[12px]">“{u.passage}”</span>
                    <div className="text-[12px] text-amber">{u.why}</div>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3 className="mt-3 text-[13px] font-semibold">What will be published</h3>
          <div className="mt-1 flex flex-wrap items-end gap-3 text-[12px] text-muted">
            <label>
              Carrier
              <select className={cx(field, 'mt-0.5 block')} value={choose.partyId ?? found.partyId ?? ''} onChange={(e) => setChoose({ ...choose, partyId: e.target.value || undefined })}>
                <option value="">Not stated: choose</option>
                {PARTIES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            {(['from', 'to'] as const).map((w) => (
              <label key={w}>
                {w === 'from' ? 'Lane from' : 'Lane to'}
                <select className={cx(field, 'mt-0.5 block max-w-[200px]')} value={choose[w] ?? found[w] ?? ''} onChange={(e) => setChoose({ ...choose, [w]: e.target.value || undefined, ...(w === 'from' ? { to: choose.to ?? found.to } : { from: choose.from ?? found.from }) })}>
                  <option value="">Not stated: choose</option>
                  {[...LOCATIONS].sort((a, b) => a.name.localeCompare(b.name)).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              Valid from
              <input type="date" className={cx(field, 'mt-0.5 block')} value={toDay(choose.validFrom ?? found.validity?.from)} onChange={(e) => setChoose({ ...choose, validFrom: fromDay(e.target.value) })} />
            </label>
            <label>
              Valid to
              <input type="date" className={cx(field, 'mt-0.5 block')} value={toDay(choose.validTo ?? found.validity?.to)} onChange={(e) => setChoose({ ...choose, validTo: fromDay(e.target.value, true) })} />
            </label>
          </div>
          {draft.missing.length > 0 ? (
            <p className="mt-2 text-[12.5px] text-amber">Before anything can be published, supply {draft.missing.join(', ')}.</p>
          ) : (
            <ul className="mt-2 space-y-1 text-[12.5px]">
              {draft.cards.map((c) => (
                <li key={c.id} className="rounded-[4px] border border-line bg-raise px-2.5 py-1.5">
                  <span className="font-medium">
                    {PARTY[c.partyId]?.name} · {LOC[c.from]?.name} → {LOC[c.to]?.name}
                  </span>{' '}
                  <span className="text-muted">
                    · version {c.version}
                    {c.version > 1 ? ' (replaces the current card)' : ''} · {Object.entries(c.base).map(([e, v]) => `${rateMoney(v, c.ccy)} per ${e === '*' ? c.basis : e}`).join(', ')}
                    {c.charges.length ? ` · ${c.charges.length} surcharge${c.charges.length === 1 ? '' : 's'}` : ''}
                    {c.containerTerms?.map(t => <span key={describe(t)}> · {describe(t)}</span>)}
                    {c.demurrage ? ` · demurrage ${c.demurrage.freeDays} days free` : ''}
                    {c.detention ? ` · detention ${c.detention.freeDays} days free` : ''} · valid {toDay(c.validFrom)} to {toDay(c.validTo)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Btn
              kind="solid"
              disabled={!draft.cards.length || !k.canWrite || !k.isAdmin || !!busy}
              title={!k.isAdmin ? 'Only an admin can publish rate cards' : undefined}
              onClick={async () => {
                setBusy('Publishing…');
                try {
                  await k.publishCards(draft.cards.map((c) => ({ ...c, source: name || 'Pasted contract text' })));
                  setDone(`Published ${draft.cards.length} rate card${draft.cards.length === 1 ? '' : 's'}. Freight audit checks invoices against ${draft.cards.length === 1 ? 'it' : 'them'} from now on, and the demurrage clock uses the free time.`);
                } finally {
                  setBusy(null);
                }
              }}
            >
              Approve and publish {draft.cards.length || ''} rate card{draft.cards.length === 1 ? '' : 's'}
            </Btn>
            {done && <span className="text-[12.5px] text-ok">{done}</span>}
          </div>
        </div>
      )}
    </section>
  );
}

/** The passage with a little of the text around it, so a reader can see it in place. */
function Passage({ text, t }: { text: string; t: Term }) {
  if (t.at < 0) return <span className="mono text-[12px]">“{t.evidence}”</span>;
  const len = Math.min(text.length - t.at, t.evidence.length + 40);
  // the passage's own length in the original text (spacing may differ from the quote)
  let end = t.at,
    seen = 0;
  const want = t.evidence.replace(/\s+/g, '').length;
  while (end < text.length && seen < want) {
    if (!/\s/.test(text[end])) seen++;
    end++;
  }
  void len;
  const before = text.slice(Math.max(0, t.at - 50), t.at).replace(/\s+/g, ' ');
  const after = text.slice(end, end + 40).replace(/\s+/g, ' ');
  return (
    <span className="text-[12px] leading-[1.5] text-muted">
      {t.at > 50 && '…'}
      {before}
      <mark className="rounded-[2px] bg-aibg px-0.5 text-ink">{text.slice(t.at, end).replace(/\s+/g, ' ')}</mark>
      {after}
      {end + 40 < text.length && '…'}
    </span>
  );
}
