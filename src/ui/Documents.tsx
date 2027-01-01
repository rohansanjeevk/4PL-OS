import { landedCost } from '@/kernel/landed';
import { CompliancePanel } from './Compliance';
import { ExporterPack } from './ExporterPack';
import { MadeDocs } from './MadeDocs';
import { CustomsFiling } from './CustomsFiling';
import { ETradeDocs, Later } from './screens';
import { dutyTable } from '@/kernel/sources';
import { tariffBook } from '@/kernel/tariff';
import { conv } from '@/kernel/audit';
import { useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { AiError, getSample } from '@/kernel/ai';
import { readDocWithClaude, readPdf } from '@/kernel/aitasks';
import { sha256 } from '@/kernel/chain';
import { DOC_LABEL, FIELD_LABEL, filterMismatches, mismatches, readDocByRules, sampleDoc, type Doc, type DocKind, type FieldKey, type Mismatch, type MismatchQueue } from '@/kernel/docs';
import { hsReviewProblem, type HsReviewReason } from '@/kernel/docEvidence';
import type { ShipmentState } from '@/kernel/types';
import { Btn, Chevron, cx, Waiting } from './bits';
import { day } from './format';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';

/** The shipment's documents: attach and read one, see what it says, and settle each difference from the booking. */
export function Documents({ s, canWrite }: { s: ShipmentState; canWrite: boolean }) {
  const k = useKernel();
  const docs = k.docs.get(s.id) ?? [];
  const mm = mismatches(s, docs, k.docDecisions);
  const [adding, setAdding] = useState(false);
  const [queue, setQueue] = useState<MismatchQueue>('all');
  const open = filterMismatches(mm, 'to-settle');
  const shown = filterMismatches(mm, queue);
  return (
    <div className="space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12.5px] text-muted">
          {docs.length ? `${docs.length} document${docs.length === 1 ? '' : 's'} · ${open.length ? `${open.length} difference${open.length === 1 ? '' : 's'} from the booking to settle` : 'no open differences'}` : 'No documents yet.'}
        </span>
        {canWrite && !adding && (
          <Btn kind="line" className="ml-auto" onClick={() => setAdding(true)}>
            Attach a document
          </Btn>
        )}
      </div>
      {adding && <Attach s={s} onDone={() => setAdding(false)} />}
      <MadeDocs s={s} canWrite={canWrite} />
      {mm.length > 0 && (
        <section>
          <h3 className="text-[12.5px] font-semibold">Differences</h3>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {(
              [
                ['to-settle', 'To settle'],
                ['settled', 'Settled'],
                ['all', 'All differences'],
              ] as const
            ).map(([v, label]) => (
              <button key={v} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted" data-testid="difference-queue-count">
              {shown.length} of {mm.length} shown
            </span>
          </div>
          {!shown.length && <p className="mt-2 text-muted">No differences in this queue.</p>}
          <ul className="mt-1 space-y-1.5">
            {shown.map((m) => (
              <MismatchRow key={`${m.docId}|${m.field}`} s={s} m={m} canWrite={canWrite} />
            ))}
          </ul>
        </section>
      )}
      <CompliancePanel s={s} />
      <ExporterPack s={s} docs={docs} />
      {docs.length > 0 && <LandedPanel s={s} />}
      <CustomsFiling s={s} canWrite={canWrite} />
      {k.canSimulate && (
        <Later>
          <ETradeDocs s={s} canWrite={canWrite} />
        </Later>
      )}
      {(k.replacedDocs.get(s.id) ?? []).map((r) => (
        <p key={r.doc.id} className="text-small text-muted">
          {r.doc.name} was replaced by {r.byName} on {day(r.at)}. It stays on record, and no check reads it.
        </p>
      ))}
      {docs.map((d) => (
        <DocCard key={d.id} d={d} docs={docs} shipmentId={s.id} canWrite={canWrite} />
      ))}
    </div>
  );
}

const rupees = (v: number | null) => (v == null ? '—' : `₹${Math.round(v).toLocaleString('en-IN')}`);
/** Landed cost (#103): declared goods, contract freight, assumed insurance and estimated duties, side by side. */
function LandedPanel({ s }: { s: ShipmentState }) {
  const k = useKernel();
  const docs = k.docs.get(s.id) ?? [];
  const legInr = (seq: number) => {
    const lc = k.contractFor(s.id, seq);
    return lc.source === 'none' ? null : lc.expected.reduce((a, x) => a + conv(x.amount, x.ccy, 'INR'), 0);
  };
  const live = k.workspace === 'live';
  const table = dutyTable({ events: k.events, live });
  const book = tariffBook(k.events, live);
  const claims = [...(book.claims.get(s.id) ?? [])];
  const at = k.now;
  const l = landedCost(s, docs, legInr, table, { live, claims, at });
  const offered = l.importInto && table.exemptions ? [...new Map(l.hs.flatMap((h) => table.exemptions!(h, l.importInto!, at)).map((x) => [x.id, x] as const)).values()] : [];
  const pct = (f: number) => `${Math.round(f * 10000) / 100}%`;
  const claim = async (id: string, on: boolean) => {
    await k.record({ type: 'DUTY_EXEMPTION_CLAIMED', shipment: s.id, exemptionId: id, claimed: on }, 'tariff', `claim:${s.id}:${id}:${Date.now()}`);
  };
  const row = (label: string, v: number | null, note: string) => (
    <tr className="border-t border-line2">
      <td className="py-1 pr-3">{label}</td>
      <td className="tnum py-1 pr-3 text-right">{rupees(v)}</td>
      <td className="py-1 text-[11.5px] text-muted">{note}</td>
    </tr>
  );
  return (
    <section aria-label="Landed cost" className="rounded-[5px] border border-line px-3 py-2">
      <h3 className="text-[12.5px] font-semibold">Landed cost</h3>
      <table className="mt-1 w-full max-w-[860px] text-[12.5px]">
        <tbody>
          {row('Goods, declared', l.goods?.inr ?? null, l.goods ? `${l.goods.ccy} ${l.goods.amount.toLocaleString('en-IN')} on ${l.goods.doc}` : 'not read yet')}
          {row('Freight to the port of import', l.freightIntlInr, `contract cost, ${l.legsPriced} of ${l.legs} legs priced`)}
          {l.importInto && row('Freight inside the country', l.freightDomesticInr, 'contract cost; not part of the assessable value')}
          {row('Insurance', l.insuranceInr, 'assumed 1.125% of the goods, as customs does when none is declared')}
          {l.importInto && row('Assessable value', l.assessableInr, 'goods + freight to the port + insurance')}
          {l.rate && row('Basic customs duty', l.bcdInr, `${pct(l.rate.bcd)} of the assessable value (HS ${l.rate.hs}: ${l.rate.label})`)}
          {l.rate && row('Social welfare surcharge', l.swsInr, l.rate.sws ? `${pct(l.rate.sws)} of the basic duty` : 'does not apply to this line')}
          {l.rate && row('IGST', l.igstInr, `${pct(l.rate.igst)} of the assessable value plus duties`)}
          {l.dutiesInr != null && (
            <tr className="border-t border-line font-medium">
              <td className="py-1 pr-3">Duties and taxes (estimate)</td>
              <td className="tnum py-1 pr-3 text-right">{rupees(l.dutiesInr)}</td>
              <td className="py-1 text-[11.5px] font-normal text-muted">{table.label}</td>
            </tr>
          )}
        </tbody>
      </table>
      {l.rate?.exemption && (
        <p className="mt-1 text-[12px]" data-testid="landed-exemption">
          Notification {l.rate.exemption.notification} claimed. Without it: basic duty {pct(l.rate.exemption.normal.bcd)}, {l.rate.exemption.normal.sws ? `surcharge ${pct(l.rate.exemption.normal.sws)} of it` : 'no surcharge'}, IGST {pct(l.rate.exemption.normal.igst)}.
        </p>
      )}
      {offered.length > 0 && (
        <fieldset className="mt-1 text-[12px]" aria-label="Exemptions this shipment may claim">
          <legend className="text-muted">Exemptions on file for these codes. One applies only when the shipment claims it; check its condition first.</legend>
          {offered.map((x) => (
            <label key={x.id} className="mr-3 inline-flex items-center gap-1">
              <input type="checkbox" checked={claims.includes(x.id)} disabled={!k.canWrite || !k.can('DUTY_EXEMPTION_CLAIMED')} onChange={(e) => void claim(x.id, e.target.checked)} aria-label={`Claim notification ${x.notification}`} />
              Claim {x.notification}
              {x.slNo ? ` entry ${x.slNo}` : ''}: basic duty {pct(x.bcd)}
              {x.condition ? ` (${x.condition})` : ''}
            </label>
          ))}
        </fieldset>
      )}
      {l.notes.length > 0 && <ul className="mt-1 list-disc pl-5 text-[12px] text-muted">{l.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      <p className="mt-1 text-[11.5px] text-muted">The declared and contract figures are kept apart from the assumed and estimated ones; they are not added into one total.</p>
    </section>
  );
}

function MismatchRow({ s, m, canWrite }: { s: ShipmentState; m: Mismatch; canWrite: boolean }) {
  const k = useKernel();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = ['MBL', 'HBL', 'MAWB', 'HAWB', 'Container', 'PO'].includes(m.field);
  const decide = async (right: 'document' | 'booking') => {
    setBusy(true);
    try {
      await k.decideMismatch(s.id, m, right, note);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className={cx('rounded-[4px] border border-line bg-raise p-2.5 text-[12.5px]', m.decided && 'opacity-70')}>
      <div className="font-medium">{FIELD_LABEL[m.field]}</div>
      <div className="mt-1 grid grid-cols-2 gap-2">
        <div>
          <div className="text-[11px] text-muted">{m.docName}</div>
          <div className={cx('tnum', m.decided?.right === 'document' && 'font-semibold')}>{m.document}</div>
          {m.evidence && <div className="mono mt-0.5 text-[11px] text-muted">“{m.evidence}”</div>}
        </div>
        <div>
          <div className="text-[11px] text-muted">{m.against === 'booking' ? 'Booking' : m.against}</div>
          <div className={cx('tnum', m.decided?.right === 'booking' && 'font-semibold')}>{m.booking}</div>
        </div>
      </div>
      {m.decided ? (
        <div className="mt-1 text-[12px] text-muted">
          Settled {day(m.decided.at)} by {k.nameOf(m.decided.by)}: the {m.decided.right === 'document' ? 'document' : m.against === 'booking' ? 'booking' : m.against} is right{m.decided.note ? `. ${m.decided.note}` : '.'}
        </div>
      ) : (
        canWrite && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <input className={cx(field, 'min-w-0 flex-1')} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label={`Note on ${FIELD_LABEL[m.field]}`} />
            <Btn kind="line" disabled={busy} onClick={() => decide('document')} title={ref ? 'The reference on the shipment is corrected to the document’s' : 'The difference is settled; the booking keeps its figure and the decision is on record'}>
              Document is right
            </Btn>
            <Btn kind="line" disabled={busy} onClick={() => decide('booking')}>
              {m.against === 'booking' ? 'Booking is right' : `${m.against} is right`}
            </Btn>
          </div>
        )
      )}
    </li>
  );
}

function DocCard({ d, docs, shipmentId, canWrite }: { d: Doc; docs: Doc[]; shipmentId: string; canWrite: boolean }) {
  const k = useKernel();
  const [open, setOpen] = useState(false);
  const [replacementId, setReplacementId] = useState('');
  const [reason, setReason] = useState<HsReviewReason | ''>('');
  const [confirmed, setConfirmed] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const keys = Object.keys(d.fields) as FieldKey[];
  const unresolved = !!d.unread?.some((message) => message.startsWith('HS codes:'));
  const choices = docs.filter((other) => !hsReviewProblem(docs, d.id, other.id, 'corrected-document'));
  const replacement = choices.find((other) => other.id === replacementId);
  const savedReplacement = docs.find((other) => other.id === d.hsReview?.replacementId);
  const review = async () => {
    if (!reason || !confirmed) return;
    setReviewBusy(true);
    setReviewError('');
    try {
      await k.reviewDocHs(shipmentId, d.id, replacementId, reason);
      setConfirmed(false);
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : 'The review could not be recorded.');
    } finally {
      setReviewBusy(false);
    }
  };
  return (
    <section id={`doc-${d.id}`} className="rounded-[4px] border border-line">
      <button className="flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left hover:bg-hover" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Chevron open={open} className="self-center" />
        <span className="text-[12.5px] font-medium">{DOC_LABEL[d.kind]}</span>
        <span className="truncate text-[12px] text-muted">{d.name}</span>
        <span className="ml-auto shrink-0 text-[11px] text-muted">read by {d.by === 'claude' ? 'Claude, checked' : 'rules'} · {keys.length} fields</span>
      </button>
      {open && (
        <div className="border-t border-line px-2.5 py-2 text-[12.5px]">
          <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-x-3 gap-y-0.5">
            {keys.map((key) => (
              <div key={key} className="contents">
                <dt className="text-muted">{FIELD_LABEL[key]}</dt>
                <dd>
                  {d.fields[key]!.value} <span className="mono text-[11px] text-faint">“{d.fields[key]!.evidence}”</span>
                </dd>
              </div>
            ))}
          </dl>
          {d.unread && d.unread.length > 0 && <p className="mt-1.5 text-[12px] text-amber">Not read: {d.unread.join('; ')}.</p>}
          {d.hsReview && <p className="mt-1 text-[12px] text-muted">HS list reviewed by {k.nameOf(d.hsReview.by)} on {day(d.hsReview.at)} ({d.hsReview.reason === 'corrected-document' ? 'corrected document' : 'wrong document'}); use {savedReplacement?.name ?? d.hsReview.replacementId} for duty instead. This document is excluded from landed-cost inputs, including goods value, but remains on record.</p>}
          {unresolved && canWrite && k.can('DOC_HS_REVIEWED') && <div className="mt-2 space-y-1 rounded border border-line2 p-2">
            <p>For duty, a person may replace this document’s entire unread HS list with a different document attached to this shipment. The original stays on record but is excluded from landed-cost inputs, including goods value.</p>
            {d.excerpt && <details><summary>Show stored excerpt of the original</summary><pre className="whitespace-pre-wrap break-words text-[11.5px] text-muted">{d.excerpt}</pre><p className="text-muted">Only the first part was stored; check the original file if the codes are not shown.</p></details>}
            {choices.length === 0 ? <p className="text-muted">Attach a replacement document with supported HS codes and their passage first.</p> : <>
              <label className="block">Replacement document <select className={cx(field, 'ml-2')} value={replacementId} onChange={(e) => { setReplacementId(e.target.value); setConfirmed(false); }}><option value="">Choose a document</option>{choices.map((other) => <option key={other.id} value={other.id}>{other.name} — {other.fields.hsCodes?.value}</option>)}</select></label>
              {replacement?.fields.hsCodes && <p>Replacement HS {replacement.fields.hsCodes.value}: “{replacement.fields.hsCodes.evidence}”</p>}
              <label className="block">Reason <select className={cx(field, 'ml-2')} value={reason} onChange={(e) => { setReason(e.target.value as HsReviewReason | ''); setConfirmed(false); }}><option value="">Choose a reason</option><option value="corrected-document">Corrected document</option><option value="wrong-document">Wrong document was attached</option></select></label>
              <label className="block"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I checked that the replacement covers this document’s whole HS list.</label>
              <Btn kind="line" disabled={!replacementId || !reason || !confirmed || reviewBusy} onClick={() => void review()}>Record HS review</Btn>
              {reviewError && <p role="alert" className="text-red">{reviewError}</p>}
            </>}
          </div>}
          <p className="mt-1 text-[11px] text-faint">SHA-256 of the file: {d.sha256.slice(0, 24)}… The file itself is not stored.</p>
        </div>
      )}
    </section>
  );
}

function Attach({ s, onDone }: { s: ShipmentState; onDone: () => void }) {
  const k = useKernel();
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<DocKind | ''>('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const save = async (how: 'claude' | 'rules') => {
    setBusy(how === 'claude' ? 'Claude is reading it…' : 'Reading…');
    try {
      let r = null;
      if (how === 'claude') {
        try {
          if (!(await getSample())) throw new AiError('unavailable', '');
          r = await readDocWithClaude(text);
        } catch (e) {
          setNote(`Claude could not read it here (${e instanceof AiError && e.code === 'unavailable' ? 'no AI in this environment' : 'the request failed'}), so the rule-based reader was used.`);
        }
      }
      r ??= readDocByRules(text, kind || undefined);
      const doc: Doc = { id: `D${(await sha256(text)).slice(0, 10)}`, name: name || 'Pasted document', sha256: await sha256(text), ...r, kind: (kind || r.kind) as DocKind };
      await k.attachDoc(s.id, doc);
      onDone();
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="space-y-2 rounded-[4px] border border-line bg-raise p-3" aria-label="Attach a document">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept=".pdf,.txt,application/pdf,text/plain"
          className="hidden"
          aria-label="Document file"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setBusy('Opening…');
            try {
              if (/\.pdf$/i.test(f.name)) {
                const r = await readPdf(f, (x) => setBusy(x));
                if (!r.text.trim()) setNote('This PDF is a scanned image. Fields are checked against the document’s text, so paste the text or use a PDF with selectable text.');
                setText(r.text);
              } else setText(await f.text());
              setName(f.name);
            } catch {
              setNote('The file could not be opened. Paste its text instead.');
            } finally {
              setBusy(null);
            }
          }}
        />
        <Btn kind="line" onClick={() => fileRef.current?.click()}>
          Choose a PDF or text file
        </Btn>
        {k.canSimulate && (
          <Btn
            onClick={() => {
              const d = sampleDoc(s);
              setText(d.text);
              setName(d.name);
            }}
          >
            Use a sample document
          </Btn>
        )}
        <select className={field} value={kind} onChange={(e) => setKind(e.target.value as DocKind | '')} aria-label="Kind of document">
          <option value="">Kind: work it out</option>
          {(Object.keys(DOC_LABEL) as DocKind[]).map((x) => (
            <option key={x} value={x}>
              {DOC_LABEL[x]}
            </option>
          ))}
        </select>
        {name && <span className="text-[12px] text-muted">{name}</span>}
      </div>
      <textarea className="mono w-full rounded-[4px] border border-line bg-bg p-2 text-[16px] sm:text-[12px]" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="Or paste the document's text" aria-label="Document text" />
      <div className="flex flex-wrap items-center gap-2">
        <Btn kind="solid" disabled={!text.trim() || !!busy} onClick={() => save('claude')}>
          Read with Claude and attach
        </Btn>
        <Btn kind="line" disabled={!text.trim() || !!busy} onClick={() => save('rules')}>
          Read with rules and attach
        </Btn>
        <Btn onClick={onDone}>Cancel</Btn>
        {busy && <Waiting inline tone="ai" className="text-[12px]">{busy}</Waiting>}
      </div>
      {note && <p className="text-[12px] text-amber">{note}</p>}
      {k.canSimulate && <p className="text-[11.5px] text-muted">The sample document is built from this shipment with one difference planted in it.</p>}
    </section>
  );
}


