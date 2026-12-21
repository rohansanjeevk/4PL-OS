// Paying and posting (#562): after an admin approves a payment run, its vouchers are posted to the team's accounting
// system and its payout instruction is made for the team's bank, each as an event with the other side's reference.
//
// The OS never holds money and never pays on its own: every step here needs the run's approval event first and is
// itself an admin's act (rule 4). The instruction is an ISO 20022 customer credit transfer (pain.001.001.03), the
// format corporate banking APIs and bulk upload portals take; the bank's own approval flow stays with the bank, and the
// bank's reference comes back as PAYOUT_CONFIRMED. Carrier bank details are never made up (rule 7): a carrier without
// them stops the instruction. In the sandbox the accounting system and the bank are simulated, practice payees stand
// in for missing details, and every file and event says so (rule 8). Posting to a real accounting system or bank API
// needs a server provider with the team's credentials (the connector framework, #550, #551), not built yet.
import type { AcctSettings, PayeeLine, RunForExport, Voucher } from './acctexport';
import { credits, debits, IFSC_RE, ACCOUNT_RE } from './acctexport';
import { hash } from './ids';
import type { FamilyId } from './eventfamily';

export const PAIN_FORMAT = 'pain.001.001.03';
export type PayoutEvent =
  | { type: 'RUN_POSTED'; runId: string; target: string; reference: string; vouchers: number; debitInr: number; creditInr: number; simulated: boolean }
  | { type: 'PAYOUT_INSTRUCTED'; runId: string; format: typeof PAIN_FORMAT; msgId: string; lines: number; netInr: number; fingerprint: string; simulated: boolean }
  | { type: 'PAYOUT_CONFIRMED'; runId: string; bankRef: string; simulated: boolean };

export interface PayoutState {
  posted?: { target: string; reference: string; at: number; by: string; simulated: boolean };
  instructed?: { msgId: string; netInr: number; lines: number; at: number; by: string; simulated: boolean };
  confirmed?: { bankRef: string; at: number; by: string; simulated: boolean };
}
type Ev = { type: string; recordedAt: number; actor: string };
/** Per run: posted, instructed, confirmed. A step counts only for an approved run, and confirmation only after an instruction. */
export function projectPayouts(events: readonly Ev[], approved: ReadonlySet<string>): Map<string, PayoutState> {
  const m = new Map<string, PayoutState>();
  for (const e0 of events) {
    const e = e0 as Ev & Partial<{ runId: string; target: string; reference: string; msgId: string; netInr: number; lines: number; bankRef: string; simulated: boolean }>;
    if (!e.runId || !approved.has(e.runId)) continue;
    const s = m.get(e.runId) ?? {};
    const who = { at: e.recordedAt, by: e.actor, simulated: !!e.simulated };
    if (e.type === 'RUN_POSTED' && !s.posted && e.reference) s.posted = { target: e.target ?? '', reference: e.reference, ...who };
    else if (e.type === 'PAYOUT_INSTRUCTED' && !s.instructed && e.msgId) s.instructed = { msgId: e.msgId, netInr: e.netInr ?? 0, lines: e.lines ?? 0, ...who };
    else if (e.type === 'PAYOUT_CONFIRMED' && s.instructed && !s.confirmed && e.bankRef) s.confirmed = { bankRef: e.bankRef, ...who };
    m.set(e.runId, s);
  }
  return m;
}

