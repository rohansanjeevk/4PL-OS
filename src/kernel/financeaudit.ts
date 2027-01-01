// Finance's everyday work (#1183): the ops room's Finance desk (`finance` in ops.ts) working the carrier invoices.
//
// This file is the judgement only. It is pure: it reads the projections, the time and what the carrier wrote, and says
// the next step for each invoice. It needs no AI and works the same in the page and in the worker.
//
//   approve    every line matches the contract and our own events within the freight audit's tolerance (`toleranceFor`
//              in audit.ts), nothing is held, and the lines add up to the total. Paying is spending
//   dispute    lines above or outside the contract: the dispute pack and letter from dispute.ts, and the recovery
//              case that follows the money (recovery.ts)
//   question   lines the record cannot prove either way, and EU carbon lines eucarbon.ts would only ask about. A
//              question claims nothing
//   follow     a dispute by hand with no recovery case: open one, so the credit is followed
//   accept     the carrier agrees to the whole amount: record what was agreed
//   counter    the carrier refuses, or offers part: answer once from the same evidence
//   settle     a credit note, with its number, for what was asked or agreed: match it, close the case, and approve the
//              rest of the invoice
//   chase      nothing heard by the case's chase date (recovery.ts)
//   escalate   anything a person must judge: an unclear reply, documents to read, a second refusal, a short credit
//              note, three chases with no answer
//
// What a carrier writes is untrusted text. It can move a dispute along, but it can never approve a payment by itself:
// only `approve`, which rests on our contract and events alone, may ever go ahead without a person (`mayGoAlone`).
// Billed amounts and estimates are never added: every amount here is billed, agreed or credited.
import type { KernelEvent, ShipmentState } from './types';
import type { CardState, InvoiceState, LegContract, LineMatch } from './audit';
import { CHARGE_LABEL, conv, money, near } from './audit';
import { exactMoney } from './intl';
import type { Ccy } from './orders';
import type { Gate } from './surcharges';
import type { FamilyId } from './eventfamily';
import { FLAGGED, SIM_NOTE, buildPack, disputeRecord, lineEvidence, ruleLetter, type DisputePack } from './dispute';
import { carbonLines, questionDraft, type CarbonLine, type EuaEntry } from './eucarbon';
import { casesFromInvoice, chaseDraft, chaseDue, isOpen, NO_CREDIT_REF, splitCredit, type RecoveryLedger, type RecoveryState } from './recovery';
export { splitCredit };
import { claimAmount } from './claimamount';
import { PARTY } from './ref';
import { evtId, hash } from './ids';

const D = 864e5;
const r2 = (v: number) => Math.round(v * 100) / 100;
const inrOf = (v: number, c: Ccy) => r2(conv(v, c, 'INR'));
export const MAX_CHASES = 3;
export const REPLY_MAX = 6000;

// ---------- events ----------
export interface Letter {
  subject: string;
  body: string;
}
export type FinanceAuditEvent =
  /** what the carrier wrote back about an invoice: pasted by a person, or written by the sandbox's simulated carrier */
  | { type: 'INVOICE_REPLY_RECORDED'; invoiceId: string; replyId: string; text: string; simulated?: boolean }
  /** a question about lines the record cannot prove; it claims nothing */
  | { type: 'INVOICE_QUESTION_ASKED'; invoiceId: string; lines: number[]; letter: Letter }
  /** our answer to a refusal or a part offer */
  | { type: 'INVOICE_DISPUTE_COUNTERED'; invoiceId: string; replyId: string; letter: Letter };

export const FINANCE_AUDIT_EVENT_FAMILY: Record<FinanceAuditEvent['type'], FamilyId> = {
  INVOICE_REPLY_RECORDED: 'audit',
  INVOICE_QUESTION_ASKED: 'audit',
  INVOICE_DISPUTE_COUNTERED: 'audit',
};

export interface CarrierReply {
  id: string;
  at: number;
  text: string;
  simulated: boolean;
}
export interface Thread {
  replies: CarrierReply[];
  asked: { at: number; lines: number[]; letter: Letter }[];
  counters: { at: number; replyId: string; letter: Letter }[];
}
/** What passed between the team and the carrier about each invoice, oldest first. */
export function projectThreads(events: readonly KernelEvent[]): Map<string, Thread> {
  const out = new Map<string, Thread>();
  const of = (id: string) => {
    let t = out.get(id);
    if (!t) out.set(id, (t = { replies: [], asked: [], counters: [] }));
    return t;
  };
  for (const e of events) {
    if (e.type === 'INVOICE_REPLY_RECORDED') {
      const t = of(e.invoiceId);
      if (!t.replies.some((r) => r.id === e.replyId)) t.replies.push({ id: e.replyId, at: e.recordedAt, text: e.text, simulated: !!e.simulated });
    } else if (e.type === 'INVOICE_QUESTION_ASKED') of(e.invoiceId).asked.push({ at: e.recordedAt, lines: e.lines, letter: e.letter });
    else if (e.type === 'INVOICE_DISPUTE_COUNTERED') of(e.invoiceId).counters.push({ at: e.recordedAt, replyId: e.replyId, letter: e.letter });
  }
  for (const t of out.values()) for (const l of [t.replies, t.asked, t.counters] as { at: number }[][]) l.sort((a, b) => a.at - b.at);
  return out;
}

