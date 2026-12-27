// On the shipment (#152): a delivery link for the driver, made through the Supabase seam for a live shipment's
// delivery leg, and what the driver sent back (POD_CAPTURED) with the photo and signature from private storage.
// A pickup link (#827) works the same way for a leg that starts with the pickup; each leg's pickup and delivery
// photos are shown side by side, and either can be looked at for damage.
import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LINK_HOURS, capturesByLeg, driverOf, hoursError, legsFor, linkBlocked, milestoneNote, podCaptures, podUrl, stageOf, type PodCapture, type PodStage } from '@/kernel/podlink';
import type { ShipmentState } from '@/kernel/types';
import { DAMAGE_NOTE_MAX, projectDamage, projectSuggestions, suggestionText } from '@/kernel/damage';
import { isPracticeShipment, isSamplePhoto, samplePhotoUrl } from '@/kernel/samplephotos';
import { Btn, cx } from './bits';
import { abs } from './format';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';

export function Picture({ path, label }: { path: string; label: string }) {
  if (!path) return <div className="flex h-24 items-center justify-center rounded-[4px] border border-dashed border-line px-2 text-center text-[12px] text-muted">{label} removed after its retention period</div>;
  return <StoredPicture path={path} label={label} />;
}
function StoredPicture({ path, label }: { path: string; label: string }) {
  const k = useKernel();
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const sample = isSamplePhoto(path);
  useEffect(() => {
    let off = false;
    if (!k.pod || sample) return;
    k.pod.fileUrl(path).then(
      (u) => !off && setUrl(u),
      (e) => !off && setErr(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      off = true;
    };
  }, [k.pod, path, sample]);
  // a sample picture on a practice shipment (#954): drawn here, and says it is simulated
  if (sample) return <img src={samplePhotoUrl(path)} alt={`${label}, simulated sample`} className="h-24 w-full rounded-[4px] border border-line bg-white object-contain" />;
  if (!k.pod) return <div className="flex h-24 items-center justify-center rounded-[4px] border border-line bg-raise px-2 text-center text-[11.5px] text-muted">{label}: kept in the team's private storage, shown in the standalone app when signed in</div>;
  if (err) return <div className="flex h-24 items-center justify-center rounded-[4px] border border-line bg-raise px-2 text-center text-[11.5px] text-red">{label} could not be opened: {err}</div>;
  if (!url) return <div className="h-24 rounded-[4px] border border-line bg-raise" aria-label={`${label}, loading`} />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block">
      <img src={url} alt={label} className="h-24 w-full rounded-[4px] border border-line bg-white object-contain" />
    </a>
  );
}

/** A person's decision on whether the photo shows damage (#187). Confirmed damage raises a damage exception. Claude's
 *  suggestion, when asked for, only pre-fills the note: the buttons below are the only way a decision is made. */
