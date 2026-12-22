// The consent page for the MCP connector (oauth-consent.html, #23). When an assistant asks to connect, Supabase's OAuth
// 2.1 server sends the person here with ?authorization_id=…; the page shows which assistant is asking and, once they
// approve or deny, sends them back to it (supabase.auth.oauth.getAuthorizationDetails / approveAuthorization /
// denyAuthorization). The person signs in to the app first, in this browser: the page uses that session and never
// asks for a password. What the assistant can then read is what the person can read, and nothing it can change.
import { supabaseClient, supabaseConfig } from '@/kernel/providers/supabase';

const app = document.getElementById('app')!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const show = (html: string) => (app.innerHTML = html);
const fail = (t: string) => show(`<h1>Connect an assistant</h1><p class="note bad">${esc(t)}</p>`);

async function main() {
  const id = new URLSearchParams(location.search).get('authorization_id');
  if (!id || !/^[A-Za-z0-9_-]{8,200}$/.test(id)) return fail('This page is opened by an assistant asking to connect. The link has no request in it.');
  const cfg = supabaseConfig();
  if (!cfg) return fail('This copy of the app has no sign-in set up, so no assistant can connect to it.');
  const sb = supabaseClient(cfg);
  const { data: u } = await sb.auth.getUser();
  if (!u.user) {
    show(`<h1>Connect an assistant</h1><p>Sign in to 4PL OS in this browser first, then come back to this tab.</p>
      <div class="row"><a href="/" target="_blank" rel="noopener"><button class="go">Open 4PL OS to sign in</button></a><button id="again">I have signed in</button></div>`);
    document.getElementById('again')!.onclick = () => location.reload();
    return;
  }
  const { data, error } = await sb.auth.oauth.getAuthorizationDetails(id);
  if (error || !data) return fail(error?.message ?? 'The request could not be read. Ask the assistant to connect again.');
  // already approved before: straight back to the assistant
  if (!('authorization_id' in data)) return void location.assign(data.redirect_url);
  const client = data.client?.name || 'An assistant';
  let host = '';
  try {
    host = new URL(data.redirect_uri).host;
  } catch {
    host = data.redirect_uri;
  }
  show(`<h1>Connect ${esc(client)} to 4PL OS?</h1>
    <p>${esc(client)} (returning to <b>${esc(host)}</b>) asks to act for <b>${esc(u.user.email ?? 'you')}</b>.</p>
    <ul><li>It can read what you can read in the live workspace: shipments, forecasts and, for team members, exceptions.</li>
    <li>It cannot change anything, and its answers never include prices, costs or margin.</li>
    <li>To stop it, remove the connector in the assistant.</li></ul>
    <p class="muted">Approve only if you started this from the assistant yourself.</p>
    <div class="row"><button class="go" id="yes">Approve</button><button id="no">Deny</button></div><p id="msg"></p>`);
  const decide = async (yes: boolean) => {
    for (const b of app.querySelectorAll('button')) b.disabled = true;
    const r = yes ? await sb.auth.oauth.approveAuthorization(id) : await sb.auth.oauth.denyAuthorization(id);
    if (r.error || !r.data) {
      document.getElementById('msg')!.innerHTML = `<span class="note bad">${esc(r.error?.message ?? 'That did not go through.')}</span>`;
      for (const b of app.querySelectorAll('button')) b.disabled = false;
      return;
    }
    location.assign(r.data.redirect_url);
  };
  document.getElementById('yes')!.onclick = () => void decide(true);
  document.getElementById('no')!.onclick = () => void decide(false);
}
main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