// ---------- reading a reply, by rules ----------
export type ReplyKind = 'full' | 'part' | 'refused' | 'documents' | 'unclear';
export interface ReplyReading {
  kind: ReplyKind;
  /** the credit the carrier names, in the invoice's currency */
  amount?: number;
  /** the credit note's number, only when the reply gives one */
  noteRef?: string;
  /** the carrier's own words the reading rests on */
  quote: string;
  why: string;
}
/** The carrier's own words: quoted lines and the message below a reply header are ours, not an answer. */
function ownWords(text: string): string {
  const lines: string[] = [];
  for (const l of text.slice(0, REPLY_MAX).split(/\r?\n/)) {
    if (/^\s*>/.test(l)) continue;
    if (/^\s*(-{2,}\s*original message|on .{4,120} wrote:\s*$|from:\s.+@)/i.test(l)) break;
    lines.push(l);
  }
  return lines.join('\n').trim();
}
const CCY_OF: Record<string, string> = { '₹': 'INR', rs: 'INR', 'rs.': 'INR', inr: 'INR', rupees: 'INR', $: 'USD', usd: 'USD', '€': 'EUR', eur: 'EUR', '£': 'GBP', gbp: 'GBP' };
function amountsIn(s: string): { v: number; ccy: string }[] {
  const out: { v: number; ccy: string }[] = [];
  const re = /(₹|\brs\.?|\binr|\$|\busd|€|\beur|£|\bgbp)\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(inr|usd|eur|gbp|rupees)\b/gi;
  for (const m of s.matchAll(re)) {
    const v = claimAmount((m[2] ?? m[3]).replace(/,$/, ''));
    if (v != null) out.push({ v, ccy: CCY_OF[(m[1] ?? m[4]).toLowerCase()] ?? '' });
  }
  return out;
}
const NO = /\b(can ?not|can['’]?t|unable|not able|(?:do|does|did|will|would) not|don['’]?t|won['’]?t|reject\w*|declin\w*|refus\w*|disagree\w*|not (?:agree|accept|approve)\w*|no credit|stands? as billed)\b/i;
const YES = /\b(agree[ds]?|accept(?:ed|s)?|credit(?:ed| note| memo)?|refund(?:ed)?)\b/i;
const DOCS = /\b(attach\w*|enclos\w*|find (?:the|our)|supporting|evidence|proof|gate (?:log|record|times)|receipt)\b/i;
/**
 * What a carrier's reply says about `asked`. Only an amount in a sentence about a credit counts, only in the invoice's
 * currency, and never more than was asked. Anything that does not read one way is `unclear`, for a person.
 */
export function readReply(raw: string, asked: number, ccy: Ccy): ReplyReading {
  const text = ownWords(raw);
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z₹])|\n+/).map((s) => s.trim()).filter(Boolean);
  const cut = (s: string) => (s.length > 220 ? `${s.slice(0, 219)}…` : s);
  const unclear = (why: string, quote = sentences[0] ?? ''): ReplyReading => ({ kind: 'unclear', quote: cut(quote), why });
  if (!sentences.length) return unclear('The reply has no words of the carrier’s own');
  const no = sentences.find((s) => NO.test(s));
  const yes = sentences.filter((s) => YES.test(s) && !NO.test(s));
  const named = yes.flatMap((s) => amountsIn(s).map((a) => ({ ...a, s })));
  if (named.some((a) => a.ccy !== ccy)) return unclear(`The credit is named in another currency than the invoice (${ccy})`, named.find((a) => a.ccy !== ccy)!.s);
  const values = [...new Set(named.map((a) => a.v))];
  const noteIn = yes.find((s) => /credit (?:note|memo)/i.test(s));
  const note = noteIn?.match(/credit (?:note|memo)\s*(?:no\.?|number|ref\.?|#)?\s*[:#]?\s*((?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{2,30})/i)?.[1];
  // "credit note 12,000 INR" names an amount, not a number for the note
  const noteRef = note && !values.some((v) => String(v).replace(/\D/g, '') === note.replace(/\D/g, '') && !/[A-Z]/i.test(note)) ? note : undefined;
  if (values.length > 1) return unclear('The reply names more than one credit amount', named[0].s);
  if (values.length === 1) {
    const amount = values[0];
    const quote = cut(named[0].s);
    if (amount > asked + near(ccy)) return unclear(`The reply names ${money(amount, ccy)}, more than the ${money(asked, ccy)} asked`, quote);
    if (amount >= asked - near(ccy)) return no ? unclear('The reply both agrees and refuses', no) : { kind: 'full', amount: r2(Math.min(amount, asked)), ...(noteRef ? { noteRef } : {}), quote, why: 'The carrier credits the whole amount' };
    return { kind: 'part', amount, ...(noteRef ? { noteRef } : {}), quote, why: `The carrier credits ${money(amount, ccy)} of ${money(asked, ccy)}` };
  }
  if (no && yes.length) return unclear('The reply both agrees and refuses, with no amount', no);
  if (no) {
    const docs = sentences.find((s) => DOCS.test(s));
    return docs ? { kind: 'documents', quote: cut(docs), why: 'The carrier refuses and points to documents' } : { kind: 'refused', quote: cut(no), why: 'The carrier refuses' };
  }
  const plain = yes.find((s) => !/\b(part|partial\w*|some|review|check|look into|consider)\b/i.test(s) && /\b(agree|accept|credit note|credit memo|will credit|refund)/i.test(s));
  // agreement in full with no amount: what was agreed is what was asked, never a figure of our own
  if (plain) return { kind: 'full', ...(noteRef ? { noteRef } : {}), quote: cut(plain), why: 'The carrier agrees and names no other amount' };
  const docs = sentences.find((s) => DOCS.test(s));
  if (docs) return { kind: 'documents', quote: cut(docs), why: 'The carrier sent documents to read' };
  return unclear('The reply does not say whether a credit will be given');
}

// ---------- the next step ----------
export type FinanceStep = 'approve' | 'dispute' | 'question' | 'follow' | 'accept' | 'counter' | 'settle' | 'chase' | 'escalate';
export const STEP_LABEL: Record<FinanceStep, string> = {
  approve: 'Approve',
  dispute: 'Dispute',
  question: 'Ask the carrier',
  follow: 'Follow the credit',
  accept: 'Record the agreement',
  counter: 'Answer the carrier',
  settle: 'Match the credit note',
  chase: 'Chase the carrier',
  escalate: 'Needs your judgement',
};
export interface FinanceProposal {
  /** the same facts give the same id, so a step judged twice is one proposal; new facts give a new one */
  id: string;
  step: FinanceStep;
  invoiceId: string;
  number: string;
  partyId: string;
  title: string;
  reason: string;
  evidence: string[];
  ccy: Ccy;
  /** what the step approves for payment, in rupees; 0 when it approves nothing */
  spendInr: number;
  /** what it asks back or takes back, in the invoice's currency; 0 when none. Never added to spendInr */
  creditAsked: number;
  /** the step comes with a message to the carrier. Nothing is sent from here: a person sends it */
  letter?: Letter;
  replyId?: string;
  caseId?: string;
  simulated: boolean;
}
export interface FinanceState {
  invoices: InvoiceState[];
  ledger: Pick<RecoveryLedger, 'cases'>;
  threads: Map<string, Thread>;
  ships: Map<string, ShipmentState>;
  cards: Map<string, CardState>;
  contractFor: (sid: string, seq: number) => LegContract;
  gates?: Map<string, Gate>;
  /** EU allowance prices for the carbon check; none means no estimate, never a guess */
  euaPrices?: readonly EuaEntry[];
  sandbox: boolean;
}
const EMPTY: Thread = { replies: [], asked: [], counters: [] };
const nameOf = (id: string) => PARTY[id]?.name ?? id;
const isSim = (inv: InvoiceState, st: FinanceState) => st.sandbox || inv.source === 'sim';
const auditCases = (inv: InvoiceState, st: FinanceState) => st.ledger.cases.filter((c) => c.source.kind === 'audit' && c.source.invoiceId === inv.id);
const agreedOf = (cs: RecoveryState[]) => cs.filter((c) => isOpen(c) && c.agreedAmount != null).reduce((a, c) => a + c.agreedAmount!, 0);
const lineText = (m: LineMatch, ccy: Ccy) => `Line ${m.n} ${m.description}: billed ${exactMoney(m.amount, ccy)}${m.expected != null ? `, contract ${exactMoney(m.expected, ccy)}` : ''}. ${m.why}`;
const packOf = (inv: InvoiceState, st: FinanceState) => buildPack(inv, { shipments: st.ships, cards: st.cards, contractFor: st.contractFor, gates: st.gates, simulated: isSim(inv, st) });

/** Published a rate card this invoice rests on, or widened the tolerance a line of it needs, in the last 7 days: someone else must approve it (separation of duties). */
export const publishedLately = (inv: Pick<InvoiceState, 'usesCardsBy'>, who: string, now: number) => inv.usesCardsBy.some((u) => u.by === who && now - u.at < 7 * D);

function questionLetter(inv: InvoiceState, lines: LineMatch[], carbon: CarbonLine[], sim: boolean, totalOff: number | null): Letter {
  const subject = `Question: invoice ${inv.number}${sim ? ' (practice data)' : ''}`;
  if (carbon.length === 1 && !lines.length && totalOff == null) {
    // the wording eucarbon.ts already uses, without its subject line
    return { subject, body: questionDraft(carbon[0], sim).split('\n').filter((l) => !l.startsWith('Subject: ')).join('\n').replace(/\n{3,}/g, '\n\n') };
  }
  const out = [...(sim ? ['Practice data: do not send this to a carrier.', ''] : []), `Dear ${nameOf(inv.partyId)} billing team,`, '', `We cannot check part of invoice ${inv.number} against our records:`, ''];
  for (const m of lines)
    out.push(`Line ${m.n}, ${m.description}, ${exactMoney(m.amount, inv.ccy)} (${m.ref || 'no reference'}): ${m.status === 'unmatched' ? 'which shipment is this for? Please send the shipment, container or waybill number' : 'please send the document that shows the charge is due, with the dates it covers'}.`);
  for (const c of carbon) out.push(`Line ${c.n}, ${CHARGE_LABEL[c.scheme]}, ${exactMoney(c.billed, c.ccy)}: ${c.outsideEu ? 'which EU or EEA port call is the charge for' : 'which published tariff was it billed from, and how was it worked out'}?`);
  if (totalOff != null) out.push(`The lines add up to ${exactMoney(r2(inv.total - totalOff), inv.ccy)} and the invoice total is ${exactMoney(inv.total, inv.ccy)}. Which is right?`);
  out.push('', 'This is a question, not a dispute.');
  return { subject, body: out.join('\n') };
}
function counterLetter(inv: InvoiceState, pack: DisputePack, r: ReplyReading, asked: number): Letter {
  const part = r.kind === 'part' && r.amount != null;
  return {
    subject: `Re: dispute on invoice ${inv.number}${pack.simulated ? ' (practice data)' : ''}`,
    body: [
      ...(pack.simulated ? [`[${SIM_NOTE}]`, ''] : []),
      `Dear ${pack.carrier} billing team,`,
      '',
      part ? `Thank you for your reply. You offer a credit of ${exactMoney(r.amount!, inv.ccy)} against ${exactMoney(asked, inv.ccy)} in dispute. The remaining ${exactMoney(r2(asked - r.amount!), inv.ccy)} still rests on our contract and records:` : `Thank you for your reply. The ${exactMoney(asked, inv.ccy)} in dispute still rests on our contract and records:`,
      '',
      ...pack.lines.flatMap((l) => [`Line ${l.n}: ${l.description} (${l.ref})`, ...lineEvidence(l, pack.ccy).map((x) => `  ${x}`), '']),
      'Please send a credit note for the full amount, or the documents that support the charge.',
      '',
      'Regards,',
      '[Your name]',
    ].join('\n'),
  };
}

/** The next step for one invoice, or null with nothing to do now. `carbon` holds this invoice's EU carbon lines. */
function nextStep(inv: InvoiceState, st: FinanceState, carbon: CarbonLine[], now: number): FinanceProposal | null {
  const t = st.threads.get(inv.id) ?? EMPTY;
  const cases = auditCases(inv, st);
  const sim = isSim(inv, st);
  const who = nameOf(inv.partyId);
  const make = (step: FinanceStep, facts: string, p: Pick<FinanceProposal, 'title' | 'reason' | 'evidence'> & Partial<FinanceProposal>): FinanceProposal => ({
    id: `FA-${step}-${hash(`${inv.id}|${step}|${facts}`).slice(0, 10)}`,
    step, invoiceId: inv.id, number: inv.number, partyId: inv.partyId, ccy: inv.ccy, spendInr: 0, creditAsked: 0, simulated: sim, ...p,
  });
  const lastReply = t.replies[t.replies.length - 1];

  if (inv.status === 'Clean' || inv.status === 'Review') {
    const sum = r2(inv.lines.reduce((a, l) => a + l.amount, 0));
    const totalOff = inv.totalOff ?? null;
    const flagged = inv.matches.filter((m) => FLAGGED.has(m.status) && m.variance > 0);
    const print = inv.matches.map((m) => `${m.n}:${m.status}:${m.amount}`).join(',') + `|${inv.total}`;
    if (flagged.length) {
      const pack = packOf(inv, st);
      const rest = inv.matches.filter((m) => m.status === 'no-evidence' || m.status === 'unmatched');
      return make('dispute', print, {
        title: `Dispute ${exactMoney(pack.amount, inv.ccy)} of ${inv.number} with ${who}`,
        reason: `${flagged.length} of ${inv.lines.length} lines ${flagged.length === 1 ? 'is' : 'are'} above or outside the contract.`,
        evidence: [...flagged.map((m) => lineText(m, inv.ccy)), ...pack.lines.flatMap((l) => (l.passage ? [`Line ${l.n}, the contract says: “${l.passage.text}”`] : [])), ...pack.missing.map((m) => `Not held, line ${m.line}: ${m.what}`), ...rest.map((m) => `Also open, line ${m.n}: ${m.why}`)],
        creditAsked: pack.amount,
        letter: ruleLetter(pack),
      });
    }
    const open = inv.matches.filter((m) => (m.status === 'no-evidence' || m.status === 'unmatched') && !carbon.some((c) => c.n === m.n));
    const ask = carbon.filter((c) => c.verdict === 'question');
    if (open.length || ask.length || totalOff != null) {
      const lines = [...open.map((m) => m.n), ...ask.map((c) => c.n)].sort((a, b) => a - b);
      // a shipment we handled and archived (#1219): what its record lacks is ours to settle, not a question to the carrier
      const old = inv.matches.filter((m) => m.archived && lines.includes(m.n));
      if (old.length) return make('escalate', `${print}|archived`, { title: `Check ${inv.number} from ${who} by hand`, reason: `Line${old.length === 1 ? '' : 's'} ${old.map((m) => m.n).join(', ')} bill${old.length === 1 ? 's' : ''} a shipment we handled that is now in the archive, and its record is not enough to check ${old.length === 1 ? 'it' : 'them'}. Accept with your reason, or dispute.`, evidence: [...old.map((m) => lineText(m, inv.ccy)), ...ask.filter((c) => old.some((m) => m.n === c.n)).map((c) => `Line ${c.n}: ${c.why}`)] });
      const asked = t.asked[t.asked.length - 1];
      if (asked && asked.lines.join() === lines.join()) {
        if (!lastReply || lastReply.at < asked.at) return null; // asked, and waiting for the answer
        return make('escalate', lastReply.id, { title: `Read ${who}’s answer about ${inv.number}`, reason: 'The carrier answered a question. Accept the line with your reason, or dispute it.', evidence: [`The carrier wrote: “${lastReply.text.slice(0, 220)}”`, ...open.map((m) => lineText(m, inv.ccy)), ...ask.map((c) => `Line ${c.n}: ${c.why}`)], replyId: lastReply.id });
      }
      return make('question', print, {
        title: `Ask ${who} about ${inv.number}`,
        reason: totalOff != null && !lines.length ? 'The lines do not add up to the total.' : `${lines.length} of ${inv.lines.length} lines cannot be proved or refused from our records.`,
        evidence: [...open.map((m) => lineText(m, inv.ccy)), ...ask.map((c) => `Line ${c.n} ${CHARGE_LABEL[c.scheme]}: billed ${money(c.billed, c.ccy)}. ${c.why}`), ...(totalOff != null ? [`Lines add up to ${money(sum, inv.ccy)}; the total billed is ${money(inv.total, inv.ccy)}`] : [])],
        letter: questionLetter(inv, open, ask, sim, totalOff),
      });
    }
    if (inv.status !== 'Clean' || !(inv.total > 0)) return null; // held for delivery or its proof: it waits
    return make('approve', print, {
      title: `Approve ${money(inv.total, inv.ccy)} to ${who}, ${inv.number}`,
      reason: inv.lines.length === 1 ? 'Its one line matches the contract and our own events.' : `All ${inv.lines.length} lines match the contract and our own events, and they add up to the total.`,
      evidence: inv.matches.map((m) => (m.override ? `Line ${m.n} ${m.description}: ${money(m.amount, inv.ccy)}, accepted by a person: ${m.override}` : lineText(m, inv.ccy))),
      spendInr: inrOf(inv.total, inv.ccy),
    });
  }

  const openCases = cases.filter(isOpen);
  if (inv.status === 'Disputed' && inv.dispute) {
    // the money is followed from the start: a dispute recorded by hand gets its case before anything else
    const first = followStep();
    if (first) return first;
    const asked = inv.dispute.amount;
    const agreed = agreedOf(openCases);
    const reply = lastReply && lastReply.at >= inv.dispute.at && !t.counters.some((c) => c.replyId === lastReply.id) ? lastReply : undefined;
    if (reply) {
      const r = readReply(reply.text, asked, inv.ccy);
      const words = `The carrier wrote: “${r.quote}”`;
      const base = { replyId: reply.id, evidence: [words, `In dispute: ${money(asked, inv.ccy)} on line${inv.dispute.lines.length === 1 ? '' : 's'} ${inv.dispute.lines.join(', ')}`, ...(agreed ? [`Agreed before: ${money(agreed, inv.ccy)}`] : [])] };
      const escalate = (reason: string) => make('escalate', `${reply.id}|${agreed}`, { ...base, title: `Decide on ${who}’s reply about ${inv.number}`, reason });
      const due = agreed || asked;
      if (r.noteRef && (r.kind === 'full' || r.kind === 'part')) {
        if (r.amount == null) return escalate(`The reply gives credit note ${r.noteRef} but no amount. Check the note itself.`);
        if (r.amount >= due - near(inv.ccy)) {
          const pay = r2(inv.total - r.amount);
          return make('settle', `${reply.id}|${r.noteRef}|${r.amount}`, { ...base, title: `Match credit note ${r.noteRef} to ${inv.number} and approve ${money(pay, inv.ccy)}`, reason: `The credit note covers the ${money(due, inv.ccy)} ${agreed ? 'agreed' : 'asked'}. Check that you hold the note before you confirm.`, creditAsked: r.amount, spendInr: inrOf(pay, inv.ccy) });
        }
        if (agreed) return escalate(`Credit note ${r.noteRef} is for ${money(r.amount, inv.ccy)}, less than the ${money(agreed, inv.ccy)} agreed.`);
      }
      if (r.kind === 'full') {
        // already recorded as agreed: the next thing is the credit note, by its chase date below
        if (!agreed) {
          if (!openCases.length) return escalate(`${r.why}, and its recovery case is already closed.`);
          return make('accept', reply.id, { ...base, title: `Record that ${who} agrees to credit ${money(asked, inv.ccy)} on ${inv.number}`, reason: `${r.why}. The credit note is then awaited.`, creditAsked: asked });
        }
      } else if (r.kind === 'part' || r.kind === 'refused') {
        if (agreed || t.counters.length) return escalate(agreed ? `${r.why}, after agreeing to ${money(agreed, inv.ccy)}.` : `${r.why} again, after our answer. Take it, press on or drop it.`);
        const pack = packOf(inv, st);
        if (!pack.lines.length || pack.lines.some((l) => !l.basis && l.status !== 'duplicate')) return escalate(`${r.why}, and we hold no contract basis for every line in dispute.`);
        return make('counter', reply.id, { ...base, title: `Answer ${who} about ${inv.number}`, reason: `${r.why}, and our contract and records still support the full amount.`, evidence: [...base.evidence, ...pack.lines.flatMap((l) => lineEvidence(l, pack.ccy).map((x) => `Line ${l.n}: ${x}`))], creditAsked: asked, letter: counterLetter(inv, pack, r, asked) });
      } else return escalate(`${r.why}.`);
    }
  }

  // nothing new from the carrier: chase what is due, whether or not the rest of the invoice is already paid
  const due = openCases.filter((c) => chaseDue(c, now)).sort((a, b) => a.nextChase! - b.nextChase! || a.id.localeCompare(b.id))[0];
  if (due) {
    const evidence = [`Asked ${money(due.amount, due.ccy)} on ${new Date(due.raisedAt).toISOString().slice(0, 10)}; the next chase was due ${new Date(due.nextChase!).toISOString().slice(0, 10)}`, `${due.chases.length} chase${due.chases.length === 1 ? '' : 's'} so far`];
    if (due.chases.length >= MAX_CHASES) return make('escalate', `${due.id}|chases`, { title: `${who} has not answered about ${inv.number}`, reason: `${due.chases.length} chases with no result. Deduct it from a payment run, press on or write it off.`, evidence, caseId: due.id });
    return make('chase', `${due.id}|${due.chases.length}|${due.status}`, { title: `Chase ${who} for ${money(due.agreedAmount ?? due.amount, due.ccy)} on ${inv.number}`, reason: due.status === 'agreed' ? 'The credit was agreed and has not arrived.' : 'No answer by the chase date.', evidence, creditAsked: due.agreedAmount ?? due.amount, letter: chaseDraft(due, now), caseId: due.id });
  }
  return null;

  function followStep(): FinanceProposal | null {
    if (cases.length) return null;
    const cs = disputeCases(inv, st);
    if (!cs.length) return null;
    return make('follow', cs.map((c) => c.id).join(), { title: `Open a recovery case for ${inv.number}`, reason: 'It was disputed by hand and nothing follows the credit yet.', evidence: cs.map((c) => `${c.description}: ${money(c.amount, c.ccy)}`), creditAsked: r2(cs.reduce((a, c) => a + c.amount, 0)) });
  }
}
/** The recovery cases for the lines in dispute only: a line we could not prove is a question, not a claim. */
const disputeCases = (inv: InvoiceState, st: FinanceState) => casesFromInvoice({ ...inv, matches: inv.matches.filter((m) => FLAGGED.has(m.status) && (!inv.dispute || inv.dispute.lines.includes(m.n))) }, st.ships, st.ledger);

/** What needs judgement first, plain approvals last. */
export const STEP_ORDER: FinanceStep[] = ['escalate', 'settle', 'accept', 'counter', 'dispute', 'question', 'follow', 'chase', 'approve'];
/** The queues the Finance desk list filters by (#2088). Needs attention is a step needing judgement, or one where a
 *  credit is already in hand to record, answer or match; the other four queues partition the steps. */
export type FinanceStepQueue = 'attention' | 'judgement' | 'credit' | 'asking' | 'approve' | 'all';
export function filterFinanceSteps<T extends { step: FinanceStep }>(rows: readonly T[], queue: FinanceStepQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((r) =>
    queue === 'attention'
      ? r.step === 'escalate' || r.step === 'accept' || r.step === 'counter' || r.step === 'settle'
      : queue === 'judgement'
        ? r.step === 'escalate'
        : queue === 'credit'
          ? r.step === 'follow' || r.step === 'accept' || r.step === 'settle'
          : queue === 'asking'
            ? r.step === 'dispute' || r.step === 'question' || r.step === 'counter' || r.step === 'chase'
            : r.step === 'approve',
  );
}
/** Finance's next step for every invoice that has one: at most one each, what needs judgement first. */
const proposalsByState = new WeakMap<FinanceState, Map<number, { invoices: FinanceState['invoices']; out: FinanceProposal[] }>>();
/** Every invoice's next step at one moment, worked out once for that state:
 *  proposing and then carrying a step out ask the same question (#1543). */
export function financeProposals(st: FinanceState, now: number): FinanceProposal[] {
  let byNow = proposalsByState.get(st);
  if (!byNow) proposalsByState.set(st, (byNow = new Map()));
  const held = byNow.get(now);
  if (held && held.invoices === st.invoices && held.invoices.length === st.invoices.length) return [...held.out];
  const out = financeProposalsNow(st, now);
  byNow.set(now, { invoices: st.invoices, out });
  return [...out];
}
function financeProposalsNow(st: FinanceState, now: number, only?: ReadonlySet<string>): FinanceProposal[] {
  const carbon = new Map<string, CarbonLine[]>();
  const live = st.invoices.filter((i) => (i.status === 'Clean' || i.status === 'Review') && (!only || only.has(i.id)));
  for (const c of carbonLines({ ships: st.ships, invoices: live, contractFor: st.contractFor, prices: st.euaPrices ?? [] })) carbon.set(c.invoiceId, [...(carbon.get(c.invoiceId) ?? []), c]);
  const out: FinanceProposal[] = [];
  for (const inv of st.invoices) {
    if (only && !only.has(inv.id)) continue;
    const p = nextStep(inv, st, carbon.get(inv.id) ?? [], now);
    if (p) out.push(p);
  }
  return out.sort((a, b) => STEP_ORDER.indexOf(a.step) - STEP_ORDER.indexOf(b.step) || b.spendInr - a.spendInr || a.id.localeCompare(b.id));
}
/** The next step for these invoices only, in the same order `financeProposals`
 *  puts them: a duty re-proposing only the invoices whose events changed
 *  since its last look (#1543). An invoice's step reads its own lines,
 *  thread and cases, so no other invoice's step moves with it. */
export const financeProposalsFor = (st: FinanceState, now: number, invoiceIds: ReadonlySet<string>): FinanceProposal[] =>
  financeProposalsNow(st, now, invoiceIds);
/** The order `financeProposals` puts steps in, for merging a changed subset
 *  back into the last look's drafts. */
export const financeStepOrder = (a: { step: FinanceStep; spendInr: number; id: string }, b: { step: FinanceStep; spendInr: number; id: string }) =>
  STEP_ORDER.indexOf(a.step) - STEP_ORDER.indexOf(b.step) || b.spendInr - a.spendInr || a.id.localeCompare(b.id);

// ---------- carrying a step out ----------
/**
 * Why a step may not go ahead without a person, or null. Only an approval of an invoice whose lines all match, that no
 * person had to accept a line of, and whose rate card no colleague changed in the last 7 days. The money limit is the
 * shared one (agents/), checked on top of this.
 */
export function mayGoAlone(p: FinanceProposal, inv: InvoiceState | undefined, now: number): string | null {
  if (p.step !== 'approve') return 'Only an invoice that matches in full can be approved without a person.';
  if (!inv || inv.status !== 'Clean') return 'The invoice no longer matches in full.';
  if (inv.matches.some((m) => m.status === 'accepted')) return 'A person accepted a line by hand, so a person approves the invoice.';
  if (inv.usesCardsBy.some((u) => u.by !== 'system' && now - u.at < 7 * D)) return 'Its rate card or tolerance changed in the last 7 days, so a person approves the invoice.';
  return null;
}
/**
 * The events that carry a step out, through the same event types and ids the Audit and Recoveries screens write, so a
 * step done in both places is recorded once. The step is judged again on the state given: one whose facts have changed
 * is refused. `letter` is the text a person may have edited. An escalation has none: the person acts on the invoice.
 */
export function stepEvents(p: Pick<FinanceProposal, 'id'>, st: FinanceState, who: string, now: number, letter?: Letter, invoiceId?: string): KernelEvent[] {
  // scoped to its invoice when the caller knows it: working out every
  // invoice's step again for each decision is the finance desk's biggest
  // cost in a practice year, and an invoice's step reads only its own
  // lines, thread and cases (#1627)
  const cur = (invoiceId ? financeProposalsFor(st, now, new Set([invoiceId])) : financeProposals(st, now)).find((x) => x.id === p.id);
  const inv = cur && st.invoices.find((i) => i.id === cur.invoiceId);
  if (!cur || !inv) throw new Error('The invoice has changed since this was proposed. Look at the new proposal.');
  if (cur.step === 'escalate') throw new Error('This one needs your judgement: decide it on the invoice.');
  if (cur.spendInr > 0 && publishedLately(inv, who, now)) throw new Error('You changed a rate card or tolerance this invoice is checked against within the last 7 days, so someone else must approve it.');
  const text = letter ?? cur.letter;
  if (cur.letter && !(text?.subject.trim() && text.body.trim())) throw new Error('The message to the carrier is empty.');
  const msg = text && { subject: text.subject.slice(0, 200), body: text.body.slice(0, 12000) };
  const ev = (id: string, body: Record<string, unknown>) => ({ aggregateId: inv.id, shipmentId: '_audit', occurredAt: now, recordedAt: now, source: 'manual', actor: who, ...body, id }) as unknown as KernelEvent;
  const rec = (key: string, body: Record<string, unknown> & { type: string }) => ({ ...body, id: evtId('manual', 'recovery', key, body.type), aggregateId: `_recovery:${key}`, shipmentId: '_recovery', occurredAt: now, recordedAt: now, source: 'manual', actor: who }) as unknown as KernelEvent;
  const raise = (i: InvoiceState) => disputeCases(i, st).map((c) => rec(`${c.id}:raise`, { type: 'RECOVERY_RAISED', case: st.sandbox || inv.source === 'sim' ? { ...c, sample: true } : c }));
  const cases = auditCases(inv, st).filter(isOpen);
  switch (cur.step) {
    case 'approve':
      return [ev(evtId('manual', inv.id, 'APPROVE'), { type: 'INVOICE_APPROVED', invoiceId: inv.id, amount: inv.total, note: 'Matched contract and events (Finance desk)' })];
    case 'dispute': {
      const pack = packOf(inv, st);
      const lines = pack.lines.map((l) => l.n);
      const record = disputeRecord(pack, { ...msg!, by: 'rules' });
      const dispute = { lines, amount: pack.amount, note: msg!.body.slice(0, 2000), by: who, at: now, ...record };
      return [ev(evtId('manual', inv.id, 'DISPUTE', cur.id), { type: 'INVOICE_DISPUTED', invoiceId: inv.id, lines, amount: pack.amount, note: dispute.note, ...record }), ...raise({ ...inv, dispute })];
    }
    case 'question': {
      const carbon = carbonLines({ ships: st.ships, invoices: [inv], contractFor: st.contractFor, prices: st.euaPrices ?? [] });
      const lines = [...inv.matches.filter((m) => (m.status === 'no-evidence' || m.status === 'unmatched') && !carbon.some((c) => c.n === m.n)).map((m) => m.n), ...carbon.filter((c) => c.verdict === 'question').map((c) => c.n)].sort((a, b) => a - b);
      return [ev(evtId('manual', inv.id, 'QUESTION', cur.id), { type: 'INVOICE_QUESTION_ASKED', invoiceId: inv.id, lines, letter: msg })];
    }
    case 'follow':
      return raise(inv);
    case 'accept': {
      const shares = splitCredit(cases, cur.creditAsked);
      return cases.map((c) => rec(`${c.id}:agree`, { type: 'RECOVERY_AGREED', caseId: c.id, amount: shares.get(c.id)!, amountInr: inrOf(shares.get(c.id)!, c.ccy) }));
    }
    case 'counter':
      return [ev(evtId('manual', inv.id, 'COUNTER', cur.replyId!), { type: 'INVOICE_DISPUTE_COUNTERED', invoiceId: inv.id, replyId: cur.replyId, letter: msg })];
    case 'settle': {
      const reply = st.threads.get(inv.id)!.replies.find((r) => r.id === cur.replyId)!;
      const ref = readReply(reply.text, inv.dispute!.amount, inv.ccy).noteRef!;
      const shares = splitCredit(cases, cur.creditAsked);
      return [
        ...cases.filter((c) => shares.get(c.id)! > 0).map((c) => rec(`${c.id}:realise`, { type: 'RECOVERY_REALISED', caseId: c.id, how: 'credit-note', ref, amount: shares.get(c.id)!, amountInr: inrOf(shares.get(c.id)!, c.ccy) })),
        ev(evtId('manual', inv.id, 'SETTLE'), { type: 'DISPUTE_SETTLED', invoiceId: inv.id, credit: cur.creditAsked, note: `Credit note ${ref} received`, ref }),
      ];
    }
    case 'chase': {
      const c = cases.find((x) => x.id === cur.caseId)!;
      return [rec(`${c.id}:chase:${c.chases.length + 1}`, { type: 'RECOVERY_CHASED', caseId: c.id })];
    }
  }
}
/** What a person pastes in from the carrier. The same text for the same invoice is one reply. */
export function replyEvent(inv: Pick<InvoiceState, 'id' | 'number'> | undefined, text: string, who: string, now: number, simulated = false): KernelEvent {
  const t = text.trim().slice(0, REPLY_MAX);
  if (!inv) throw new Error('No such invoice.');
  if (t.length < 3) throw new Error('Paste what the carrier wrote.');
  const replyId = `RP${hash(`${inv.id}|${t}`).slice(0, 10)}`;
  return { id: evtId('manual', inv.id, 'REPLY', replyId), aggregateId: inv.id, shipmentId: '_audit', occurredAt: now, recordedAt: now, source: simulated ? 'sim' : 'manual', actor: who, type: 'INVOICE_REPLY_RECORDED', invoiceId: inv.id, replyId, text: t, ...(simulated ? { simulated: true } : {}) } as KernelEvent;
}
/** The sandbox carrier's answer to a dispute: it agrees first, then sends its credit note. Made up, and marked so. */
export function simulatedReply(inv: InvoiceState, st: FinanceState): string | null {
  if (!st.sandbox || inv.status !== 'Disputed' || !inv.dispute) return null;
  const agreed = agreedOf(auditCases(inv, st).filter(isOpen));
  const amt = `${inv.ccy} ${(agreed || inv.dispute.amount).toFixed(2)}`;
  if (agreed) return `Dear team,\nPlease find credit note CN-SIM-${hash(inv.id).slice(0, 6).toUpperCase()} for ${amt} against invoice ${inv.number}.\nRegards, billing desk (simulated)`;
  if (!(st.threads.get(inv.id)?.counters.length) && Number.parseInt(hash(`reply:${inv.id}`).slice(0, 4), 36) % 3 === 0) return `Dear team,\nWe cannot accept your dispute on invoice ${inv.number}.\nRegards, billing desk (simulated)`;
  return `Dear team,\nWe agree to credit ${amt} on invoice ${inv.number}. The credit note will follow.\nRegards, billing desk (simulated)`;
}

// ---------- following one recovery ----------
export interface FollowStage {
  label: string;
  at?: number;
  detail?: string;
}
/** One disputed invoice from the dispute to its matched credit note, from the record; a stage with no time has not happened. */
export function followed(inv: InvoiceState, ledger: Pick<RecoveryLedger, 'cases'>, t: Thread = EMPTY): FollowStage[] {
  const cs = ledger.cases.filter((c) => c.source.kind === 'audit' && c.source.invoiceId === inv.id);
  const first = (xs: (number | undefined)[]) => { const v = xs.filter((x): x is number => x != null); return v.length ? Math.min(...v) : undefined; };
  const back = cs.filter((c) => c.status === 'realised');
  const reply = inv.dispute ? t.replies.find((r) => r.at >= inv.dispute!.at) : undefined;
  return [
    { label: 'Received', at: inv.receivedAt },
    { label: 'Disputed', at: inv.dispute?.at, ...(inv.dispute ? { detail: money(inv.dispute.amount, inv.ccy) } : {}) },
    { label: 'Carrier replied', at: reply?.at },
    { label: 'Credit agreed', at: first(cs.map((c) => c.agreedAt)), ...(cs.some((c) => c.agreedAmount != null) ? { detail: money(cs.reduce((a, c) => a + (c.agreedAmount ?? 0), 0), inv.ccy) } : {}) },
    { label: 'Credit note matched', at: first(back.map((c) => c.realisedAt)) ?? (inv.credit ? inv.approvedAt : undefined), ...(back.length ? { detail: [...new Set(back.map((c) => c.realisedRef || NO_CREDIT_REF))].join(', ') } : {}) },
  ];
}