// ---------- the guards: every step after the approval, by an admin ----------
function must(run: Pick<RunForExport, 'status'>, isAdmin: boolean, what: string) {
  if (!isAdmin) throw new Error(`Only an admin can ${what}.`);
  if (run.status !== 'approved') throw new Error(`The run must be approved before you ${what}.`);
}
export function postEvent(run: RunForExport, vouchers: Voucher[], target: string, reference: string, state: PayoutState | undefined, isAdmin: boolean, simulated: boolean): Extract<PayoutEvent, { type: 'RUN_POSTED' }> {
  must(run, isAdmin, 'post a payment run');
  if (state?.posted) throw new Error(`Already posted (${state.posted.reference}).`);
  if (!vouchers.length) throw new Error('The run has no vouchers to post.');
  if (!reference.trim()) throw new Error('The accounting system gave no reference.');
  const d = vouchers.reduce((a, v) => a + debits(v), 0);
  const c = vouchers.reduce((a, v) => a + credits(v), 0);
  return { type: 'RUN_POSTED', runId: run.id, target: target.slice(0, 80), reference: reference.trim().slice(0, 80), vouchers: vouchers.length, debitInr: Math.round(d * 100) / 100, creditInr: Math.round(c * 100) / 100, simulated };
}
export function instructEvent(run: RunForExport, file: PayoutFile, state: PayoutState | undefined, isAdmin: boolean): Extract<PayoutEvent, { type: 'PAYOUT_INSTRUCTED' }> {
  must(run, isAdmin, 'make the payout instruction');
  if (state?.instructed) throw new Error(`An instruction was already made (${state.instructed.msgId}).`);
  if (!file.xml) throw new Error(file.problems.join(' '));
  return { type: 'PAYOUT_INSTRUCTED', runId: run.id, format: PAIN_FORMAT, msgId: file.msgId, lines: file.lines, netInr: file.netInr, fingerprint: hash(file.xml), simulated: file.simulated };
}
export function confirmEvent(run: RunForExport, bankRef: string, state: PayoutState | undefined, isAdmin: boolean, simulated: boolean): Extract<PayoutEvent, { type: 'PAYOUT_CONFIRMED' }> {
  must(run, isAdmin, "record the bank's reference");
  if (!state?.instructed) throw new Error('Make the payout instruction first.');
  if (state.confirmed) throw new Error(`Already confirmed (${state.confirmed.bankRef}).`);
  const ref = bankRef.trim();
  if (!/^[A-Za-z0-9/_-]{4,40}$/.test(ref)) throw new Error("The bank's reference is 4 to 40 letters, digits, dashes or slashes.");
  return { type: 'PAYOUT_CONFIRMED', runId: run.id, bankRef: ref, simulated };
}

