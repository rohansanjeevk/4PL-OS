// Orders → Brand returns (#518): returns for e-commerce brands. A request is routed by the brand's own rules,
// a carrier pickup is booked by a person, the site checks the item in with photo references and a grade, and
// telling the brand's system (refund or replacement) is a held outbox entry: nothing is sent from here, and the
// screen says so. A lost or damaged return can be opened as a carrier claim on the claims desk.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PARTIES, PARTY } from '@/kernel/ref';
import {
  BRAND_REASON_LABEL,
  GRADE_HOME,
  GRADE_LABEL,
  SITE_KIND_LABEL,
  BRAND_RETURN_FILTER_LABEL,
  brandRequestErrors,
  claimForReturn,
  filterBrandReturns,
  projectBrandReturns,
  routeReturn,
  webhookPayload,
  type BrandReturnFilter,
  type BrandReturnReason,
  type BrandReturnState,
  type Grade,
  type ReturnSiteKind,
} from '@/kernel/brandreturns';
import { brandReturnsSummary } from '@/kernel/metrics';
import { Btn, Empty, PageHead, rowOpen } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const REASONS = Object.keys(BRAND_REASON_LABEL) as BrandReturnReason[];
const GRADES = Object.keys(GRADE_LABEL) as Grade[];
const KINDS = Object.keys(SITE_KIND_LABEL) as ReturnSiteKind[];
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

