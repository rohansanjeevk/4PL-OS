// The dispute pack in freight audit (#415): the evidence behind each flagged line, what is missing, and the export
// (print to PDF through the browser, or the letter and the evidence list as files). Nothing is sent from here.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CHARGE_LABEL } from '@/kernel/audit';
import { exactMoney } from '@/kernel/intl';
import { SIM_NOTE, filterPackLines, packManifest, when, type DisputePack, type PackLine, type PackLineQueue } from '@/kernel/dispute';
import { useKernel } from '@/kernel/kernel';
import { Picture } from './DriverPod';
import { saveFile } from './Integrity';
import { Btn, cx } from './bits';

function LineEvidence({ l, ccy, print }: { l: PackLine; ccy: DisputePack['ccy']; print?: boolean }) {
  const k = useKernel();
  return (
    <li className="space-y-1 rounded-[4px] border border-line bg-raise px-3 py-2" data-testid="pack-line">
      <div className="font-medium">
        Line {l.n}: {l.description} <span className="text-muted">({l.ref}{l.shipmentRef && l.shipmentRef !== l.ref ? `, shipment ${l.shipmentRef}` : ''})</span>
      </div>
      <div className="tnum text-muted">
        Billed {exactMoney(l.billed, ccy)} · payable {exactMoney(l.payable, ccy)} · in dispute {exactMoney(l.disputed, ccy)}
      </div>
      <div className="text-muted">{l.why}</div>
      {l.basis?.kind === 'ratecard' && (
        <div>
          Rate card v{l.basis.version}, published by {k.nameOf(l.basis.publishedBy)} on {when(l.basis.publishedAt)}
          {l.basis.doc ? `, read from ${l.basis.doc}` : ''}
        </div>
      )}
      {l.basis?.kind === 'tender' && <div>{l.basis.text}</div>}
      {l.passage && (
        <blockquote className="border-l-2 border-ai pl-2 italic" data-testid="pack-passage">
          “{l.passage.text}”<span className="not-italic text-muted"> · {l.passage.doc}</span>
        </blockquote>
      )}
      {l.times.length > 0 && (
        <ul className="tnum" data-testid="pack-times">
          {l.times.map((t) => (
            <li key={t.label}>
              {t.label}: {when(t.at, t.loc)} <span className="text-muted">(from {t.source})</span>
            </li>
          ))}
        </ul>
      )}
      {l.pod && (
        <div data-testid="pack-pod">
          <div>
            Proof of delivery: received by <span className="font-medium">{l.pod.signedBy}</span>, taken {when(l.pod.capturedAt)} on the driver’s phone, arrived {when(l.pod.receivedAt)}
            {l.pod.geo ? `, at ${l.pod.geo.lat.toFixed(5)}, ${l.pod.geo.lon.toFixed(5)}` : ''}
          </div>
          <div className={cx('mt-1 grid grid-cols-2 gap-2', print ? 'max-w-[420px]' : 'max-w-[360px]')}>
            <Picture path={l.pod.photo.path} label="Delivery photo" />
            <Picture path={l.pod.signature.path} label="Signature" />
          </div>
        </div>
      )}
      {l.missing.length > 0 && (
        <div className="text-amber">
          Not held: {l.missing.join('; ')}
        </div>
      )}
    </li>
  );
}

