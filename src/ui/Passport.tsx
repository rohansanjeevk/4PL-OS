// Battery passport preparation file (#1037), on a sandbox shipment's Documents tab under Item custody. Shows the holders,
// the gaps in the chain, transport conditions and emissions, and what only others can supply. Nothing is filled in.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useKernel } from '@/kernel/kernel';
import { custodyOf } from '@/kernel/custody';
import { BATTERY_LESSON } from '@/kernel/lessons/passport';
import { askPassport, askedPassport, onPassportAsked, passportUrl, PRACTICE_BATTERIES } from '@/kernel/passportlink';
import { askedFor, CATEGORY_LABEL, HOLDER_LABEL, NEED_LABEL, passportOf, type BatteryCategory, type PassportFile } from '@/kernel/passport';
import { LOC, MODE_LABEL, PARTY } from '@/kernel/ref';
import type { PlanLine } from '@/kernel/stock';
import type { ShipmentState } from '@/kernel/types';
import { Btn } from './bits';
import { Qr } from './Pieces';
import { printRecord } from './printrecord';
import { saveFile } from './savefile';
import { useUi } from './Shell';

const time = (at?: number | null) => (at == null ? 'not recorded' : new Date(at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC');
const place = (id?: string) => (id ? (LOC[id]?.name ?? id) : 'Unknown place');
const kg = (x: number) => x.toLocaleString('en-IN', { maximumFractionDigits: 0 });

function Body({ made, category }: { made: PassportFile; category: BatteryCategory }) {
  const { file: f, digest } = made;
  const points = askedFor(f.missing, category);
  // inside Claude the page has no address of its own to link to, so the code holds the reference for the search box
  const linked = !window.claude?.use;
  const line = { shipmentId: f.reference.split('/')[1], line: f.item.line };
  const c = f.conditions;
  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-[220px] space-y-1">
          <h2 className="text-section font-semibold">Battery passport: {f.item.shipmentReference}, line {f.item.line}</h2>
          <p className="font-medium text-amber" data-testid="passport-label">{f.label}{f.simulated ? ' · Simulated data' : ''}</p>
          <p>{f.item.description} · {f.item.sku} · {f.item.quantity} units · Order {f.item.purchaseOrder ?? 'not recorded'}</p>
          <p className="text-muted">As of {time(f.asOf)}</p>
        </div>
        <div className="max-w-[180px] space-y-1">
          <Qr text={linked ? passportUrl(location.href, line) : f.reference} size={112} />
          <p className="mono break-all text-label">{f.reference}</p>
        </div>
      </div>
      <p className="text-muted">{linked ? 'The code opens this record in the app, for someone whose app holds the same sandbox data.' : 'Scan the code into the app’s search box (Ctrl K) to open this record.'} {f.referenceNote}</p>

      <section aria-label="Gaps in the custody chain" className="border-t border-line pt-2">
        <h3 className="font-semibold">Gaps in the custody chain</h3>
        {f.gaps.length ? <ul className="list-disc pl-4 text-amber">{f.gaps.map((g, i) => <li key={i}>{g.text}</li>)}</ul> : <p className="text-ok">No gaps found.</p>}
        <p className="text-muted">{f.gapsNote}</p>
      </section>

      <section aria-label="Who held it" className="border-t border-line pt-2">
        <h3 className="font-semibold">Who held it, and when</h3>
        <ol className="space-y-2">
          {f.holders.map((h) => (
            <li key={h.leg}>
              <p className="font-medium">Leg {h.leg} · {h.holder ? (PARTY[h.holder]?.name ?? h.holder) : 'Holder not recorded'}</p>
              <p>{MODE_LABEL[h.mode]}, {place(h.origin)} to {place(h.destination)}</p>
              <p className="tnum">From {time(h.from)} until {time(h.until)}</p>
              <p>{h.handovers.length ? h.handovers.map((x) => `${x.kind}, ${time(x.at)}`).join(' · ') : 'No proof of hand-over'}</p>
              <p className="tnum">{h.co2eKg ? `Estimated emissions, whole shipment: ${kg(h.co2eKg.kg)} kg CO₂e (${kg(h.co2eKg.lo)} to ${kg(h.co2eKg.hi)} kg)` : h.co2eMeasuredKg ? '' : 'Emissions not estimated: inputs missing'}</p>
              {h.co2eMeasuredKg && <p className="tnum">Measured emissions, whole shipment, not added to an estimate: {kg(h.co2eMeasuredKg.kg)} kg CO₂e ({kg(h.co2eMeasuredKg.lo)} to {kg(h.co2eMeasuredKg.hi)} kg)</p>}
            </li>
          ))}
        </ol>
        <p className="mt-1 text-muted">{f.holdersNote} {f.emissionsNote}</p>
      </section>

      <section aria-label="Condition in transport" className="border-t border-line pt-2">
        <h3 className="font-semibold">Condition in transport</h3>
        <p className="tnum">{c.temperatureReadings ? `${c.temperatureReadings} temperature readings, ${c.minC} to ${c.maxC} °C` : 'No temperature readings'} · {c.shockReadings ? `${c.shockReadings} shock readings` : 'No shock readings'}</p>
        {c.outside.map((x, i) => (
          <p key={i} className="tnum text-amber">Leg {x.leg}, {time(x.at)}: {[x.temperature === 'outside' ? `${x.tempC} °C, outside its limits` : '', x.shock === 'outside' ? `shock of ${x.shockG} g, above its limit` : ''].filter(Boolean).join('; ')}</p>
        ))}
      </section>

      <section aria-label="What others must supply" className="border-t border-line pt-2">
        <h3 className="font-semibold">What others must supply: {points.length} data points missing</h3>
        <p className="text-muted">{CATEGORY_LABEL[category]} battery. Never filled in from our records; where they bear on a point, they are shown as supporting evidence.</p>
        <ul className="divide-y divide-line2">
          {points.map((p) => (
            <li key={p.n} className="py-1">
              <p><span className="tnum text-muted">{p.n}</span> {p.name} · <strong className="font-medium text-amber">Missing</strong></p>
              <p className="text-small text-muted">{HOLDER_LABEL[p.from]} · {NEED_LABEL[p.need[category]]} · {p.access === 'public' ? 'Public' : 'Restricted'} · {p.legal}</p>
              {p.evidence && <p className="text-small">Supporting evidence: {p.evidence}</p>}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Rules and sources" className="border-t border-line pt-2">
        <h3 className="font-semibold">Rules and sources</h3>
        <p>{f.rules.scope} {f.rules.responsible}</p>
        <p>{f.rules.edition}</p>
        <ul className="list-disc pl-4">
          {f.rules.sources.map((s) => <li key={s.url}><a className="text-ai underline" href={s.url} target="_blank" rel="noreferrer">{s.title}</a>, read {s.readOn}</li>)}
        </ul>
        <p className="mt-1 text-muted">File digest <code className="break-all">{digest}</code></p>
      </section>
    </>
  );
}

export function Passport({ shipment, lines, index, onIndex }: { shipment: ShipmentState; lines: PlanLine[]; index: number; onIndex: (i: number) => void }) {
  const k = useKernel();
  const ui = useUi();
  const [made, setMade] = useState<PassportFile & { index: number }>();
  const [category, setCategory] = useState<BatteryCategory>('ev');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const box = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const isBattery = Object.hasOwn(PRACTICE_BATTERIES, lines[index]?.sku ?? '');

  const prepare = useCallback(async (i: number) => {
    setBusy(true);
    setNote('');
    setMade(undefined);
    try {
      const custody = await custodyOf(shipment, lines, i, k.now, k.canSimulate);
      setMade({ ...(await passportOf(shipment, custody.client, k.canSimulate)), index: i });
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The file could not be prepared.');
    } finally {
      setBusy(false);
    }
  }, [shipment, lines, k.now, k.canSimulate]);

  // opened from the file's own code: choose its line, prepare it and bring it into view, once
  const asked = useSyncExternalStore(onPassportAsked, askedPassport);
  useEffect(() => {
    if (asked?.shipmentId !== shipment.id) return;
    askPassport(null);
    const i = asked.line - 1;
    if (!lines[i]) return setNote(`This shipment has no line ${asked.line}.`);
    onIndex(i);
    void prepare(i).then(() => box.current?.scrollIntoView({ block: 'start' }));
  }, [asked, shipment.id, lines, onIndex, prepare]);

  const shown = made?.index === index ? made : undefined;
  const file = `battery-passport-preparation-${(shown?.file.item.shipmentReference ?? '').replace(/[^a-z0-9_-]/gi, '_')}-${index + 1}.json`;
  return (
    <section ref={box} className="space-y-2 border-t border-line pt-3" aria-label="Battery passport">
      <h3 className="font-semibold">Battery passport</h3>
      <p className="text-muted">Practice only. Our part of an EU battery passport, and what others must supply.</p>
      {isBattery ? (
        <div className="flex flex-wrap items-center gap-2">
          <Btn kind="line" disabled={busy} onClick={() => void prepare(index)}>{busy ? 'Preparing…' : 'Prepare passport file'}</Btn>
          {shown && (
            <>
              <select className="h-8 max-w-full rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body" aria-label="Battery category" value={category} onChange={(e) => setCategory(e.target.value as BatteryCategory)}>
                {(Object.keys(CATEGORY_LABEL) as BatteryCategory[]).map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
              </select>
              <Btn kind="line" onClick={() => void saveFile(file, JSON.stringify({ file: shown.file, digest: shown.digest }, null, 2), 'application/json').then(setNote)}>Passport JSON</Btn>
              <Btn kind="line" onClick={() => body.current && printRecord(body.current, 'Print battery passport preparation file')}>Print or save passport PDF</Btn>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <p>This line is not recorded as a battery. The Academy lesson sets up a practice shipment of battery packs.</p>
          <Btn kind="line" onClick={() => ui.openLesson(BATTERY_LESSON)}>Open the battery passport lesson</Btn>
        </div>
      )}
      {note && <p role="status">{note}</p>}
      {shown && <div ref={body} className="space-y-3 break-words rounded-control border border-line p-3" data-testid="passport-file"><Body made={shown} category={category} /></div>}
    </section>
  );
}