function DamageCheck({ s, c }: { s: ShipmentState; c: PodCapture }) {
  const k = useKernel();
  const d = useMemo(() => projectDamage(s.events).get(c.captureId), [s.events, c.captureId]);
  const g = useMemo(() => projectSuggestions(s.events).get(c.captureId), [s.events, c.captureId]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  const ask = async () => {
    setBusy(true);
    setErr(null);
    setFallback(null);
    try {
      const r = await k.suggestDamage(s.id, c.captureId);
      if (!r.suggestion) setFallback(r.text);
      else if (r.suggestion.damaged && !note.trim() && r.suggestion.reason) setNote(r.suggestion.reason.slice(0, DAMAGE_NOTE_MAX));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const decide = async (damaged: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      await k.decideDamage(s.id, c.captureId, damaged, note.trim() || (damaged && d?.damaged ? d.note : ''));
      setNote('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1 text-[12px]" data-testid="damage-check">
      <p className={cx(d?.damaged ? 'text-red' : 'text-muted')}>
        {!d ? 'Nobody has looked at this photo for damage yet.' : d.damaged ? `Damage confirmed by ${k.nameOf(d.by)} on ${abs(d.at)}${d.note ? `: ${d.note}` : ''}. A damage exception is open.` : `No damage seen, said ${k.nameOf(d.by)} on ${abs(d.at)}.`}
      </p>
      {g && (
        <p className={cx(g.damaged ? 'text-amber' : 'text-muted')} data-testid="damage-suggestion">
          {suggestionText(g)}. Asked for by {k.nameOf(g.askedBy)} on {abs(g.at)}; a person decides below.
        </p>
      )}
      {fallback && <p className="text-muted" data-testid="damage-suggestion-fallback">{fallback}</p>}
      {k.canWrite && !g && !d && (
        <Btn kind="line" disabled={busy} onClick={() => void ask()}>
          {busy ? 'Asking Claude…' : 'Ask Claude for a suggestion'}
        </Btn>
      )}
      {k.canWrite && (
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="What the damage is" className={cx(input, 'min-w-0 flex-1')} maxLength={DAMAGE_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you see, if anything (optional)" />
          <Btn kind={d?.damaged || (!d && g && !g.damaged) ? 'line' : 'solid'} disabled={busy} onClick={() => void decide(true)}>
            {d?.damaged ? 'Damage, update the note' : 'Damage seen'}
          </Btn>
          <Btn kind="line" disabled={busy || d?.damaged === false} onClick={() => void decide(false)}>
            No damage
          </Btn>
        </div>
      )}
      {err && (
        <p className="text-red" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

/** Each leg's newest pickup and delivery photo side by side (#827), so the goods can be compared at both ends. */
function SideBySide({ s }: { s: ShipmentState }) {
  const rows = capturesByLeg(s);
  if (!rows.some((r) => r.pickup)) return null;
  const cell = (c: PodCapture | undefined, label: string) =>
    c ? (
      <figure className="space-y-0.5">
        <Picture path={c.photo.path} label={`${label} photo`} />
        <figcaption className="tnum text-[11.5px] text-muted">
          {label}, {abs(c.capturedAt)} (the phone's clock)
        </figcaption>
      </figure>
    ) : (
      <div className="flex h-24 items-center justify-center rounded-[4px] border border-dashed border-line px-2 text-center text-[11.5px] text-muted">No {label.toLowerCase()} photo from the driver</div>
    );
  return (
    <div className="mt-2 space-y-2" data-testid="pod-side-by-side">
      {rows.map((r) => (
        <div key={r.legSeq} className="space-y-1">
          <div className="text-[12px] text-muted">Leg {r.legSeq}: pickup and delivery</div>
          <div className="grid grid-cols-2 gap-2">
            {cell(r.pickup, 'Pickup')}
            {cell(r.delivery, 'Delivery')}
          </div>
        </div>
      ))}
    </div>
  );
}

function Capture({ c, s }: { c: PodCapture; s: ShipmentState }) {
  const pickup = stageOf(c) === 'pickup';
  return (
    <li className="space-y-1.5" data-testid="pod-capture" data-stage={stageOf(c)}>
      <div className="text-[12.5px]">
        {pickup ? 'Pickup photo, handed over by' : 'Signed by'} <span className="font-medium">{c.signedBy}</span> on leg {c.legSeq}
      </div>
      <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[12px]">
        <dt className="text-muted">Taken on the phone</dt>
        <dd className="tnum">{abs(c.capturedAt)} (the phone's clock)</dd>
        <dt className="text-muted">Arrived here</dt>
        <dd className="tnum">{abs(c.receivedAt)}</dd>
        <dt className="text-muted">Where</dt>
        <dd>{c.geo ? `${c.geo.lat.toFixed(5)}, ${c.geo.lon.toFixed(5)} (within about ${Math.round(c.geo.accuracyM)} m)` : 'Not shared by the driver'}</dd>
        <dt className="text-muted">Sent through</dt>
        <dd>link {driverOf(c.actor)}</dd>
      </dl>
      <p className={cx('text-[12px]', c.milestone === 'queued' ? 'text-amber' : 'text-muted')}>{milestoneNote(c)}</p>
      <div className="grid grid-cols-2 gap-2">
        <Picture path={c.photo.path} label={pickup ? 'Pickup photo' : 'Delivery photo'} />
        <Picture path={c.signature.path} label="Signature" />
      </div>
      <DamageCheck s={s} c={c} />
    </li>
  );
}

export function DriverPod({ s, live }: { s: ShipmentState; live: boolean }) {
  const k = useKernel();
  const [chosen, setStage] = useState<PodStage>('delivery');
  const canPickup = legsFor(s, 'pickup').length > 0;
  const canDeliver = legsFor(s, 'delivery').length > 0;
  // a shipment with only pickup legs offers the pickup link without the choice
  const stage: PodStage = canDeliver ? chosen : 'pickup';
  const legs = legsFor(s, stage);
  const [leg, setLeg] = useState<number | null>(null);
  const [hours, setHours] = useState(String(LINK_HOURS.default));
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ url: string; until: number; leg: number; stage: PodStage } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const caps = podCaptures(s);
  const blocked = linkBlocked(s, { hasPod: !!k.pod, workspace: k.workspace, canWrite: k.canWrite });
  // the sandbox can put sample photos on a practice shipment (#954); nothing else here changes for it
  const canSample = k.canSimulate && k.canWrite && !caps.length && k.shipments.has(s.id) && isPracticeShipment(s);
  // a practice shipment in the artifact says nothing here unless the driver sent something
  if (blocked && !caps.length && (!k.pod || s.plan.sim) && !canSample) return null;
  const legSeq = leg != null && legs.includes(leg) ? leg : legs[0];
  const make = async () => {
    const h = Number(hours);
    const err = hoursError(h);
    if (err) return setMsg({ ok: false, t: err });
    const seq = legSeq;
    const st = stage;
    if (!k.pod || seq == null) return;
    setBusy(true);
    setMsg(null);
    try {
      const token = await k.pod.link(s.id, seq, h, st === 'pickup' ? 'pickup' : undefined);
      setMade({ url: podUrl(location.origin, token), until: Date.now() + h * 36e5, leg: seq, stage: st });
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.url);
      setMsg({ ok: true, t: 'Copied. Send it to the driver yourself; nothing is sent from here.' });
    } catch {
      setMsg({ ok: false, t: 'Copying is not allowed here; select the address and copy it.' });
    }
  };
  return (
    <section className="border-t border-line px-4 py-3" aria-label="Proof of delivery from the driver">
      <h3 className="mb-1.5 text-[12.5px] font-semibold">Proof of delivery from the driver</h3>
      {live && !blocked && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            {canPickup && canDeliver && (
              <select aria-label="Link for" className={input} value={stage} onChange={(e) => setStage(e.target.value as PodStage)}>
                <option value="delivery">Delivery</option>
                <option value="pickup">Pickup</option>
              </select>
            )}
            {legs.length > 1 && (
              <select aria-label={stage === 'pickup' ? 'Pickup leg' : 'Delivery leg'} className={input} value={legSeq} onChange={(e) => setLeg(Number(e.target.value))}>
                {legs.map((l) => (
                  <option key={l} value={l}>
                    Leg {l}
                  </option>
                ))}
              </select>
            )}
            <label className="flex items-center gap-1">
              <span className="text-muted">Lasts</span>
              <input aria-label="Hours the link lasts" type="number" min={LINK_HOURS.min} max={LINK_HOURS.max} className={cx(input, 'w-[72px]')} value={hours} onChange={(e) => setHours(e.target.value)} />
              <span className="text-muted">hours</span>
            </label>
            <Btn busy={!!busy} kind="solid" onClick={() => void make()} disabled={busy}>
              {busy ? 'Making…' : stage === 'pickup' ? 'Pickup link for the driver' : 'Delivery link for the driver'}
            </Btn>
          </div>
          {made && (
            <div className="space-y-1 rounded-[4px] border border-line bg-raise p-2" data-testid="pod-link">
              <input readOnly aria-label={made.stage === 'pickup' ? 'Pickup link' : 'Delivery link'} className={cx(input, 'mono w-full')} value={made.url} onFocus={(e) => e.target.select()} />
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                <Btn onClick={copy}>Copy</Btn>
                <span>
                  For the {made.stage} on leg {made.leg}. Works until {abs(made.until)}, once. Shown only now: anyone with it can send a {made.stage} for this leg.
                </span>
              </div>
            </div>
          )}
        </div>
      )}
      {live && blocked && !caps.length && <p className="text-[12px] text-muted">{blocked}</p>}
      {msg && (
        <p role="status" className={cx('mt-1 text-[12px]', msg.ok ? 'text-muted' : 'text-red')}>
          {msg.t}
        </p>
      )}
      {canSample && (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
          <Btn kind="line" disabled={busy} onClick={() => { setBusy(true); setMsg(null); k.attachSamplePhotos(s.id).catch((e) => setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) })).finally(() => setBusy(false)); }}>
            Attach sample driver photos (simulated)
          </Btn>
          <span>Practice only: a drawn pickup and delivery photo, not from a real driver.</span>
        </div>
      )}
      {caps.some((c) => isSamplePhoto(c.photo.path)) && <p className="text-[12px] text-amber">Simulated: these are sample photos on a practice shipment, not from a real driver.</p>}
      {caps.length > 0 && <SideBySide s={s} />}
      {caps.length > 0 ? (
        <ul className="mt-2 space-y-3">
          {caps.map((c) => (
            <Capture key={c.id} c={c} s={s} />
          ))}
        </ul>
      ) : (
        !blocked && <p className="mt-1.5 text-[12px] text-muted">Nothing from the driver yet.</p>
      )}
    </section>
  );
}