/** The evidence, on screen. */
export function PackEvidence({ pack }: { pack: DisputePack }) {
  const [queue, setQueue] = useState<PackLineQueue>('all');
  const shown = filterPackLines(pack.lines, queue);
  return (
    <details className="rounded-[4px] border border-line bg-panel px-3 py-2 text-[12.5px]" data-testid="dispute-pack" open>
      <summary className="cursor-pointer font-medium">
        Evidence for {pack.lines.length} line{pack.lines.length === 1 ? '' : 's'}: {pack.attached.length} item{pack.attached.length === 1 ? '' : 's'} to attach, {pack.missing.length} not held
      </summary>
      {pack.simulated && <p className="mt-2 text-amber">{SIM_NOTE}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {(
          [
            ['attention', 'Not held', 'Queue: dispute lines with evidence not held'],
            ['complete', 'Complete', 'Queue: dispute lines with nothing missing'],
            ['pod', 'Proof of delivery', 'Queue: dispute lines with proof of delivery held'],
            ['passage', 'Contract passage', 'Queue: dispute lines with a contract passage held'],
            ['all', 'All lines', 'Queue: every dispute line in the pack'],
          ] as const
        ).map(([v, label, aria]) => (
          <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted">
          {shown.length} of {pack.lines.length} shown
        </span>
      </div>
      {shown.length === 0 && <p className="mt-2 text-muted">No line in this queue.</p>}
      <ul className="mt-2 space-y-2">
        {shown.map((l) => (
          <LineEvidence key={l.n} l={l} ccy={pack.ccy} />
        ))}
      </ul>
      {pack.missing.length > 0 && (
        <div className="mt-2" data-testid="pack-missing">
          <div className="font-medium">Not held by the OS, so not attached</div>
          <ul className="list-disc pl-5 text-muted">
            {pack.missing.map((m, i) => (
              <li key={i}>
                Line {m.line}: {m.what}
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}

const fileBase = (p: DisputePack) => `Dispute ${p.invoiceNo.replace(/[^\w.-]+/g, '-')}`;

/** Print to PDF, or the letter and the evidence list as files; a person sends them. */
export function PackExport({ pack, letter }: { pack: DisputePack; letter: { subject: string; body: string } }) {
  const [printing, setPrinting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!printing) return;
    document.body.classList.add('print-sheet');
    const done = () => {
      document.body.classList.remove('print-sheet');
      window.removeEventListener('afterprint', done);
      setPrinting(false);
    };
    window.addEventListener('afterprint', done);
    // the print sheet is mounted with the dialog, so the pictures have been loading since it opened
    const t = setTimeout(() => {
      try {
        window.print();
      } catch {
        done();
      }
    }, 50);
    return () => clearTimeout(t);
  }, [printing]);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Btn onClick={() => setPrinting(true)} title="Opens the print dialog: choose Save as PDF to keep a file">
        Print or save as PDF
      </Btn>
      <Btn onClick={async () => (setMsg(await saveFile(`${fileBase(pack)} letter.txt`, `Subject: ${letter.subject}\n\n${letter.body}\n`, 'text/plain')))}>Download the letter</Btn>
      <Btn onClick={async () => (setMsg(await saveFile(`${fileBase(pack)} evidence.json`, packManifest(pack), 'application/json')))}>Download the evidence list</Btn>
      {msg && <span className="text-muted">{msg}</span>}
      <span className="w-full text-[12px] text-muted">Nothing is sent from the OS: send the letter and the files yourself. Proof-of-delivery pictures print with the pack in the standalone app when signed in.</span>
      {createPortal(
          <div data-print-sheet className="hidden bg-white p-6 text-[12px] text-black print:block">
            <h1 className="text-[16px] font-semibold">{letter.subject}</h1>
            <pre className="mt-3 whitespace-pre-wrap font-sans">{letter.body}</pre>
            <h2 className="mt-6 text-[14px] font-semibold">Evidence</h2>
            {pack.simulated && <p className="mt-1">{SIM_NOTE}</p>}
            <ul className="mt-2 space-y-2">
              {pack.lines.map((l) => (
                <LineEvidence key={l.n} l={l} ccy={pack.ccy} print />
              ))}
            </ul>
            {pack.missing.length > 0 && (
              <>
                <h2 className="mt-4 text-[14px] font-semibold">Not held, so not attached</h2>
                <ul className="list-disc pl-5">
                  {pack.missing.map((m, i) => (
                    <li key={i}>
                      Line {m.line} ({CHARGE_LABEL[pack.lines.find((l) => l.n === m.line)?.code ?? 'OTHER']}): {m.what}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