// ---------- the payout instruction ----------
export interface PayoutFile {
  xml: string | null;
  msgId: string;
  lines: number;
  netInr: number;
  problems: string[];
  simulated: boolean;
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const iso = (t: number) => new Date(t).toISOString().slice(0, 19);
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
const amt = (v: number) => v.toFixed(2);
/** Practice bank details for the sandbox only: plainly not real (bank code SIMB). */
export const practicePayee = (partyId: string) => ({ name: undefined, account: `9${hash(`acct:${partyId}`).replace(/[^0-9]/g, '').padEnd(11, '0').slice(0, 11)}`, ifsc: 'SIMB0000001' });
export const PRACTICE_DEBTOR = '900000000001';

/** The run's payout as pain.001.001.03: one credit transfer per carrier, the net of TDS, from the team's account. */
export function payoutFile(x: { run: RunForExport; lines: PayeeLine[]; settings: AcctSettings; payerName: string; carrierName: (id: string) => string | undefined; simulated: boolean; createdAt: number }): PayoutFile {
  const msgId = `${x.run.number}-${hash(`${x.run.id}:${x.createdAt}`).slice(0, 6)}`.replace(/[^A-Za-z0-9-]/g, '').slice(0, 35);
  const problems: string[] = [];
  const debtor = x.settings.bankAccount?.trim() || (x.simulated ? PRACTICE_DEBTOR : '');
  if (!debtor) problems.push('Set the account payments leave from (Accounting export → settings).');
  const pay = x.lines.filter((l) => l.netInr > 0.005);
  const rows = pay.map((l) => {
    const p = x.settings.payees[l.partyId] ?? (x.simulated ? practicePayee(l.partyId) : undefined);
    const name = p?.name || x.carrierName(l.partyId) || l.partyId;
    if (!p) problems.push(`No bank details for ${name}.`);
    else if (!ACCOUNT_RE.test(p.account) || !IFSC_RE.test(p.ifsc)) problems.push(`The bank details for ${name} are not valid.`);
    return { l, p, name };
  });
  if (!pay.length) problems.push('Nothing in the run is to be paid.');
  const netInr = Math.round(pay.reduce((a, l) => a + l.netInr, 0) * 100) / 100;
  const base = { msgId, lines: pay.length, netInr, simulated: x.simulated };
  if (problems.length) return { xml: null, problems, ...base };
  const tx = rows
    .map(
      ({ l, p, name }, i) => `      <CdtTrfTxInf>
        <PmtId><EndToEndId>${esc(`${x.run.number}-${i + 1}`.slice(0, 35))}</EndToEndId></PmtId>
        <Amt><InstdAmt Ccy="INR">${amt(l.netInr)}</InstdAmt></Amt>
        <CdtrAgt><FinInstnId><ClrSysMmbId><MmbId>${esc(p!.ifsc)}</MmbId></ClrSysMmbId></FinInstnId></CdtrAgt>
        <Cdtr><Nm>${esc(name.slice(0, 70))}</Nm></Cdtr>
        <CdtrAcct><Id><Othr><Id>${esc(p!.account)}</Id></Othr></Id></CdtrAcct>
        <RmtInf><Ustrd>${esc(`${x.simulated ? 'SIMULATED ' : ''}${l.invoices.join(' ')}${l.tdsInr > 0 ? ` less TDS ${amt(l.tdsInr)}` : ''}`.slice(0, 140))}</Ustrd></RmtInf>
      </CdtTrfTxInf>`,
    )
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${x.simulated ? 'Practice data: simulated payees and amounts, not for a bank.' : `Payment run ${esc(x.run.number)}, approved in 4PL OS.`} -->
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:${PAIN_FORMAT}">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${esc(msgId)}</MsgId>
      <CreDtTm>${iso(x.createdAt)}</CreDtTm>
      <NbOfTxs>${pay.length}</NbOfTxs>
      <CtrlSum>${amt(netInr)}</CtrlSum>
      <InitgPty><Nm>${esc(x.payerName.slice(0, 70))}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${esc(x.run.number.slice(0, 35))}</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <NbOfTxs>${pay.length}</NbOfTxs>
      <CtrlSum>${amt(netInr)}</CtrlSum>
      <ReqdExctnDt>${ymd(x.run.payOn)}</ReqdExctnDt>
      <Dbtr><Nm>${esc(x.payerName.slice(0, 70))}</Nm></Dbtr>
      <DbtrAcct><Id><Othr><Id>${esc(debtor)}</Id></Othr></Id></DbtrAcct>
      <DbtrAgt><FinInstnId/></DbtrAgt>
${tx}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>
`;
  return { xml, problems: [], ...base };
}

// ---------- the simulated accounting system and bank (sandbox only) ----------
export const SIM_LEDGER = 'Simulated accounting system';
export const simPostReference = (runId: string, vouchers: Voucher[]) => `SIM-JV-${hash(`${runId}:${vouchers.map((v) => v.number).join(',')}`).slice(0, 8).toUpperCase()}`;
export const simBankReference = (msgId: string) => `SIMBANK-${hash(`bank:${msgId}`).slice(0, 10).toUpperCase()}`;
export const payoutKey = (runId: string, step: 'posted' | 'instructed' | 'confirmed') => `${runId}:${step}`;

/** Security-pack family of each PayoutEvent (#487, per-module maps). */
export const PAYOUT_EVENT_FAMILY: Record<PayoutEvent['type'], FamilyId> = {
  PAYOUT_CONFIRMED: 'billing',
  PAYOUT_INSTRUCTED: 'billing',
  RUN_POSTED: 'billing',
};