export function BrandReturnsView() {
  const k = useKernel();
  const st = useMemo(() => projectBrandReturns(k.events), [k.events]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [filter, setFilter] = useState<BrandReturnFilter>('all');
  const queueOptions: readonly QueueOption<BrandReturnFilter>[] = (Object.keys(BRAND_RETURN_FILTER_LABEL) as BrandReturnFilter[]).map((x) => [
    x,
    BRAND_RETURN_FILTER_LABEL[x],
    `Queue: ${x === 'all' ? 'every brand return' : `returns ${BRAND_RETURN_FILTER_LABEL[x].toLowerCase()}`}`,
    filterBrandReturns(st.returns, x).length,
  ]);
  const shown = queueShown(st.returns, filterBrandReturns(st.returns, filter), queueOptions.map((o) => o[3]));
  const [form, setForm] = useState({ brandId: '', orderRef: '', item: '', category: '', qty: '1', reason: 'changed mind' as BrandReturnReason, valueInr: '' });
  const [ruleForm, setRuleForm] = useState({ brandId: '', site: '', siteKind: 'warehouse' as ReturnSiteKind, faultySite: '', webhookUrl: '' });
  const [pickup, setPickup] = useState({ carrierId: PARTIES.find((p) => p.kind === 'road')?.id ?? '', trackingRef: '' });
  const [checkIn, setCheckIn] = useState({ photos: '', grade: 'A' as Grade, note: '' });
  const [exc, setExc] = useState({ kind: 'lost' as 'lost' | 'damaged', note: '', evidence: '' });
  const cur = st.returns.find((r) => r.id === sel) ?? null;
  const admin = k.can('BRAND_RETURN_RULE_SET');

  const run = async (f: () => Promise<void>, ok: string) => {
    try {
      await f();
      setMsg({ ok: true, t: ok });
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) });
    }
  };

  const saveRules = () => {
    const brandId = ruleForm.brandId.trim();
    if (!brandId || !ruleForm.site.trim()) return setMsg({ ok: false, t: 'Name the brand and its default return site.' });
    const rules = {
      brandId,
      rules: ruleForm.faultySite.trim() ? [{ reason: 'faulty' as const, site: ruleForm.faultySite.trim(), siteKind: 'repair' as const }] : [],
      defaultSite: ruleForm.site.trim(),
      defaultSiteKind: ruleForm.siteKind,
      ...(ruleForm.webhookUrl.trim() ? { webhookUrl: ruleForm.webhookUrl.trim() } : {}),
    };
    return run(() => k.record({ type: 'BRAND_RETURN_RULE_SET', rules }, 'brandret', `rules:${brandId}:${Date.now()}`), `Routing rules saved for ${brandId}.`);
  };

  const request = () => {
    const base = {
      id: `BR${Date.now().toString(36).toUpperCase()}`,
      brandId: form.brandId.trim(),
      orderRef: form.orderRef.trim(),
      item: form.item.trim(),
      ...(form.category.trim() ? { category: form.category.trim() } : {}),
      qty: Number(form.qty),
      reason: form.reason,
      valueInr: Number(form.valueInr),
      requestedAt: Date.now(),
    };
    const rules = st.rulesByBrand.get(base.brandId);
    const err = brandRequestErrors(base, rules, st.returns);
    if (err.length) return setMsg({ ok: false, t: err.join(' ') });
    const routed = routeReturn(rules, base)!;
    return run(async () => {
      await k.record({ type: 'BRAND_RETURN_REQUESTED', ret: { ...base, ...routed } }, 'brandret', base.id);
      setSel(base.id);
    }, `Return requested and routed to ${routed.site} (${SITE_KIND_LABEL[routed.siteKind].toLowerCase()}).`);
  };

  const bookPickup = (r: BrandReturnState) => {
    if (!pickup.trackingRef.trim()) return setMsg({ ok: false, t: "Enter the carrier's tracking reference: it is what the customer follows." });
    return run(
      () => k.record({ type: 'BRAND_RETURN_PICKUP_BOOKED', returnId: r.id, carrierId: pickup.carrierId, trackingRef: pickup.trackingRef.trim(), at: Date.now() }, 'brandret', `${r.id}:pickup`),
      'Pickup booked. No carrier was called from here; the booking is recorded as entered.',
    );
  };

  const doCheckIn = (r: BrandReturnState, action: 'refund' | 'replacement') => {
    const photos = checkIn.photos.split(',').map((s) => s.trim()).filter(Boolean);
    return run(async () => {
      await k.record(
        { type: 'BRAND_RETURN_CHECKED_IN', returnId: r.id, at: Date.now(), site: r.site, photos, grade: checkIn.grade, ...(checkIn.note.trim() ? { note: checkIn.note.trim() } : {}) },
        'brandret',
        `${r.id}:checkin`,
      );
      const checked = { ...r, status: 'checked in' as const, grade: checkIn.grade, checkInSite: r.site };
      await k.record({ type: 'BRAND_RETURN_WEBHOOK_QUEUED', returnId: r.id, action, payload: webhookPayload(checked, action) }, 'brandret', `${r.id}:webhook:${action}`);
    }, `Checked in at ${r.site}, grade ${checkIn.grade}. The ${action} message for the brand's system is held in the outbox; nothing has been sent.`);
  };

  const recordException = (r: BrandReturnState) => {
    if (!exc.note.trim()) return setMsg({ ok: false, t: 'Say what happened: the note is part of the claim evidence.' });
    return run(
      () =>
        k.record(
          { type: 'BRAND_RETURN_EXCEPTION', returnId: r.id, kind: exc.kind, at: Date.now(), note: exc.note.trim(), evidence: exc.evidence.split(',').map((s) => s.trim()).filter(Boolean) },
          'brandret',
          `${r.id}:exception`,
        ),
      `Recorded as ${exc.kind}. It can now be opened as a carrier claim.`,
    );
  };

  const openClaim = (r: BrandReturnState) => {
    const claim = claimForReturn(r);
    if (!claim) return setMsg({ ok: false, t: 'No claim to open: it needs a lost or damaged record, a carrier, and no claim yet.' });
    return run(async () => {
      await k.openClaim(claim);
    }, `Carrier claim opened on the claims desk for ${inr(r.valueInr)} against ${PARTY[r.carrierId ?? '']?.name ?? r.carrierId}.`);
  };

  return (
    <section className="scroll-y h-full" aria-label="Brand returns">
      <PageHead title="Brand returns" sub="For e-commerce brands: routed by the brand's rules, checked in and graded, with the refund or replacement written for the brand's own system. Webhook messages are held here, not sent." />
      {st.returns.length > 0 && (() => { const sum = brandReturnsSummary(st.returns); return (
        <p className="px-5 pt-2 text-[12.5px] text-muted" data-testid="brand-returns-summary">
          {sum.waitingPickup} waiting for pickup · {sum.pickupBooked} pickup booked, not checked in
          {sum.checkedIn ? ` · ${sum.checkedIn} checked in (${Math.round((sum.gradeAShare ?? 0) * 100)}% grade A${sum.medianDaysToCheckIn != null ? `, median ${sum.medianDaysToCheckIn.toFixed(1)} days to check-in` : ''})` : ' · none checked in yet'}
          {sum.lostOrDamaged ? ` · ${sum.lostOrDamaged} lost or damaged (${inr(sum.lostOrDamagedInr)}), ${sum.claimsOpened} with a claim opened` : ''}
        </p> ); })()}
      {msg && <div className={`px-5 py-2 text-[12.5px] ${msg.ok ? 'text-ok' : 'text-amber'}`}>{msg.t}</div>}
      <div className="grid gap-4 px-5 py-4 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="rounded-[4px] border border-line bg-panel p-3">
            <div className="mb-2 text-section font-semibold">A brand's routing rules {admin ? '' : '(admin only)'}</div>
            <div className="flex flex-wrap gap-2">
              <input aria-label="Brand" placeholder="Brand" className={input} value={ruleForm.brandId} onChange={(e) => setRuleForm({ ...ruleForm, brandId: e.target.value })} />
              <input aria-label="Default site" placeholder="Default site" className={input} value={ruleForm.site} onChange={(e) => setRuleForm({ ...ruleForm, site: e.target.value })} />
              <select aria-label="Default site kind" className={input} value={ruleForm.siteKind} onChange={(e) => setRuleForm({ ...ruleForm, siteKind: e.target.value as ReturnSiteKind })}>
                {KINDS.map((x) => (
                  <option key={x} value={x}>
                    {SITE_KIND_LABEL[x]}
                  </option>
                ))}
              </select>
              <input aria-label="Faulty items go to" placeholder="Faulty items go to (repair)" className={`${input} w-[210px]`} value={ruleForm.faultySite} onChange={(e) => setRuleForm({ ...ruleForm, faultySite: e.target.value })} />
              <input aria-label="Brand webhook address" placeholder="Brand webhook address (held, not called)" className={`${input} w-[280px] max-w-full`} value={ruleForm.webhookUrl} onChange={(e) => setRuleForm({ ...ruleForm, webhookUrl: e.target.value })} />
              <Btn kind="line" disabled={!admin} onClick={saveRules}>
                Save rules
              </Btn>
            </div>
            {[...st.rulesByBrand.values()].map((r) => (
              <div key={r.brandId} className="mt-2 text-[12px] text-muted">
                {r.brandId}: {r.rules.map((x) => `${x.reason ?? x.category ?? 'items'} → ${x.site}`).join('; ')}
                {r.rules.length ? '; ' : ''}default → {r.defaultSite ?? 'none'}
                {r.webhookUrl ? `; webhook ${r.webhookUrl} (held)` : ''}
              </div>
            ))}
          </div>

          <div className="rounded-[4px] border border-line bg-panel p-3">
            <div className="mb-2 text-section font-semibold">New return request</div>
            <div className="flex flex-wrap gap-2">
              <input aria-label="Brand for return" placeholder="Brand" className={input} value={form.brandId} onChange={(e) => setForm({ ...form, brandId: e.target.value })} />
              <input aria-label="Order reference" placeholder="Order reference" className={input} value={form.orderRef} onChange={(e) => setForm({ ...form, orderRef: e.target.value })} />
              <input aria-label="Item" placeholder="Item" className={input} value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} />
              <input aria-label="Category" placeholder="Category (optional)" className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
              <input aria-label="Quantity" placeholder="Qty" className={`${input} w-16`} value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} />
              <select aria-label="Reason" className={input} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value as BrandReturnReason })}>
                {REASONS.map((x) => (
                  <option key={x} value={x}>
                    {BRAND_REASON_LABEL[x]}
                  </option>
                ))}
              </select>
              <input aria-label="Value in rupees" placeholder="Value ₹" className={`${input} w-24`} value={form.valueInr} onChange={(e) => setForm({ ...form, valueInr: e.target.value })} />
              <Btn kind="line" onClick={request}>
                Request return
              </Btn>
            </div>
          </div>

          <div className="rounded-[4px] border border-line bg-panel p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="text-section font-semibold">Returns</span>
              <QueueFilter options={queueOptions} value={filter} onChange={setFilter} total={st.returns.length} shown={shown.length} groupLabel="Filter returns by status" countTestId="brand-returns-shown" className="" />
            </div>
            {!st.returns.length ? (
              <Empty title="No brand returns yet">Set a brand's routing rules, then record a request.</Empty>
            ) : !shown.length ? (
              <Empty title="None in this queue">No returns are {BRAND_RETURN_FILTER_LABEL[filter].toLowerCase()} right now.</Empty>
            ) : (
              <table className="w-full text-[12.5px]" aria-label="Brand returns list">
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id} className="cursor-pointer border-t border-line hover:bg-hover" {...rowOpen(() => setSel(r.id))}>
                      <td className="py-1.5 pr-2">
                        {r.brandId} · {r.orderRef}
                        <div className="text-[11.5px] text-muted">
                          {r.qty} × {r.item} · {inr(r.valueInr)} · {day(r.requestedAt)}
                        </div>
                      </td>
                      <td className="py-1.5 pr-2">
                        {r.site}
                        <div className="text-[11.5px] text-muted">{SITE_KIND_LABEL[r.siteKind]}</div>
                      </td>
                      <td className="py-1.5 text-right">
                        {r.status}
                        {r.claimed ? <div className="text-[11.5px] text-muted">claim opened</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="rounded-[4px] border border-line bg-panel p-3">
          {!cur ? (
            <Empty title="Choose a return">Book its pickup, check it in, or record it lost or damaged.</Empty>
          ) : (
            <div className="space-y-3 text-[12.5px]">
              <div>
                <span className="font-medium">
                  {cur.brandId} · order {cur.orderRef}
                </span>
                <div className="text-muted">
                  {cur.qty} × {cur.item} · {BRAND_REASON_LABEL[cur.reason]} · {inr(cur.valueInr)} · routed to {cur.site} ({SITE_KIND_LABEL[cur.siteKind].toLowerCase()}
                  {cur.ruleIndex == null ? ', brand default' : `, rule ${cur.ruleIndex + 1}`})
                </div>
                <div className="text-muted">
                  Status: {cur.status}
                  {cur.trackingRef ? ` · ${PARTY[cur.carrierId ?? '']?.name ?? cur.carrierId} tracking ${cur.trackingRef}` : ''}
                  {cur.grade ? ` · grade ${cur.grade}, next home ${GRADE_HOME[cur.grade]}` : ''}
                </div>
              </div>

              {cur.status === 'requested' && (
                <div className="flex flex-wrap gap-2">
                  <select aria-label="Pickup carrier" className={input} value={pickup.carrierId} onChange={(e) => setPickup({ ...pickup, carrierId: e.target.value })}>
                    {PARTIES.filter((p) => p.kind === 'road').map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input aria-label="Tracking reference" placeholder="Tracking reference" className={input} value={pickup.trackingRef} onChange={(e) => setPickup({ ...pickup, trackingRef: e.target.value })} />
                  <Btn kind="line" onClick={() => bookPickup(cur)}>
                    Book pickup
                  </Btn>
                </div>
              )}

              {cur.status === 'pickup booked' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <input aria-label="Photo references" placeholder="Photo references, comma separated" className={input} value={checkIn.photos} onChange={(e) => setCheckIn({ ...checkIn, photos: e.target.value })} />
                    <select aria-label="Grade" className={input} value={checkIn.grade} onChange={(e) => setCheckIn({ ...checkIn, grade: e.target.value as Grade })}>
                      {GRADES.map((g) => (
                        <option key={g} value={g}>
                          {GRADE_LABEL[g]}
                        </option>
                      ))}
                    </select>
                    <input aria-label="Check-in note" placeholder="Note (optional)" className={input} value={checkIn.note} onChange={(e) => setCheckIn({ ...checkIn, note: e.target.value })} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Btn kind="line" onClick={() => doCheckIn(cur, 'refund')}>
                      Check in, tell brand: refund
                    </Btn>
                    <Btn kind="line" onClick={() => doCheckIn(cur, 'replacement')}>
                      Check in, tell brand: replacement
                    </Btn>
                  </div>
                  <div className="text-[11.5px] text-muted">The message to the brand's system is held in the outbox below. Nothing is sent from here, and no refund is made here.</div>
                </div>
              )}

              {(cur.status === 'pickup booked' || cur.status === 'checked in') && (
                <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                  <select aria-label="Exception kind" className={input} value={exc.kind} onChange={(e) => setExc({ ...exc, kind: e.target.value as 'lost' | 'damaged' })}>
                    <option value="lost">Lost by carrier</option>
                    <option value="damaged">Damaged by carrier</option>
                  </select>
                  <input aria-label="What happened" placeholder="What happened" className={input} value={exc.note} onChange={(e) => setExc({ ...exc, note: e.target.value })} />
                  <input aria-label="Evidence references" placeholder="Evidence references, comma separated" className={input} value={exc.evidence} onChange={(e) => setExc({ ...exc, evidence: e.target.value })} />
                  <Btn kind="line" onClick={() => recordException(cur)}>
                    Record {exc.kind}
                  </Btn>
                </div>
              )}

              {cur.exception && !cur.claimed && (
                <Btn kind="line" onClick={() => openClaim(cur)}>
                  Open carrier claim ({inr(cur.valueInr)})
                </Btn>
              )}
              {cur.claimed && <div className="text-muted">A carrier claim for this return is open on the claims desk.</div>}

              {!!cur.outbox.length && (
                <div className="border-t border-line pt-3">
                  <div className="mb-1 font-medium">Held webhook outbox</div>
                  {cur.outbox.map((o) => (
                    <div key={o.action} className="mb-2 rounded-[4px] bg-raise p-2 text-[11.5px]">
                      <div>
                        {o.action} · queued {day(o.queuedAt)} · <span className="text-amber">held, not sent</span>
                      </div>
                      <pre className="mt-1 overflow-x-auto text-muted">{JSON.stringify(o.payload, null, 1)}</pre>
                    </div>
                  ))}
                </div>
              )}
              {!!cur.photos.length && <div className="text-muted">Check-in photos: {cur.photos.join(', ')}</div>}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
