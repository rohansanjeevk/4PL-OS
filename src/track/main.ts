// The consignee's tracking page (track.html, issue #382): one shipment, read only, no sign-in. The token is after
// the #, so it reaches no server log; the page sends it to one database function that checks it and returns that
// shipment's client-safe steps (supabase/migrations/…_tracking_links.sql). Everything shown is worked out here by the
// app's own projection and arrival range (kernel/tracklink.ts).
import type { KernelEvent } from '@/kernel/types';
import { MODE_LABEL } from '@/kernel/ref';
import { trackPage, type LinkBands } from '@/kernel/tracklink';
import { COVERAGE } from '@/kernel/conformal';

declare global {
  interface Window {
    __BACKEND?: { supabaseUrl?: string; supabaseKey?: string };
  }
}

const app = document.getElementById('app')!;
const token = new URLSearchParams(location.hash.slice(1)).get('t') ?? '';
const base = window.__BACKEND?.supabaseUrl;
const key = window.__BACKEND?.supabaseKey;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const when = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' });
const show = (html: string) => (app.innerHTML = html);

interface LinkView {
  events: KernelEvent[];
  bands?: LinkBands;
  until?: number;
}

async function view(): Promise<LinkView> {
  const r = await fetch(`${base}/rest/v1/rpc/tracking_link_view`, {
    method: 'POST',
    headers: { apikey: key!, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(data?.message ?? `The server answered ${r.status}.`);
  return data as LinkView;
}

async function main() {
  if (!base || !key) return show('<p class="note bad">Tracking is not available on this copy of the app.</p>');
  if (!token) return show('<p class="note bad">This link is incomplete. Open it again from the message you were sent.</p>');
  let v: LinkView;
  try {
    v = await view();
  } catch (e) {
    return show(`<p class="note bad">${esc((e as Error).message)}</p>`);
  }
  const now = Date.now();
  const p = trackPage(v.events ?? [], v.bands, now);
  if (!p) return show('<p class="note bad">There is nothing to show for this shipment yet.</p>');
  const { row: r, range, pod } = p;
  const refs = Object.entries(r.refs).map(([k, x]) => `${esc(k)} ${esc(x)}`).join(' · ');
  const arrival = r.delivered
    ? `<p class="big">Delivered ${esc(when(r.expectedDelivery))}</p>${pod ? '<p class="note good">Proof of delivery received.</p>' : ''}`
    : `<p class="muted">Expected arrival</p><p class="big">${esc(when(r.expectedDelivery))}</p>${
        range
          ? `<p>Likely between ${esc(when(range.lo))} and ${esc(when(range.hi))}.</p><p class="muted">About ${Math.round(COVERAGE * 100)} in 100 past deliveries like this arrived inside a range worked out this way (from ${esc(range.band.n.toLocaleString())} earlier forecasts).</p>`
          : '<p class="muted">Too few past deliveries to give a range yet.</p>'
      }<p class="muted">Planned for ${esc(when(r.plannedDelivery))}.</p>`;
  show(`<h1>Shipment ${esc(r.ref)}</h1>
    <p class="muted">${esc(MODE_LABEL[r.mode] ?? r.mode)}: ${esc(r.from)} to ${esc(r.to)}</p>
    <p><b>${esc(r.status)}</b></p>
    ${arrival}
    <dl>
      <dt>Latest step</dt><dd>${r.last ? `${esc(r.last.what)}, ${esc(r.last.where)}, ${esc(when(r.last.at))}` : 'None yet'}</dd>
      ${r.next ? `<dt>Next step</dt><dd>${esc(r.next.what)}, ${esc(r.next.where)}, expected ${esc(when(r.next.at))}</dd>` : ''}
      ${refs ? `<dt>References</dt><dd>${refs}</dd>` : ''}
    </dl>
    <p class="muted">Shown as recorded by the logistics team, updated ${esc(when(now))}.${v.until ? ` This link works until ${esc(day(v.until))}.` : ''}</p>`);
}

void main();
